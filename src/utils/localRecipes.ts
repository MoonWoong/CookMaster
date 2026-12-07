import { DishRecipe, MealKitPairing, ParsedIngredient } from '../types/fridge';
import { calculateIngredientFreshness } from './recipeLogic';
import { buildDishRecipe } from './dishRecipes';
import { buildMealKitPairing } from './mealKitPairing';
import { addDaysToDate, recommendShelfLife } from './shelfLife';
import { extractQuantityFromName } from './recipeLogic';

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

/** 조미료·양념은 '구출 레시피' 주인공으로 쓰지 않는다 */
const SEASONING_PATTERN =
  /^(소금|설탕|간장|진간장|국간장|참기름|들기름|식용유|올리브유|고춧가루|후추|후춧가루|통깨|깨소금|물|고추장|된장|쌈장|초고추장|굴소스|맛술|미림|올리고당|물엿|식초|양조식초|전분|밀가루|부침가루|버터|마늘|다진\s*마늘|다진마늘|대파|쪽파|청양고추|홍고추|베트남건고추|건대추|치아씨드|와사비|케첩|마요네즈|머스타드)$/;

/** 소스·양념·밀키트 이름에 흔한 표현 — 주인공에서 제외 */
const SEASONING_INCLUDES =
  /케첩|마요|와사비|머스타드|소스|드레싱|양념|액젓|액$|시럽|잼|식초|맛술|올리고당|물엿|가루|시즈닝|주스|김자반|구운김|샌드위치|치아바타|칼국수|빠네|파스타|피자|돈까스|만두|교자|떡볶이|블루베리|딸기|망고|바나나|포도|키위/;

function isSeasoning(name: string): boolean {
  const cleaned = name.replace(/\s+/g, ' ').trim();
  if (!cleaned) return true;
  return SEASONING_PATTERN.test(cleaned) || SEASONING_INCLUDES.test(cleaned);
}

