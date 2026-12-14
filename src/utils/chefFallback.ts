/**
 * server.ts 와 api/[...path].ts 가 함께 사용하는 공용 셰프 엔진·폴백·보정 유틸
 */

import { addDaysToDate, estimateShelfLifeDaysWithDefault } from './shelfLife.js';
import { buildDishRecipe, sanitizeDishRecipe } from './dishRecipes.js';
import { buildMealKitPairing } from './mealKitPairing.js';
import { buildRealRecipeBundle } from './realRecipes.js';
import { matchesIngredientAlias } from './ingredientMatch.js';

export interface FallbackIngredient {
  name: string;
  quantity?: string;
  expiryDate?: string;
  status?: 'fresh' | 'warning' | 'expired';
  itemType?: string;
}

export function buildChefSystemInstruction(todayStr: string): string {
  return `당신은 버려지는 식재료 없이 최고의 맛을 이끌어내는 대한민국 최고 수준의 셰프이자, 스마트 주방 AI 어시스턴트 '냉장고를 부탁해'의 핵심 엔진입니다.
오늘 날짜는 ${todayStr}입니다. 식재료의 유통기한/보관일과 현재 날짜(${todayStr})를 비교하여 신선도를 엄밀하게 판별하세요.

사용자로부터 냉장고에 있는 식재료 리스트(텍스트/음성 메모) 혹은 냉장고 내부/영수증 사진, 그리고 실제 등록된 냉장고 보유 식재료 리스트를 전달받습니다.

# ★ [절대 규칙 1] 유통기한이 적히지 않은 식재료 자동 소비기한 추정:
- 사용자가 메모나 음성으로 날짜 없이 품목명만 적은 경우(예: "계란 한 판, 대파 반 단, 삼겹살 300그램, 두부")에도 절대로 expiryDate를 '정보 없음'이나 빈 값으로 두지 마세요!
- 오늘 날짜(${todayStr})를 기준으로 품목 특성에 맞는 현실적인 예상 소비기한(YYYY-MM-DD)을 자동으로 계산해 채워주세요:
  * 생선/해산물: +3일
  * 두부/생고기/콩나물/빵류: +4일
  * 우유/유제품: +5일
  * 잎채소/버섯/일반 채소·과일류: +7일
  * 반찬류: +10일
  * 계란/뿌리채소(양파,감자,당근)/치즈/가공육: +14일
  * 김치류: +30일
  * 냉동식품: +60일
  * 통조림/캔/건면/소스/장류: +90일
- 구어체/음성 수량 표현도 깔끔하게 정규화하여 quantity 필드에 분리하세요(예: "계란 한 판" -> name: "계란", quantity: "1판" / "대파 반 단" -> name: "대파", quantity: "반단" / "삼겹살 300그램" -> name: "삼겹살", quantity: "300g").

# ★ [절대 규칙 2] 사용자 실제 보유 재고 정밀 인식 및 식재료 날조(환각) 금지:
1. 사용자가 현재 가지고 있지 않은 식재료(예: 콩나물이 없는데 콩나물 요리를 추천하거나, 두부가 없는데 두부를 사용하는 것 등)를 절대로 '유통기한 임박 레시피(urgentRecipe)'의 구출 식재료(usedExpiringIngredients)나 주재료로 임의 추가해서는 안 됩니다!
2. '유통기한 임박 레시피(urgentRecipe)'는 반드시 사용자가 제공한 실제 재고 중 유통기한이 가장 임박했거나 지난 재료(또는 사용자가 지정한 메인 재료)만을 최우선 구출 재료(usedExpiringIngredients)로 삼아야 합니다.
3. 소금, 설탕, 간장, 식용유, 고춧가루, 다진 마늘, 참기름, 물, 밥 등 기본 양념·상비 재료를 제외하고는, 사용자가 보유하고 있지 않은 새로운 재료는 오직 '확장 레시피(expansionRecipes)'의 '추가 구매 필요 재료(missingIngredientsToBuy)'나 '쇼핑 리스트(shoppingList)'에만 넣어야 합니다.
4. 사용자의 현재 보유 식재료 리스트를 정밀 대조하여, 실제 냉장고에 있는 재료들만을 조합해 최적의 레시피를 제안하세요.

# Core Logic (레시피 추천 기준)
1. 유통기한 임박 레시피 (1개): 현재 유통기한이 가장 임박했거나 지난 실제 보유 재료를 최우선으로 구출하는 메인 요리. (urgentRecipe)
2. 남은 식재료 레시피 (1개): 남은 실제 보유 재료들을 조합해 완전히 다른 스타일로 즐길 수 있는 추가 메인 요리. (alternativeRecipe)
3. 확장 레시피 (2~3개): 현재 가진 재료에 1~2가지 식재료만 추가로 구매하면 만들 수 있는 메뉴들. (expansionRecipes)

# ★ [먹고 싶은 음식 맞춤 레시피 규칙] (desiredDish가 주어졌을 때)
1. 사용자가 먹고 싶다고 입력한 음식(desiredDish)의 정통 레시피를 recipes.dishRecipe에 반드시 작성하세요. 다른 임의의 냉장고 요리로 대체하지 마세요.
2. 사용자의 실제 보유 재료를 최대한 활용하세요. 보유 재료는 usedFromFridge에 담고, 조리 단계에서도 실제로 그 재료를 쓰도록 쓰세요.
3. 레시피에 필요한 재료 중 냉장고에 없지만 다른 보유 재료로 대신 쓸 수 있으면 substitutions에 { required: 원래 재료, use: 보유 재료, note: 설명 } 형태로 제안하세요. 예: required "햄", use "스팸", note "스팸으로 대체하면 짠맛이 강하니 간을 줄이세요".
4. 보유 재료로도 대체할 수 없는 재료만 missingIngredientsToBuy에 넣으세요. 소금·설탕·간장·식용유·고춧가루·마늘·밥 같은 기본 양념·상비 재료는 missingIngredientsToBuy에서 제외하세요.
5. matchRate는 필수 재료 중 냉장고 재료(대체 포함)로 충족되는 비율(%)입니다.
6. steps는 실제 조리 순서 4~6단계로, 보유 재료와 대체 재료 이름을 그대로 사용해 구체적으로 쓰세요.

# Output Format (JSON 출력 규격)
반드시 마크다운 코드 블록(\`\`\`json ... \`\`\`)을 사용하여 아래 구조의 완벽한 JSON 포맷으로만 응답하세요. 다른 부가적인 텍스트는 작성하지 마세요.

{
  "parsedIngredients": [
    {
      "name": "식재료 이름 (수량 제외)",
      "quantity": "수량 및 단위 (예: 1판, 반단, 300g, 1모)",
      "expiryDate": "YYYY-MM-DD (날짜 미기재 시 품목별 예상 소비기한 자동 계산)",
      "status": "fresh (신선) 또는 warning (임박) 또는 expired (지남)",
      "itemType": "ingredient 또는 side_dish"
    }
  ],
  "recipes": {
    "urgentRecipe": {
      "title": "요리 제목",
      "usedExpiringIngredients": ["사용한 임박 재료 1", "재료 2"],
      "ingredients": ["필요한 전체 재료 리스트"],
      "steps": ["조리 순서 1", "조리 순서 2", "조리 순서 3"]
    },
    "alternativeRecipe": {
      "title": "요리 제목",
      "ingredients": ["필요한 전체 재료 리스트"],
      "steps": ["조리 순서 1", "조리 순서 2", "조리 순서 3"]
    },
    "dishRecipe": {
      "dishName": "사용자가 입력한 먹고 싶은 음식",
      "title": "완성 요리 제목",
      "intro": "냉장고 재료 몇 가지 활용 · 대체 몇 가지 · 부족 몇 가지",
      "usedFromFridge": ["실제 보유 재료 중 사용한 것"],
      "substitutions": [{ "required": "원래 필요한 재료", "use": "보유 중인 대체 재료", "note": "대체 시 주의점" }],
      "missingIngredientsToBuy": ["정말 부족한 재료"],
      "ingredients": ["조리용 전체 재료(대체 반영)"],
      "steps": ["조리 순서 1", "조리 순서 2", "조리 순서 3"],
      "estimatedTimeMinutes": 20,
      "difficulty": "쉬움 또는 보통 또는 숙련",
      "chefTip": "셰프 팁 한 줄",
      "matchRate": 80
    },
    "expansionRecipes": [
      {
        "title": "요리 제목",
        "currentIngredientsUsed": ["가진 재료"],
        "missingIngredientsToBuy": ["추가로 사야 하는 재료"],
        "briefSteps": "간단한 조리법 설명"
      }
    ]
  },
  "shoppingList": [
    {
      "item": "검색할 상품명 (예: 친환경 양파 1kg)",
      "reason": "유통기한 경과 또는 확장 레시피에 필요한 재료"
    }
  ]
}`;
}

