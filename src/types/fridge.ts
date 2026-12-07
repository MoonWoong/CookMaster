export type IngredientStatus = 'fresh' | 'warning' | 'expired';
export type ItemType = 'ingredient' | 'side_dish'; // 'ingredient' = 식재료, 'side_dish' = 반찬
export type DateManageType = 'expiry' | 'registered'; // 'expiry' = 유통기한 기준, 'registered' = 등록일(보관시작일) 기준

export interface ParsedIngredient {
  id: string;
  name: string;
  expiryDate: string; // "YYYY-MM-DD" or "임박/D-day" (for expiry type) or display date
  status: IngredientStatus;
  itemType?: ItemType; // 'ingredient' (식재료) | 'side_dish' (반찬)
  dateManageType?: DateManageType; // 'expiry' (유통기한) | 'registered' (등록일)
  registeredDate?: string; // "YYYY-MM-DD" (for registered type)
  category?: string;
  quantity?: string;
  imageUrl?: string;
  userId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UrgentRecipe {
  title: string;
  usedExpiringIngredients: string[];
  ingredients: string[];
  steps: string[];
  estimatedTimeMinutes?: number;
  difficulty?: '쉬움' | '보통' | '숙련';
  chefTip?: string;
}

export interface AlternativeRecipe {
  title: string;
  ingredients: string[];
  steps: string[];
  estimatedTimeMinutes?: number;
  difficulty?: '쉬움' | '보통' | '숙련';
  chefTip?: string;
}

export interface ExpansionRecipe {
  title: string;
  currentIngredientsUsed: string[];
  missingIngredientsToBuy: string[];
  briefSteps: string;
  estimatedTimeMinutes?: number;
}

export interface DishSubstitution {
  required: string;
  use: string;
  note?: string;
}

/** 사용자가 입력한 '먹고 싶은 음식'에 맞춰 냉장고 재료로 만든 레시피 */
export interface DishRecipe {
  dishName: string;
  title: string;
  intro?: string;
  usedFromFridge: string[];
  substitutions: DishSubstitution[];
  missingIngredientsToBuy: string[];
  ingredients: string[];
  steps: string[];
  estimatedTimeMinutes?: number;
  difficulty?: '쉬움' | '보통' | '숙련';
  chefTip?: string;
  matchRate?: number;
  usedExpiringIngredients?: string[];
  source?: 'gemini' | 'smart-chef';
}

/** 밀키트·완제품 + 곁들임 사이드 한상 조합 */
export interface MealKitPairing {
  kitName: string;
  kitKind: string;
  kitLabel: string;
  title: string;
  intro?: string;
  sideName: string;
  sideTimeMinutes?: number;
  kitTimeMinutes?: number;
  usedFromFridge: string[];
  substitutions: DishSubstitution[];
  missingIngredientsToBuy: string[];
  ingredients: string[];
  steps: string[];
  estimatedTimeMinutes?: number;
  difficulty?: '쉬움' | '보통' | '숙련';
  chefTip?: string;
  matchRate?: number;
  usedExpiringIngredients?: string[];
  optionCount?: number;
  source?: 'gemini' | 'smart-chef';
}

export interface ShoppingListItem {
  id: string;
  userId?: string;
  item: string;
  reason?: string;
  coupangUrl?: string;
  checked?: boolean;
  createdAt?: string;
}

export interface FavoriteRecipe {
  id: string;
  userId: string;
  title: string;
  recipeType: 'urgent' | 'alternative' | 'expansion' | 'dish' | 'mealKit' | 'custom';
  ingredients: string[];
  steps: string[];
  usedExpiringIngredients?: string[];
  missingIngredientsToBuy?: string[];
  briefSteps?: string;
  chefTip?: string;
  estimatedTimeMinutes?: number;
  difficulty?: '쉬움' | '보통' | '숙련';
  createdAt?: string;
}

export interface FridgeAssistantData {
  parsedIngredients: ParsedIngredient[];
  recipes: {
    urgentRecipe: UrgentRecipe;
    alternativeRecipe: AlternativeRecipe;
    expansionRecipes: ExpansionRecipe[];
    dishRecipe?: DishRecipe | null;
    mealKitPair?: MealKitPairing | null;
  };
  shoppingList: ShoppingListItem[];
}

export type InputMode = 'text' | 'image';
