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

/* ---------- 추천 다양화용 난수·가중 선택 (서버 폴백과 같은 규칙) ---------- */
function createVarietyRandom(seed: number): () => number {
  let a = (Math.abs(Math.trunc(seed)) || 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickRandom<T>(items: T[], rand: () => number): T {
  return items[Math.min(items.length - 1, Math.max(0, Math.floor(rand() * items.length)))];
}

function pickWeighted<T>(items: T[], weights: number[], rand: () => number): T {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (total <= 0) return pickRandom(items, rand);
  let point = rand() * total;
  for (let i = 0; i < items.length; i += 1) {
    point -= Math.max(0, weights[i]);
    if (point <= 0) return items[i];
  }
  return items[items.length - 1];
}

function heroWeight(status?: string): number {
  if (status === 'expired') return 4;
  if (status === 'warning') return 2.4;
  return 1;
}

/** 재료에 맞는 요리 묶음 — 같은 재료라도 다른 메뉴가 나오도록 여러 모양을 둔다 */
interface LocalMenu {
  dish: (hero: string, second: string) => string;
  steps: (hero: string, second: string) => string[];
  seasoning?: string;
  /** 이 재료에는 어울리지 않는 요리 모양이면 제외한다 */
  avoid?: RegExp;
}

const LOCAL_MENUS: Record<string, LocalMenu[]> = {
  meat: [
    {
      dish: (h) => `${h} 파기름 고소구이`,
      steps: (h, s) => [
        `팬을 달군 뒤 ${h}을(를) 중불에서 노릇하게 굽습니다.`,
        `${s}과(와) 다진 마늘을 넣고 고기 기름에 볶아 향을 더합니다.`,
        `진간장 1스푼과 후추로 간해 불맛을 입힙니다.`,
        `참기름을 살짝 둘러 따뜻하게 담아냅니다.`,
      ],
    },
    {
      dish: (h) => `${h} 간장 버터구이`,
      steps: (h, s) => [
        `${h}의 물기를 닦고 한 입 크기로 썹니다.`,
        `팬에 버터와 다진 마늘을 녹여 향을 냅니다.`,
        `${h}을(를) 앞뒤로 노릇하게 굽고 ${s}을(를) 곁들여 볶습니다.`,
        `진간장 1스푼과 올리고당 반 스푼을 둘러 졸입니다.`,
      ],
    },
    {
      dish: (h) => `${h} 매콤 고추장 볶음`,
      steps: (h, s) => [
        `고추장·고춧가루·간장·올리고당·다진 마늘을 섞어 양념장을 만듭니다.`,
        `${h}을(를) 먹기 좋게 썰어 양념장에 버무립니다.`,
        `달군 팬에 ${s}을(를) 볶아 향을 낸 뒤 ${h}을(를) 넣고 센 불에 볶습니다.`,
        `물 3스푼을 넣어 자작하게 졸이고 참기름으로 마무리합니다.`,
      ],
    },
  ],
  tofu: [
    {
      dish: (h) => `${h} 칼칼 조림`,
      steps: (h, s) => [
        `냄비에 ${h}을(를) 도톰하게 썰어 깔아줍니다.`,
        `${s}, 고춧가루, 간장, 다진 마늘, 물 200ml를 넣습니다.`,
        `센 불에서 끓어오르면 중약불로 줄여 5분간 졸입니다.`,
        `참기름과 통깨를 얹어 밥과 함께 냅니다.`,
      ],
    },
    {
      dish: (h) => `${h} 간장 버터 스테이크`,
      steps: (h, s) => [
        `${h}을(를) 두툼하게 썰어 물기를 뺍니다.`,
        `팬에 버터를 녹이고 ${h}을(를) 앞뒤로 노릇하게 굽습니다.`,
        `${s}과 다진 마늘을 넣고 1분간 볶습니다.`,
        `진간장 1스푼과 후추를 둘러 마무리합니다.`,
      ],
    },
    {
      dish: (h) => `${h} 달걀 탕`,
      steps: (h, s) => [
        `물 500ml에 간장과 다진 마늘을 넣고 끓입니다.`,
        `${h}을(를) 한 입 크기로 썰어 넣고 3분간 끓입니다.`,
        `계란을 풀어 천천히 붓고 ${s}을(를) 송송 넣습니다.`,
        `소금으로 간하고 참기름을 떨어뜨려 마무리합니다.`,
      ],
    },
  ],
  kimchi: [
    {
      dish: (h) => `${h} 매콤 고소 볶음밥`,
      steps: (h, s) => [
        `팬에 기름을 두르고 ${s}을(를) 볶아 파기름을 냅니다.`,
        `먹기 좋게 자른 ${h}을(를) 넣고 센 불에서 볶습니다.`,
        `따뜻한 밥 1공기를 넣고 고슬고슬하게 볶습니다.`,
        `간장 반 스푼으로 불맛을 내고 참기름, 김가루로 마무리합니다.`,
      ],
    },
    {
      dish: (h) => `${h} 얼큰 찌개`,
      steps: (h, s) => [
        `냄비에 참기름을 두르고 ${h}을(를) 2분간 볶습니다.`,
        `물 500ml와 고춧가루, 간장, 다진 마늘을 넣고 끓입니다.`,
        `두부나 ${s}을(를) 넣고 5분 더 끓입니다.`,
        `대파를 올려 한소끔 끓여 마무리합니다.`,
      ],
    },
    {
      dish: (h) => `${h}말이`,
      steps: (h, s) => [
        `${h}을(를) 잘게 다져 수분을 살짝 짭니다.`,
        `계란 2알을 풀고 다진 ${h}과 ${s}, 소금을 섞습니다.`,
        `약불 팬에 부어 반쯤 익으면 한쪽부터 맙니다.`,
        `한 김 식혀 먹기 좋게 썰어냅니다.`,
      ],
    },
  ],
  egg: [
    {
      dish: (h) => `${h} 포슬포슬 스크램블`,
      steps: (h, s) => [
        `${h}을(를) 풀어 소금과 참기름 반 스푼을 넣습니다.`,
        `송송 썬 ${s}을(를) 계란물에 섞습니다.`,
        `약불 팬에 부어 포슬포슬하게 저어 익힙니다.`,
        `촉촉할 때 불을 끄고 잔열로 마무리합니다.`,
      ],
    },
    {
      dish: (h) => `${h} 뚝배기 찜`,
      steps: (h, s) => [
        `${h}을(를) 풀어 물 150ml와 소금을 섞습니다.`,
        `뚝배기에 체에 걸러 붓고 다진 ${s}을(를) 얹습니다.`,
        `약불에서 저어가며 6분간 몽글몽글하게 익힙니다.`,
        `참기름과 통깨를 올려 마무리합니다.`,
      ],
    },
    {
      dish: () => '간장 계란장 덮밥',
      steps: (h, s) => [
        `간장·물·올리고당·다진 마늘을 섞어 양념장을 만듭니다.`,
        `${h}을(를) 반숙으로 삶아 양념장에 담가 둡니다.`,
        `따뜻한 밥 위에 올리고 ${s}을(를) 얹습니다.`,
        `양념장과 참기름을 둘러 비벼 먹습니다.`,
      ],
    },
  ],
  mushroom: [
    {
      dish: (h) => `${h} 버터 갈릭 볶음`,
      steps: (h, s) => [
        `${h}의 밑동을 정리하고 먹기 좋게 찢습니다.`,
        `팬에 버터와 다진 마늘을 볶아 향을 냅니다.`,
        `${h}과(와) ${s}을(를) 넣고 센 불에 2분 볶습니다.`,
        `진간장과 통깨, 후추를 둘러 완성합니다.`,
      ],
    },
    {
      dish: (h) => `${h} 간장 버터구이`,
      steps: (h, s) => [
        `${h}을(를) 반으로 갈라 칼집을 냅니다.`,
        `팬에 버터를 녹이고 ${h}을(를) 앞뒤로 굽습니다.`,
        `간장과 올리고당을 섞어 발라줍니다.`,
        `${s}을(를) 곁들여 볶고 통깨를 뿌립니다.`,
      ],
    },
    {
      dish: (h) => `${h} 두부 찌개`,
      steps: (h, s) => [
        `물 500ml에 된장을 풀어 끓입니다.`,
        `${h}과(와) ${s}을(를) 넣고 5분 끓입니다.`,
        `두부를 도톰하게 썰어 넣고 3분 더 끓입니다.`,
        `대파와 다진 마늘을 넣고 한소끔 끓입니다.`,
      ],
    },
  ],
  seafood: [
    {
      dish: (h) => `${h} 노릇 구이`,
      steps: (h, s) => [
        `${h}의 물기를 닦고 소금을 살짝 뿌립니다.`,
        `팬에 기름을 두르고 ${s}을(를) 볶아 향을 냅니다.`,
        `${h}을(를) 올려 한 면당 3분씩 노릇하게 굽습니다.`,
        `식초와 참기름을 살짝 둘러 담아냅니다.`,
      ],
    },
    {
      dish: (h) => `${h} 간장 조림`,
      steps: (h, s) => [
        `간장·물·올리고당·다진 마늘을 넣고 끓입니다.`,
        `${h}을(를) 넣고 중불에서 7분간 조립니다.`,
        `${s}을(를) 큼직하게 썰어 넣고 3분 더 졸입니다.`,
        `국물이 자작해지면 통깨를 뿌립니다.`,
      ],
    },
    {
      dish: (h) => `${h} 칼칼 매운탕`,
      steps: (h, s) => [
        `냄비에 참기름을 두르고 ${h}을(를) 살짝 볶습니다.`,
        `물 600ml와 고춧가루, 간장, 다진 마늘을 넣습니다.`,
        `${s}과 두부를 넣고 7분간 끓입니다.`,
        `대파를 넣고 한소끔 끓여 마무리합니다.`,
      ],
    },
  ],
  veg: [
    {
      dish: (h) => `${h} 감칠맛 볶음`,
      steps: (h, s) => [
        `팬에 기름을 두르고 ${s}을(를) 볶아 향긋한 기름을 냅니다.`,
        `${h}을(를) 넣고 센 불에서 2~3분 볶습니다.`,
        `간장, 올리고당, 다진 마늘로 간합니다.`,
        `참기름과 통깨를 둘러 담아냅니다.`,
      ],
    },
    {
      dish: (h) => `${h} 산뜻 무침`,
      steps: (h, s) => [
        `${h}을(를) 먹기 좋게 썰어 물기를 뺍니다.`,
        `볼에 ${h}, ${s}, 식초를 넣습니다.`,
        `간장, 올리고당, 참기름, 통깨로 간을 맞춥니다.`,
        `살살 버무려 담아냅니다.`,
      ],
    },
    {
      dish: (h) => `${h} 버터 간장구이`,
      steps: (h, s) => [
        `${h}을(를) 도톰하게 썰어 물기를 닦습니다.`,
        `팬에 버터를 녹이고 ${h}을(를) 앞뒤로 굽습니다.`,
        `간장과 올리고당을 둘러 코팅합니다.`,
        `${s}을(를) 곁들여 볶고 후추를 뿌립니다.`,
      ],
    },
  ],
};

/** '남은 재료 한 끼' 대체 레시피 모양 — 매번 다른 모양을 고른다 */
const LOCAL_ALT_MENUS: LocalMenu[] = [
  {
    dish: (alt) => `든든한 ${alt} 덮밥`,
    steps: (alt) => [
      `${alt}을(를) 먹기 좋게 썰어 노릇하게 볶습니다.`,
      '간장과 굴소스를 둘러 1분간 마무리합니다.',
      '밥 위에 올리고 참기름과 김가루를 뿌립니다.',
    ],
  },
  {
    dish: (alt) => `${alt} 달걀말이`,
    avoid: /계란|달걀/,
    steps: (alt) => [
      `${alt}을(를) 잘게 다져 수분을 살짝 뺍니다.`,
      '계란 2알을 풀고 다진 재료와 소금을 섞습니다.',
      '약불 팬에 부어 반쯤 익으면 말아 도톰하게 썹니다.',
    ],
  },
  {
    dish: (alt) => `${alt} 산뜻 무침`,
    avoid: /계란|달걀|고기|삼겹살|목살|스팸|고등어|갈치/,
    steps: (alt) => [
      `${alt}을(를) 먹기 좋게 썰어 끓는 물에 1분 데칩니다.`,
      '물기를 짜고 식초·간장·올리고당·참기름으로 버무립니다.',
      '통깨를 뿌려 담아냅니다.',
    ],
  },
  {
    dish: (alt) => `${alt} 간장 버터 볶음`,
    steps: (alt) => [
      `${alt}을(를) 한 입 크기로 썹니다.`,
      '팬에 버터와 다진 마늘을 녹여 향을 냅니다.',
      `${alt}을(를) 센 불에 볶고 간장과 후추로 마무리합니다.`,
    ],
  },
];

function classifyLocalHero(name: string): string {
  if (/김치|묵은지|깍두기|장조림|멸치볶음|진미채|장아찌|젓갈|나물|무침|조림|볶음|반찬/.test(name)) {
    return 'kimchi';
  }
  if (/삼겹살|목살|소고기|돼지고기|닭고기|스팸|햄|베이컨|차돌박이|고기|소시지|불고기/.test(name)) {
    return 'meat';
  }
  if (/두부|순두부|연두부/.test(name)) return 'tofu';
  if (/계란|달걀|메추리/.test(name)) return 'egg';
  if (/버섯|팽이|표고|새송이|느타리|양송이/.test(name)) return 'mushroom';
  if (/고등어|갈치|오징어|새우|조개|바지락|참치|연어|명태|대구|멸치|해물|낙지|쭈꾸미|꽃게|홍합/.test(name)) {
    return 'seafood';
  }
  return 'veg';
}

/** AI 응답이 없을 때도 화면이 비지 않도록, 보유 재료만으로 기본 레시피를 만든다. */
export function buildLocalRecipes(
  ingredients: ParsedIngredient[],
  desiredDish?: string,
  pairingOffset = 0,
  variation = 0,
  seed = 0,
  excludeTitles: string[] = []
): LocalRecipesBundle {
  const usable = ingredients.filter((item) => item.name && !isSeasoning(item.name));
  const pool = usable.length > 0 ? usable : ingredients;
  const rand = createVarietyRandom(Math.abs(Math.trunc(variation)) * 7919 + seed * 104729 + 17);
  // 같은 우선순위 안에서는 순서를 섞어 매번 다른 재료가 주인공이 되게 한다.
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const ordered = [...shuffled].sort(
    (a, b) =>
      heroWeight(calculateIngredientFreshness(b).status) -
      heroWeight(calculateIngredientFreshness(a).status)
  );
  const recentTitles = excludeTitles.filter((t): t is string => typeof t === 'string');
  const isRecentDish = (dishName: string) =>
    recentTitles.some((title) => title.replace(/\s+/g, '').includes(dishName.replace(/\s+/g, '')));

  // 처음 눌러도 매번 다른 재료가 주인공이 되도록 상위 후보군에서 가중 랜덤으로 뽑는다.
  const top = ordered.slice(0, Math.max(3, Math.min(6, ordered.length)));
  let picks = top.filter((item) => !recentTitles.some((title) => title.includes(item.name)));
  if (picks.length === 0) {
    picks = ordered.filter((item) => !recentTitles.some((title) => title.includes(item.name)));
  }
  if (picks.length === 0) picks = top.length > 0 ? top : ordered;
  const hero =
    picks.length > 0
      ? pickWeighted(
          picks,
          picks.map((item) => heroWeight(calculateIngredientFreshness(item).status) * (0.85 + rand() * 0.3)),
          rand
        )
      : undefined;

  const heroName = hero?.name || '달걀';
  const heroQty = hero?.quantity || '1개';
  const rest = ordered.filter((item) => item.name !== heroName);
  const second =
    rest.length > 0
      ? pickWeighted(
          rest,
          rest.map((item) => heroWeight(calculateIngredientFreshness(item).status) * (0.85 + rand() * 0.3)),
          rand
        )
      : undefined;
  const secondName = second?.name && second.name !== heroName ? second.name : '대파';

  const heroStatus = hero ? calculateIngredientFreshness(hero).status : 'fresh';
  const heroIsExpiring = heroStatus === 'warning' || heroStatus === 'expired';
  const heroTag = heroIsExpiring ? '기한 임박' : '오늘의 추천';

  const menuPool = LOCAL_MENUS[classifyLocalHero(heroName)] || LOCAL_MENUS.veg;
  const freshMenus = menuPool.filter(
    (menu) =>
      !isRecentDish(menu.dish(heroName, secondName)) && !(menu.avoid && menu.avoid.test(heroName))
  );
  const menu = pickRandom(freshMenus.length > 0 ? freshMenus : menuPool, rand);

  const usedNames = [heroName];
  if (secondName && secondName !== heroName) usedNames.push(secondName);

  const altPool = rest.filter((item) => !recentTitles.some((title) => title.includes(item.name)));
  const altHeroName = (altPool.length > 0 ? pickRandom(altPool, rand) : second)?.name || secondName;
  const altMenuPool = LOCAL_ALT_MENUS.filter(
    (template) =>
      !isRecentDish(template.dish(altHeroName, secondName)) &&
      !(template.avoid && template.avoid.test(altHeroName))
  );
  const altMenu = pickRandom(altMenuPool.length > 0 ? altMenuPool : LOCAL_ALT_MENUS, rand);

  return {
    urgentRecipe: {
      title: `${heroTag} ${menu.dish(heroName, secondName)}`,
      usedExpiringIngredients: usedNames,
      ingredients: [
        `${heroName} ${heroQty}`,
        secondName && secondName !== heroName ? `${secondName} 약간` : '대파 약간',
        menu.seasoning || '간장 1스푼, 다진 마늘 1스푼, 참기름 1스푼, 식용유 1스푼, 통깨 약간',
      ],
      steps: menu.steps(heroName, secondName),
      estimatedTimeMinutes: 15,
      difficulty: '쉬움',
    },
    alternativeRecipe: {
      title: altMenu.dish(altHeroName, secondName),
      ingredients: [`${altHeroName} 1인분`, '따뜻한 밥 1공기', '간장 1스푼, 참기름, 김가루'],
      steps: altMenu.steps(altHeroName, secondName),
      estimatedTimeMinutes: 15,
      difficulty: '쉬움',
    },
    expansionRecipes: [
      {
        title: `바삭 ${heroName} 부침전`,
        currentIngredientsUsed: [heroName],
        missingIngredientsToBuy: ['부침가루 500g', '홍고추 1팩'],
        briefSteps: `${heroName}을(를) 잘게 썰어 부침가루 반죽에 섞은 뒤 앞뒤로 노릇하게 부쳐냅니다.`,
        estimatedTimeMinutes: 20,
      },
      {
        title: `얼큰 ${heroName} 뚝배기 전골`,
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