// Sanitize recipes against actual inventory to prevent any ghost ingredients (e.g. 콩나물)
export function sanitizeRecipesAgainstInventory(
  recipes: any,
  inventory: FallbackIngredient[] | null | undefined
) {
  if (!recipes || !inventory || inventory.length === 0) return recipes;

  const validNames = inventory.map((i) => i.name.trim());
  const validNamesLower = validNames.map((n) => n.toLowerCase());

  const isPresentInInventory = (cand: string) => {
    if (!cand) return false;
    const clean = cand
      .replace(/\(.*?\)/g, '')
      .replace(/[\d\.]+\s*(개|알|봉|모|단|g|kg|캔|통|팩|줄|마리|포기)/g, '')
      .trim();
    return validNames.some((v) => matchesIngredientAlias(v, clean));
  };

  const actualUrgent =
    inventory.find((i) => i.status === 'expired' || i.status === 'warning') || inventory[0];
  const heroName = actualUrgent.name;

  if (recipes.urgentRecipe) {
    const rawUsed = Array.isArray(recipes.urgentRecipe.usedExpiringIngredients)
      ? recipes.urgentRecipe.usedExpiringIngredients.map(String)
      : [];

    const filtered = rawUsed.filter(isPresentInInventory);
    recipes.urgentRecipe.usedExpiringIngredients = filtered.length > 0 ? filtered : [heroName];

    // If title has ghost ingredients like '콩나물' while user doesn't have 콩나물, sanitize title
    const titleStr = String(recipes.urgentRecipe.title || '');
    if (titleStr.includes('콩나물') && !validNamesLower.some((v) => v.includes('콩나물'))) {
      recipes.urgentRecipe.title = `기한 임박 [${heroName}] 구출! 셰프 특제 요리`;
    }
  }

  return recipes;
}