/** AI 응답이 없을 때도 화면이 비지 않도록, 보유 재료만으로 기본 레시피를 만든다. */
export function buildLocalRecipes(
  ingredients: ParsedIngredient[],
  desiredDish?: string,
  pairingOffset = 0,
  variation = 0
): LocalRecipesBundle {
  const sorted = [...ingredients].sort((a, b) => {
    const rank = (s: string) => (s === 'expired' ? 0 : s === 'warning' ? 1 : 2);
    return rank(calculateIngredientFreshness(a).status) - rank(calculateIngredientFreshness(b).status);
  });

  // '다시 추천'을 누를 때마다 주인공 재료를 한 칸씩 돌려 다른 레시피가 나오게 한다.
  const usable = sorted.filter((item) => item.name && !isSeasoning(item.name));
  const pool = usable.length > 0 ? usable : sorted;
  const turn = Math.abs(Math.trunc(variation)) % Math.max(1, pool.length);
  const hero = pool[turn];
  const second = pool[(turn + 1) % pool.length];
  const heroName = hero?.name || '달걀';
  const secondName = second?.name || '대파';
  const heroQty = hero?.quantity || '1개';

  const isMeat = /삼겹살|목살|소고기|돼지고기|닭고기|스팸|햄|베이컨|고기/i.test(heroName);
  const isTofu = /두부|순두부/i.test(heroName);
  const isEgg = /계란|달걀/i.test(heroName);
  const isKimchi = /김치|묵은지|반찬|볶음|조림/i.test(heroName);

  let title = `[${heroName}] 든든 한 접시`;
  let steps = [
    `${heroName}을(를) 먹기 좋은 크기로 손질합니다.`,
    `팬에 기름을 두르고 ${secondName}을(를) 먼저 볶아 향을 냅니다.`,
    `${heroName}을(를) 넣고 센 불에서 2~3분 볶은 뒤 간장 1스푼, 다진 마늘 반 스푼으로 간을 합니다.`,
    `참기름과 통깨를 둘러 따뜻하게 담아냅니다.`,
  ];

  if (isMeat) {
    title = `[${heroName}] 노릇 구이 & 파기름 볶음`;
    steps = [
      `${heroName}을(를) 키친타월로 눌러 물기를 닦고 먹기 좋게 썹니다.`,
      `달군 팬에 ${heroName}을(를) 올려 중불에서 노릇하게 굽습니다.`,
      `${secondName}과 다진 마늘을 넣고 고기 기름에 볶아 향을 더합니다.`,
      `간장 1스푼과 후추로 마무리하고 참기름을 살짝 둘러냅니다.`,
    ];
  } else if (isTofu) {
    title = `[${heroName}] 칼칼 조림`;
    steps = [
      `${heroName}을(를) 도톰하게 썰어 냄비에 깔아줍니다.`,
      `${secondName}, 고춧가루 1.5스푼, 간장 2스푼, 다진 마늘 1스푼, 물 200ml를 넣습니다.`,
      `센 불에서 끓어오르면 중약불로 줄여 5분간 졸입니다.`,
      `참기름과 통깨를 얹어 밥과 함께 냅니다.`,
    ];
  } else if (isEgg) {
    title = `[${heroName}] 포슬포슬 부드러운 달걀 요리`;
    steps = [
      `${heroName}을(를) 풀어 소금 한 꼬집, 참기름 반 스푼을 넣습니다.`,
      `송송 썬 ${secondName}을(를) 계란물에 섞습니다.`,
      `약불로 달군 팬에 부어 포슬포슬하게 저어가며 익힙니다.`,
      `촉촉할 때 불을 끄고 잔열로 마무리합니다.`,
    ];
  } else if (isKimchi) {
    title = `[${heroName}] 매콤 고소 볶음밥`;
    steps = [
      `팬에 기름을 두르고 ${secondName}을(를) 볶아 파기름을 냅니다.`,
      `먹기 좋게 자른 ${heroName}을(를) 넣고 센 불에서 볶습니다.`,
      `따뜻한 밥 1공기를 넣고 고슬고슬하게 볶아줍니다.`,
      `간장 반 스푼으로 불맛을 내고 참기름, 김가루로 마무리합니다.`,
    ];
  }

  const usedNames = [heroName];
  if (secondName && secondName !== heroName) usedNames.push(secondName);

  return {
    urgentRecipe: {
      title,
      usedExpiringIngredients: usedNames,
      ingredients: [
        `${heroName} ${heroQty}`,
        secondName && secondName !== heroName ? `${secondName} 약간` : '대파 약간',
        '간장 1스푼, 다진 마늘 1스푼, 참기름 1스푼, 식용유 1스푼, 통깨 약간',
      ],
      steps,
      estimatedTimeMinutes: 15,
      difficulty: '쉬움',
    },
    alternativeRecipe: {
      title: `[${secondName || heroName}] 간단 덮밥`,
      ingredients: [`${secondName || heroName} 1인분`, '따뜻한 밥 1공기', '간장 1스푼, 참기름, 김가루'],
      steps: [
        `${secondName || heroName}을(를) 먹기 좋게 썰어 노릇하게 볶습니다.`,
        '간장과 굴소스를 살짝 둘러 1분간 마무리합니다.',
        '밥 위에 올리고 참기름과 김가루를 뿌립니다.',
      ],
      estimatedTimeMinutes: 15,
      difficulty: '쉬움',
    },
    expansionRecipes: [
      {
        title: `[${heroName}] 바삭 부침전`,
        currentIngredientsUsed: [heroName],
        missingIngredientsToBuy: ['부침가루 500g', '홍고추 1팩'],
        briefSteps: `${heroName}을(를) 잘게 썰어 부침가루 반죽에 섞은 뒤 앞뒤로 노릇하게 부쳐냅니다.`,
        estimatedTimeMinutes: 20,
      },
      {
        title: `[${heroName}] 얼큰 뚝배기 전골`,
        currentIngredientsUsed: [heroName],
        missingIngredientsToBuy: ['느타리버섯 1팩', '알배기배추 1통'],
        briefSteps: `칼칼한 육수에 ${heroName}과 채소를 넣고 7분간 끓입니다.`,
        estimatedTimeMinutes: 20,
      },
    ],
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
