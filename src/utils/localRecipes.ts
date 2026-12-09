import { DishRecipe, MealKitPairing, ParsedIngredient } from '../types/fridge';
import { buildDishRecipe } from './dishRecipes';
import { buildMealKitPairing } from './mealKitPairing';
import { addDaysToDate, recommendShelfLife } from './shelfLife';
import { calculateIngredientFreshness, extractQuantityFromName } from './recipeLogic';
import { buildRealRecipeBundle } from './realRecipes';

export interface LocalRecipesBundle {
  urgentRecipe: {
    title: string;
    usedExpiringIngredients: string[];
    ingredients: string[];
    steps: string[];
    estimatedTimeMinutes?: number;
    difficulty?: '쉬움' | '보통' | '숙련';
  };
  alternativeRecipe: {
    title: string;
    ingredients: string[];
    steps: string[];
    estimatedTimeMinutes?: number;
    difficulty?: '쉬움' | '보통' | '숙련';
  };
  expansionRecipes: {
    title: string;
    currentIngredientsUsed: string[];
    missingIngredientsToBuy: string[];
    briefSteps: string;
    estimatedTimeMinutes?: number;
  }[];
  dishRecipe?: DishRecipe | null;
  mealKitPair?: MealKitPairing | null;
}

/**
 * AI 응답을 못 받았을 때도 화면이 비지 않도록, 실제 레시피 카탈로그에서 고른다.
 * (서버 폴백과 같은 엔진 — src/utils/realRecipes.ts)
 */
export function buildLocalRecipes(
  ingredients: ParsedIngredient[],
  desiredDish?: string,
  pairingOffset = 0,
  variation = 0,
  seed = 0,
  excludeTitles: string[] = []
): LocalRecipesBundle {
  const bundle = buildRealRecipeBundle(ingredients, {
    variation,
    seed,
    excludeTitles,
  });

  return {
    urgentRecipe: bundle.urgentRecipe,
    alternativeRecipe: bundle.alternativeRecipe,
    expansionRecipes: bundle.expansionRecipes,
    dishRecipe: desiredDish?.trim() ? buildDishRecipe(desiredDish, ingredients) : null,
    mealKitPair: buildMealKitPairing(ingredients, pairingOffset),
  };
}

/**
 * AI 서버를 못 쓰는 상황(404/500)에서도 메모를 재료 목록으로 바꿔준다.
 * 예: "삼겹살 300g, 대파 한 단"
 */
export function parseMemoLocally(text: string): ParsedIngredient[] {
  const tokens = text
    .split(/[,;\n·]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && t.length <= 30);

  return tokens.slice(0, 20).map((token, index) => {
    const dateMatch = token.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    let name = token;
    let quantity = '1개';

    if (dateMatch) {
      name = token.replace(dateMatch[0], '').trim();
    }

    const parsed = extractQuantityFromName(name);
    if (parsed.quantity !== '1개') {
      quantity = parsed.quantity;
      name = parsed.cleanName || name;
    } else {
      const korean = name.match(/^(.*?)\s*(한|두|세|네)\s*(개|단|판|모|봉|팩|통|캔|포기|마리)$/);
      if (korean) {
        const numMap: Record<string, string> = { 한: '1', 두: '2', 세: '3', 네: '4' };
        name = korean[1].trim();
        quantity = `${numMap[korean[2]]}${korean[3]}`;
      }
    }

    const days = recommendShelfLife(name)?.days ?? 7;
    const expiryDate = dateMatch
      ? `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`
      : addDaysToDate(days);

    const status = calculateIngredientFreshness({ expiryDate, name }).status;

    return {
      id: `local-${Date.now()}-${index}`,
      name: name.trim() || `재료 ${index + 1}`,
      quantity,
      expiryDate,
      status,
      itemType: /김치|볶음|조림|무침|장아찌|나물/.test(name) ? 'side_dish' : 'ingredient',
    };
  });
}