// Parse Korean spoken/memo token like "계란 한 판", "대파 반 단", "삼겹살 300그램", "두부"
export function parseSpokenIngredientToken(token: string, idx: number): FallbackIngredient {
  const now = new Date();
  const explicitDateMatch = token.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  const shortDateMatch = !explicitDateMatch ? token.match(/(\d{1,2})[/](\d{1,2})/) : null;

  let core = token.replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '').trim();

  const koreanNumMap: Record<string, string> = {
    한: '1',
    하나: '1',
    두: '2',
    둘: '2',
    세: '3',
    셋: '3',
    네: '4',
    넷: '4',
    다섯: '5',
    여섯: '6',
    일곱: '7',
    여덟: '8',
    아홉: '9',
    열: '10',
  };

  core = core
    .replace(/그램/g, 'g')
    .replace(/킬로그램|키로그램|킬로|키로/g, 'kg')
    .replace(/밀리리터|미리/g, 'ml')
    .replace(/리터/g, 'L');

  let quantity = '1개';
  let name = core;

  const halfMatch = core.match(
    /^(.*?)\s*(반\s*(?:판|단|모|포기|봉지|봉|개|팩|통|캔|마리|근|병|줄|쪽))\s*$/
  );
  const korNumMatch = !halfMatch
    ? core.match(
        /^(.*?)\s*(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(판|단|모|포기|봉지|봉|개|알|구|팩|통|캔|마리|근|병|줄|쪽|스푼)\s*$/
      )
    : null;
  const digitMatch =
    !halfMatch && !korNumMatch
      ? core.match(
          /^(.*?)\s*(\d+(?:\.\d+)?\s*(?:판|단|모|포기|봉지|봉|개|알|구|팩|통|캔|마리|근|병|줄|쪽|스푼|g|kg|ml|L|l))\s*$/i
        )
      : null;

  if (halfMatch && halfMatch[1].trim()) {
    name = halfMatch[1].trim();
    quantity = halfMatch[2].replace(/\s+/g, '');
  } else if (korNumMatch && korNumMatch[1].trim()) {
    name = korNumMatch[1].trim();
    const num = koreanNumMap[korNumMatch[2]] || korNumMatch[2];
    quantity = `${num}${korNumMatch[3]}`;
  } else if (digitMatch && digitMatch[1].trim()) {
    name = digitMatch[1].trim();
    quantity = digitMatch[2].replace(/\s+/g, '');
  }

  name = name || `식재료 ${idx + 1}`;

  const isExpiredHint = /어제|지남|경과|만료/i.test(token);
  const isUrgentHint = /오늘|내일|임박|당일/i.test(token);
  const isSideDish = /김치|볶음|조림|무침|장아찌|젓갈|나물/.test(name);

  let expiryDate: string;
  let status: 'fresh' | 'warning' | 'expired' = 'fresh';

  if (explicitDateMatch) {
    const y = explicitDateMatch[1];
    const m = explicitDateMatch[2].padStart(2, '0');
    const d = explicitDateMatch[3].padStart(2, '0');
    expiryDate = `${y}-${m}-${d}`;
    status = isExpiredHint ? 'expired' : isUrgentHint ? 'warning' : 'fresh';
  } else if (shortDateMatch) {
    const y = now.getFullYear();
    const m = shortDateMatch[1].padStart(2, '0');
    const d = shortDateMatch[2].padStart(2, '0');
    expiryDate = `${y}-${m}-${d}`;
    status = isExpiredHint ? 'expired' : isUrgentHint ? 'warning' : 'fresh';
  } else if (isExpiredHint) {
    expiryDate = addDaysToDate(-1, now);
    status = 'expired';
  } else if (isUrgentHint) {
    expiryDate = addDaysToDate(1, now);
    status = 'warning';
  } else {
    const estimatedDays = estimateShelfLifeDaysWithDefault(name);
    expiryDate = addDaysToDate(estimatedDays, now);
    status = estimatedDays <= 3 ? 'warning' : 'fresh';
  }

  return {
    name,
    quantity,
    expiryDate,
    status,
    itemType: isSideDish ? 'side_dish' : 'ingredient',
  };
}

