// Global configuration and state
const CONFIG = {
  apiBase: 'https://dataportal.livsmedelsverket.se/livsmedel/api/v1',
  daysOfWeek: ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'],
  mealTypes: ['Frukost', 'Lunch', 'Mellanmål', 'Middag'],
  storageKeys: {
    schedule: 'mealPlannerSchedule',
    ingredients: 'mealPlannerIngredients'
  }
};

let state = {
  foodIndex: [],
  foodIndexLoaded: false,
  foodIndexLoading: false,
  selectedFood: null,
  allRecipes: [],
  recipesLoaded: false,
  recipesLoading: false,
  ingredients: [],
  scheduleData: {}
};

// Utility functions
function normalizeText(text) {
  return String(text || '').toLowerCase();
}

function parseNutrition(nutrients) {
  const nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  nutrients.forEach(item => {
    const key = normalizeText(item.forkortning || item.namn || '');
    const val = Number(item.varde) || 0;
    if (key.includes('ener') || key.includes('kcal')) nutrition.calories = val;
    if (key.includes('prot')) nutrition.protein = val;
    if (key.includes('kolh') || key.includes('kolhyd')) nutrition.carbs = val;
    if (key.includes('fett')) nutrition.fat = val;
  });
  return nutrition;
}

// Initialize app after DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  const { daysOfWeek, mealTypes, storageKeys, apiBase } = CONFIG;

  // DOM Elements
  const tabButtons = document.querySelectorAll('.tab-button');
  const tabPanels = document.querySelectorAll('.tab-panel');
  const scheduleGrid = document.getElementById('schedule-grid');
  const form = document.getElementById('ingredient-form');
  const ingredientList = document.getElementById('ingredient-list');
  const totalCalories = document.getElementById('total-calories');
  const totalProtein = document.getElementById('total-protein');
  const totalCarbs = document.getElementById('total-carbs');
  const totalFat = document.getElementById('total-fat');
  const foodSearchInput = document.getElementById('food-search-input');
  const foodSearchResults = document.getElementById('food-search-results');
  const searchStatus = document.getElementById('search-status');
  const foodPreview = document.getElementById('food-preview');
  const loadRecipesButton = document.getElementById('load-recipes-button');
  const recipesList = document.getElementById('recipes-list');
  const recipesStatus = document.getElementById('recipes-status');
  const recipesSearchInput = document.getElementById('recipes-search-input');
  const recipeModal = document.getElementById('recipe-modal');
  const modalOverlay = recipeModal.querySelector('.modal-overlay');
  const modalClose = recipeModal.querySelector('.modal-close');
  const modalRecipeName = document.getElementById('modal-recipe-name');
  const modalRecipeNutrition = document.getElementById('modal-recipe-nutrition');
  const modalRecipeIngredients = document.getElementById('modal-recipe-ingredients');

  // ===== TAB SWITCHING =====
  function switchTab(tabKey) {
    tabButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tabKey));
    tabPanels.forEach(panel => {
      panel.classList.toggle('active', panel.id === tabKey);
      panel.classList.toggle('hidden', panel.id !== tabKey);
    });
  }

  tabButtons.forEach(btn => btn.onclick = () => switchTab(btn.dataset.tab));

  const getMealWeight = (day, meal) => state.scheduleData[day][`${meal}_weight`] || 100;
  const getMealNutrition = (day, meal) => state.scheduleData[day][`${meal}_nutrition`];
  const calcPortionNutrition = (nutrition, weight) => ({
    calories: nutrition.calories * weight / 100,
    protein: nutrition.protein * weight / 100,
    carbs: nutrition.carbs * weight / 100,
    fat: nutrition.fat * weight / 100
  });
  const createMealRow = (day, meal) => {
    const mealValue = state.scheduleData[day][meal] || '';
    const mealNutrition = getMealNutrition(day, meal);
    const portionWeight = getMealWeight(day, meal);
    return `
      <div class="meal-row">
        <label>${meal}
          <input type="text" data-day="${day}" data-meal="${meal}" value="${mealValue}" placeholder="Skriv måltid" />
        </label>
        ${mealNutrition ? `
          <div class="meal-nutrition-controls">
            <label class="portion-weight-label">
              Vikt (g):
              <input type="number" data-day="${day}" data-meal="${meal}" data-type="weight" value="${portionWeight}" min="1" max="1000" class="portion-weight-input" />
            </label>
          </div>
          <div class="meal-nutrition">
            ${renderNutritionGrid(calcPortionNutrition(mealNutrition, portionWeight))}
          </div>
        ` : ''}
      </div>
    `;
  };

  // ===== SCHEDULE =====
  function saveSchedule() {
    localStorage.setItem(storageKeys.schedule, JSON.stringify(state.scheduleData));
  }

  function loadSchedule() {
    const stored = localStorage.getItem(storageKeys.schedule);
    if (stored) {
      state.scheduleData = JSON.parse(stored);
    } else {
      state.scheduleData = {};
      daysOfWeek.forEach(day => {
        state.scheduleData[day] = {};
        mealTypes.forEach(meal => {
          state.scheduleData[day][meal] = '';
          state.scheduleData[day][`${meal}_nutrition`] = null;
          state.scheduleData[day][`${meal}_weight`] = 100;
        });
      });
    }
  }

  function renderSchedule() {
    scheduleGrid.innerHTML = '';
    daysOfWeek.forEach(day => {
      const card = document.createElement('article');
      card.className = 'schedule-card';
      card.innerHTML = `
        <h3>${day}</h3>
        ${mealTypes.map(meal => createMealRow(day, meal)).join('')}
        <button type="button" class="clear-day" data-clear-day="${day}">Rensa dag</button>
      `;
      scheduleGrid.appendChild(card);
    });
  }

  const updateMealNutrition = (day, meal) => {
    const mealNutrition = state.scheduleData[day][`${meal}_nutrition`];
    const portionWeight = state.scheduleData[day][`${meal}_weight`] || 100;
    if (!mealNutrition) return;

    const multiplier = portionWeight / 100;
    const displayNutrition = {
      calories: mealNutrition.calories * multiplier,
      protein: mealNutrition.protein * multiplier,
      carbs: mealNutrition.carbs * multiplier,
      fat: mealNutrition.fat * multiplier
    };

    const mealInput = scheduleGrid.querySelector(`.meal-row input[data-day="${day}"][data-meal="${meal}"]`);
    if (!mealInput) return;
    const mealRow = mealInput.closest('.meal-row');
    if (!mealRow) return;

    const nutritionDiv = mealRow.querySelector('.meal-nutrition');
    if (nutritionDiv) {
      nutritionDiv.innerHTML = `
        <div class="meal-nutrition-item"><strong>${displayNutrition.calories.toFixed(0)}</strong><span>kcal</span></div>
        <div class="meal-nutrition-item"><strong>${displayNutrition.protein.toFixed(1)}g</strong><span>protein</span></div>
        <div class="meal-nutrition-item"><strong>${displayNutrition.carbs.toFixed(1)}g</strong><span>kolh.</span></div>
        <div class="meal-nutrition-item"><strong>${displayNutrition.fat.toFixed(1)}g</strong><span>fett</span></div>
      `;
    }
  };

  // Debounce function for weight input
  let weightDebounceTimer = null;
  function debounceWeightUpdate(day, meal, weight) {
    clearTimeout(weightDebounceTimer);
    weightDebounceTimer = setTimeout(() => {
      state.scheduleData[day][`${meal}_weight`] = weight;
      saveSchedule();
      updateMealNutrition(day, meal);
    }, 300); // Wait 300ms after user stops typing
  }

  scheduleGrid.addEventListener('input', (e) => {
    const input = e.target.closest('input[data-day][data-meal]');
    if (!input) return;
    
    const weightInput = e.target.closest('.portion-weight-input');
    if (weightInput) {
      // Handle portion weight change with debounce
      const day = weightInput.dataset.day;
      const meal = weightInput.dataset.meal;
      const weight = Number(weightInput.value) || 100;
      debounceWeightUpdate(day, meal, weight);
      return;
    }
    
    // Handle meal name input
    state.scheduleData[input.dataset.day][input.dataset.meal] = input.value;
    saveSchedule();
    
    // Show autocomplete suggestions
    const query = input.value.trim();
    if (query.length >= 2) {
      showAutocomplete(input, query, input.dataset.day, input.dataset.meal);
    } else {
      hideAutocomplete();
    }
  });

  scheduleGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-clear-day]');
    if (!btn) return;
    const day = btn.dataset.clearDay;
    mealTypes.forEach(meal => { 
      state.scheduleData[day][meal] = '';
      state.scheduleData[day][`${meal}_nutrition`] = null;
      state.scheduleData[day][`${meal}_weight`] = 100;
    });
    saveSchedule();
    renderSchedule();
  });

  // ===== RECIPES =====
  async function loadAllRecipes() {
    if (state.recipesLoaded || state.recipesLoading) return;
    state.recipesLoading = true;
    recipesStatus.textContent = 'Laddar maträtter från Livsmedelsverket...';
    loadRecipesButton.disabled = true;

    try {
      state.allRecipes = [];
      let offset = 0;
      while (true) {
        const resp = await fetch(`${apiBase}/livsmedel?version=1&sprak=1&offset=${offset}&limit=200`);
        if (!resp.ok) throw new Error('API error');
        const data = await resp.json();
        const foods = data.livsmedel || [];
        state.allRecipes.push(...foods);
        offset += 200;
        if (!foods.length || offset >= (data._meta?.totalRecords || 0)) break;
      }
      state.recipesLoaded = true;
      recipesStatus.textContent = `Laddat ${state.allRecipes.length} livsmedel.`;
      renderFilteredRecipes('');
    } catch (err) {
      recipesStatus.textContent = 'Kunde inte ladda maträtter.';
    } finally {
      state.recipesLoading = false;
      loadRecipesButton.disabled = false;
    }
  }

  function renderFilteredRecipes(query) {
    const search = normalizeText(query);
    const filtered = state.allRecipes.filter(r => !search || normalizeText(r.namn).includes(search)).slice(0, 50);
    recipesList.innerHTML = filtered.length ? '' : '<div class="recipe-empty">Inga maträtter hittades.</div>';
    
    filtered.forEach(recipe => {
      const card = document.createElement('article');
      card.className = 'recipe-result-card';
      card.innerHTML = `<h4>${recipe.namn} <span class="recipe-id">ID: ${recipe.nummer}</span></h4><p class="recipe-loading">Hämtar näringsvärden...</p>`;
      card._recipe = recipe;
      recipesList.appendChild(card);

      fetch(`${apiBase}/livsmedel/${recipe.nummer}/naringsvarden?sprak=1&version=1`)
        .then(r => r.json())
        .then(nutrients => {
          const nutrition = parseNutrition(nutrients);
          card.innerHTML = `<h4>${recipe.namn} <span class="recipe-id">ID: ${recipe.nummer}</span></h4>
            <div class="nutrition-grid">
              <div class="nutrition-item"><strong>${nutrition.calories.toFixed(0)}</strong><span>kcal</span></div>
              <div class="nutrition-item"><strong>${nutrition.protein.toFixed(1)}</strong><span>protein (g)</span></div>
              <div class="nutrition-item"><strong>${nutrition.carbs.toFixed(1)}</strong><span>kolhydr. (g)</span></div>
              <div class="nutrition-item"><strong>${nutrition.fat.toFixed(1)}</strong><span>fett (g)</span></div>
            </div>`;
          card._nutrition = nutrition;
        })
        .catch(() => {
          card.innerHTML = `<h4>${recipe.namn} <span class="recipe-id">ID: ${recipe.nummer}</span></h4><p class="recipe-error">Kunde inte hämta näringsvärden</p>`;
        });
    });
  }

  function renderNutritionGrid(nutrition) {
    return `
      <div class="nutrition-item"><strong>${nutrition.calories.toFixed(0)}</strong><span>kcal</span></div>
      <div class="nutrition-item"><strong>${nutrition.protein.toFixed(1)}</strong><span>protein (g)</span></div>
      <div class="nutrition-item"><strong>${nutrition.carbs.toFixed(1)}</strong><span>kolhydr. (g)</span></div>
      <div class="nutrition-item"><strong>${nutrition.fat.toFixed(1)}</strong><span>fett (g)</span></div>
    `;
  }

  async function openRecipeModal(recipe, nutrition) {
    modalRecipeName.textContent = recipe.namn;
    modalRecipeNutrition.innerHTML = renderNutritionGrid(nutrition);
    modalRecipeIngredients.innerHTML = '<p>Hämtar ingredienser...</p>';
    recipeModal.classList.remove('hidden');

    try {
      const resp = await fetch(`${apiBase}/livsmedel/${recipe.nummer}/ingredienser?sprak=1&version=1`);
      const recipeIngredients = await resp.json();
      if (!recipeIngredients || recipeIngredients.length === 0) {
        modalRecipeIngredients.innerHTML = '<h3>Ingredienser</h3><p>Ingen receptinformation tillgänglig.</p>';
        return;
      }
      const html = recipeIngredients.map(ing => {
        const vikt = ing.viktEfterTillagning || ing.viktForeTillagning || 0;
        return `<li class="ingredient-item-modal"><strong>${ing.namn}</strong><span>${ing.tillagningsfaktor || ''} ${vikt ? vikt + 'g' : ''}</span></li>`;
      }).join('');
      modalRecipeIngredients.innerHTML = `<h3>Ingredienser</h3><ul class="ingredients-list">${html}</ul>`;
    } catch (err) {
      modalRecipeIngredients.innerHTML = '<h3>Ingredienser</h3><p>Kunde inte hämta ingredienser.</p>';
    }
  }

  loadRecipesButton.addEventListener('click', loadAllRecipes);
  recipesSearchInput.addEventListener('input', () => {
    if (!state.recipesLoaded) return;
    renderFilteredRecipes(recipesSearchInput.value.trim());
  });
  recipesList.addEventListener('click', (e) => {
    const card = e.target.closest('.recipe-result-card');
    if (card && card._recipe) openRecipeModal(card._recipe, card._nutrition || { calories: 0, protein: 0, carbs: 0, fat: 0 });
  });

  modalClose.addEventListener('click', () => recipeModal.classList.add('hidden'));
  modalOverlay.addEventListener('click', () => recipeModal.classList.add('hidden'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !recipeModal.classList.contains('hidden')) recipeModal.classList.add('hidden');
  });

  // ===== FOOD SEARCH =====
  async function loadFoodIndex() {
    if (state.foodIndexLoaded || state.foodIndexLoading) return;
    state.foodIndexLoading = true;
    searchStatus.textContent = 'Läser in livsmedel...';
    try {
      let offset = 0;
      while (true) {
        const resp = await fetch(`${apiBase}/livsmedel?version=1&sprak=1&offset=${offset}&limit=200`);
        if (!resp.ok) throw new Error('API error');
        const data = await resp.json();
        const foods = data.livsmedel || [];
        state.foodIndex.push(...foods.map(f => ({ id: f.nummer, name: f.namn })));
        offset += 200;
        if (!foods.length || offset >= (data._meta?.totalRecords || 0)) break;
      }
      state.foodIndexLoaded = true;
      searchStatus.textContent = `Laddat ${state.foodIndex.length} livsmedel från Livsmedelsverket.`;
    } catch (err) {
      searchStatus.textContent = 'Kunde inte ladda livsmedel.';
    } finally {
      state.foodIndexLoading = false;
    }
  }

  function updateSearch() {
    const query = foodSearchInput.value.trim();
    if (query.length < 2) {
      searchStatus.textContent = 'Skriv minst 2 tecken för att söka.';
      foodSearchResults.innerHTML = '';
      foodPreview.innerHTML = '';
      foodPreview.classList.add('hidden');
      return;
    }
    if (!state.foodIndexLoaded && !state.foodIndexLoading) loadFoodIndex();
    const search = normalizeText(query);
    const matches = state.foodIndex.filter(f => normalizeText(f.name).includes(search) || String(f.id).startsWith(search)).slice(0, 12);
    foodSearchResults.innerHTML = matches.length ? '' : '<li class="food-search-empty">Inga träffar.</li>';
    matches.forEach(food => {
      const li = document.createElement('li');
      li.className = 'food-search-item';
      li.dataset.foodId = food.id;
      li.innerHTML = `<strong>${food.name}</strong><span>ID ${food.id}</span>`;
      foodSearchResults.appendChild(li);
    });
    searchStatus.textContent = matches.length ? `Visar ${matches.length} sökträffar.` : 'Inga träffar.';
  }

  async function loadFoodDetails(foodId) {
    foodPreview.innerHTML = '';
    foodPreview.classList.add('hidden');
    searchStatus.textContent = 'Hämtar näringsinformation...';
    try {
      const [itemResp, nutrResp] = await Promise.all([
        fetch(`${apiBase}/livsmedel/${foodId}?sprak=1&version=1`),
        fetch(`${apiBase}/livsmedel/${foodId}/naringsvarden?sprak=1&version=1`)
      ]);
      if (!itemResp.ok || !nutrResp.ok) throw new Error('API error');
      const item = await itemResp.json();
      const nutrients = await nutrResp.json();
      const nutrition = parseNutrition(nutrients);

      state.selectedFood = { item, nutrition };
      foodPreview.innerHTML = `
        <div class="food-preview-card">
          <h4>${item.namn} <span>ID ${item.nummer}</span></h4>
          <p>Näringsvärden per 100 g från Livsmedelsverket.</p>
          <div class="preview-grid">
            ${renderNutritionGrid(nutrition)}
          </div>
          <button type="button" class="btn btn-secondary" id="food-apply-button">Fyll i formuläret</button>
        </div>
      `;
      foodPreview.classList.remove('hidden');
      searchStatus.textContent = 'Klar. Klicka för att fylla formuläret.';
    } catch (err) {
      searchStatus.textContent = 'Kunde inte hämta information.';
    }
  }

  foodSearchInput.addEventListener('input', updateSearch);
  foodSearchResults.addEventListener('click', (e) => {
    const item = e.target.closest('.food-search-item');
    if (item && item.dataset.foodId) loadFoodDetails(item.dataset.foodId);
  });
  foodPreview.addEventListener('click', (e) => {
    if (e.target.id === 'food-apply-button' && state.selectedFood) {
      const { item, nutrition } = state.selectedFood;
      document.getElementById('name').value = item.namn || item.name || '';
      document.getElementById('amount').value = 100;
      document.getElementById('unit').value = 'g';
      document.getElementById('calories').value = nutrition.calories.toFixed(0);
      document.getElementById('protein').value = nutrition.protein.toFixed(1);
      document.getElementById('carbs').value = nutrition.carbs.toFixed(1);
      document.getElementById('fat').value = nutrition.fat.toFixed(1);
      document.getElementById('name').focus();
    }
  });

  // ===== INGREDIENTS =====
  function calculateTotals() {
    return state.ingredients.reduce((sum, item) => ({
      calories: sum.calories + item.calories,
      protein: sum.protein + item.protein,
      carbs: sum.carbs + item.carbs,
      fat: sum.fat + item.fat
    }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  }

  function updateTotals() {
    const total = calculateTotals();
    totalCalories.textContent = total.calories.toFixed(0);
    totalProtein.textContent = total.protein.toFixed(1);
    totalCarbs.textContent = total.carbs.toFixed(1);
    totalFat.textContent = total.fat.toFixed(1);
  }

  function renderIngredients() {
    ingredientList.innerHTML = '';
    state.ingredients.forEach((item, index) => {
      const li = document.createElement('li');
      li.className = 'ingredient-item';
      li.innerHTML = `
        <div class="ingredient-meta">
          <strong>${item.name}</strong>
          <span>${item.amount} ${item.unit} — ${item.calories} kcal</span>
          <span>Protein ${item.protein}g • Kolhydrater ${item.carbs}g • Fett ${item.fat}g</span>
        </div>
        <button type="button" aria-label="Ta bort ingrediens" data-index="${index}">Ta bort</button>
      `;
      ingredientList.appendChild(li);
    });
    updateTotals();
  }

  function saveIngredients() {
    localStorage.setItem(storageKeys.ingredients, JSON.stringify(state.ingredients));
  }

  function loadIngredients() {
    const stored = localStorage.getItem(storageKeys.ingredients);
    if (stored) {
      state.ingredients = JSON.parse(stored);
      renderIngredients();
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('name').value.trim();
    const amount = Number(document.getElementById('amount').value);
    const unit = document.getElementById('unit').value.trim() || 'g';
    const calories = Number(document.getElementById('calories').value);
    const protein = Number(document.getElementById('protein').value);
    const carbs = Number(document.getElementById('carbs').value);
    const fat = Number(document.getElementById('fat').value);

    if (!name || amount <= 0 || calories < 0 || protein < 0 || carbs < 0 || fat < 0) return;

    state.ingredients.push({ name, amount, unit, calories, protein, carbs, fat });
    renderIngredients();
    saveIngredients();
    form.reset();
    document.getElementById('unit').value = 'g';
    document.getElementById('name').focus();
  });

  ingredientList.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    state.ingredients.splice(Number(btn.dataset.index), 1);
    renderIngredients();
    saveIngredients();
  });

  // ===== SCHEDULE AUTOCOMPLETE =====
  const scheduleAutocomplete = document.getElementById('schedule-autocomplete');
  const autocompleteList = document.getElementById('autocomplete-list');
  let currentInput = null;
  let currentDay = null;
  let currentMeal = null;

  function showAutocomplete(inputEl, query, day, meal) {
    currentInput = inputEl;
    currentDay = day;
    currentMeal = meal;
    
    if (!state.foodIndexLoaded && !state.foodIndexLoading) {
      loadFoodIndex();
    }
    
    const search = normalizeText(query);
    const matches = state.foodIndex.filter(f => 
      normalizeText(f.name).includes(search) || String(f.id).startsWith(search)
    ).slice(0, 8);
    
    if (matches.length === 0) {
      hideAutocomplete();
      return;
    }
    
    autocompleteList.innerHTML = '';
    matches.forEach(food => {
      const li = document.createElement('li');
      li.className = 'autocomplete-item';
      li.dataset.foodId = food.id;
      li.dataset.foodName = food.name;
      li.innerHTML = `<strong>${food.name}</strong><span>ID ${food.id}</span>`;
      li.addEventListener('click', () => selectAutocompleteItem(food));
      autocompleteList.appendChild(li);
    });
    
    // Position autocomplete below input
    const rect = inputEl.getBoundingClientRect();
    scheduleAutocomplete.style.left = rect.left + 'px';
    scheduleAutocomplete.style.top = (rect.bottom + 8) + 'px';
    scheduleAutocomplete.style.width = rect.width + 'px';
    scheduleAutocomplete.classList.remove('hidden');
  }

  function hideAutocomplete() {
    scheduleAutocomplete.classList.add('hidden');
    autocompleteList.innerHTML = '';
    currentInput = currentDay = currentMeal = null;
  }

  async function selectAutocompleteItem(food) {
    if (currentInput) {
      currentInput.value = food.name;
      state.scheduleData[currentDay][currentMeal] = food.name;
      
      // Fetch nutrition data
      try {
        const resp = await fetch(`${apiBase}/livsmedel/${food.id}/naringsvarden?sprak=1&version=1`);
        const nutrients = await resp.json();
        const nutrition = parseNutrition(nutrients);
        
        state.scheduleData[currentDay][`${currentMeal}_nutrition`] = nutrition;
        state.scheduleData[currentDay][`${currentMeal}_foodId`] = food.id;
        state.scheduleData[currentDay][`${currentMeal}_weight`] = 100; // Default 100g
      } catch (err) {
        console.error('Could not fetch nutrition data');
      }
      
      saveSchedule();
      renderSchedule(); // Need to re-render to show the weight input and nutrition
    }
    hideAutocomplete();
  }

  document.addEventListener('click', (e) => {
    if (!scheduleAutocomplete.contains(e.target) && !e.target.closest('input[data-day][data-meal]')) {
      hideAutocomplete();
    }
  });

  scheduleGrid.addEventListener('blur', (e) => {
    const weightInput = e.target.closest('.portion-weight-input');
    if (weightInput) {
      // Ensure weight is saved when user leaves the input
      clearTimeout(weightDebounceTimer);
      const day = weightInput.dataset.day;
      const meal = weightInput.dataset.meal;
      const weight = Number(weightInput.value) || 100;
      state.scheduleData[day][`${meal}_weight`] = weight;
      saveSchedule();
      updateMealNutrition(day, meal);
    }
  }, true);

  // Initialize
  loadSchedule();
  renderSchedule();
  loadIngredients();
});