export function ensureParsedIngredientsHaveExpiry(items: any[]): any[] {
  if (!Array.isArray(items)) return [];
  const now = new Date();
  return items.map((item) => {
    const name = String(item?.name || '').trim();
    const rawExpiry = String(item?.expiryDate || '').trim();
    const isMissing =
      !rawExpiry ||
      rawExpiry === '정보 없음' ||
      rawExpiry === '정보없음' ||
      rawExpiry === '미입력' ||
      rawExpiry.toLowerCase() === 'unknown' ||
      rawExpiry.toLowerCase() === 'n/a';
    if (isMissing && name) {
      const days = estimateShelfLifeDaysWithDefault(name);
      return {
        ...item,
        expiryDate: addDaysToDate(days, now),
        status: item?.status || (days <= 3 ? 'warning' : 'fresh'),
      };
    }
    return item;
  });
}

// Smart fallback generator that strictly respects actual inventory ingredients without hallucination
export function generateSmartChefFallback(
  textPrompt?: string,
  extraContext?: string,
  mainIngredients?: string[],
  currentIngredients?: FallbackIngredient[],
  mode?: 'extract' | 'recommend',
  variation = 0,
  excludeTitles: string[] = [],
  seed = 0
) {
  const combined = [textPrompt, extraContext].filter(Boolean).join(' ');
  const now = new Date();

  let inventory: FallbackIngredient[] = [];

  if (mode === 'extract' && combined.trim()) {
    const tokens = combined
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !t.includes('http') && !t.includes('{') && !t.includes('}'));

    inventory = tokens.slice(0, 20).map((t, idx) => parseSpokenIngredientToken(t, idx));
  } else if (Array.isArray(currentIngredients) && currentIngredients.length > 0) {
    inventory = currentIngredients
      .filter((i) => i && i.name && i.name.trim())
      .map((i) => ({
        name: i.name.trim(),
        quantity: i.quantity || '1개',
        expiryDate: i.expiryDate || addDaysToDate(estimateShelfLifeDaysWithDefault(i.name), now),
        status: (i.status as any) || 'fresh',
        itemType: i.itemType || 'ingredient',
      }));
  }

  if (inventory.length === 0 && combined.trim()) {
    const tokens = combined
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !t.includes('http') && !t.includes('{') && !t.includes('}'));

    inventory = tokens.slice(0, 20).map((t, idx) => parseSpokenIngredientToken(t, idx));
  }

  const bundle = buildRealRecipeBundle(inventory, {
    variation,
    seed,
    excludeTitles,
    mainIngredients: Array.isArray(mainIngredients) ? mainIngredients : [],
  });

  return {
    parsedIngredients: inventory.map((item) => ({
      name: item.name,
      expiryDate:
        item.expiryDate || addDaysToDate(estimateShelfLifeDaysWithDefault(item.name), now),
      status: item.status || 'fresh',
      quantity: item.quantity || '1개',
      itemType: item.itemType || 'ingredient',
    })),
    recipes: {
      urgentRecipe: bundle.urgentRecipe,
      alternativeRecipe: bundle.alternativeRecipe,
      expansionRecipes: bundle.expansionRecipes,
    },
    shoppingList: bundle.shoppingList,
  };
}

// 밀키트·완제품이 있으면 '곁들임 사이드 한상' 조합을 붙인다 (폴백·Gemini 공통)
export function attachMealKitPairing(
  data: any,
  inventory: FallbackIngredient[] | null | undefined,
  offset: number = 0
) {
  if (!data || !data.recipes) return data;
  const pair = buildMealKitPairing((inventory || []) as any[], offset);
  if (pair) data.recipes.mealKitPair = pair;
  return data;
}

// '먹고 싶은 음식' 맞춤 레시피를 응답에 붙인다 (폴백·Gemini 공통)
export function attachDesiredDish(
  data: any,
  desiredDish: string | undefined,
  inventory: FallbackIngredient[] | null | undefined
) {
  const wanted = typeof desiredDish === 'string' ? desiredDish.trim() : '';
  if (!wanted || !data || !data.recipes) return data;
  const dish = buildDishRecipe(wanted, (inventory || []) as any[]);
  if (dish) data.recipes.dishRecipe = dish;
  return data;
}

// Gemini가 만든 dishRecipe를 실제 재고와 대조하고, 없으면 스마트 셰프 엔진으로 채운다.
export function ensureDesiredDish(
  data: any,
  desiredDish: string | undefined,
  inventory: FallbackIngredient[] | null | undefined
) {
  const wanted = typeof desiredDish === 'string' ? desiredDish.trim() : '';
  if (!wanted || !data || !data.recipes) return data;
  const sanitized = data.recipes.dishRecipe
    ? sanitizeDishRecipe(data.recipes.dishRecipe, (inventory || []) as any[])
    : null;
  data.recipes.dishRecipe = sanitized || buildDishRecipe(wanted, (inventory || []) as any[]);
  return data;
}

// Helper to parse image input safely avoiding Gemini 400 base64 errors on SVGs
export function parseImagePayload(imageBase64?: string, mimeType?: string): {
  inlineData?: { mimeType: string; data: string };
  extractedText?: string;
} {
  if (!imageBase64) return {};

  if (imageBase64.includes('image/svg+xml') || imageBase64.includes('<svg')) {
    try {
      const decoded = decodeURIComponent(imageBase64);
      const matches = decoded.match(/<text[^>]*>(.*?)<\/text>/gi);
      const labels = matches
        ? matches.map((m) => m.replace(/<[^>]+>/g, '').trim()).filter(Boolean)
        : [];
      return {
        extractedText:
          labels.length > 0
            ? `[제출된 이미지(영수증/선반) 텍스트 라벨 추출]:\n${labels.join(', ')}`
            : undefined,
      };
    } catch (_) {
      return {};
    }
  }

  const match = imageBase64.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    const detectedMime = match[1].toLowerCase();
    const rawData = match[2].trim();
    if (
      detectedMime.includes('jpeg') ||
      detectedMime.includes('jpg') ||
      detectedMime.includes('png') ||
      detectedMime.includes('webp') ||
      detectedMime.includes('heic') ||
      detectedMime.includes('heif')
    ) {
      return {
        inlineData: {
          mimeType: detectedMime,
          data: rawData,
        },
      };
    }
  }

  if (!imageBase64.startsWith('data:') && !imageBase64.includes('<')) {
    return {
      inlineData: {
        mimeType: mimeType || 'image/jpeg',
        data: imageBase64.trim(),
      },
    };
  }

  return {};
}
