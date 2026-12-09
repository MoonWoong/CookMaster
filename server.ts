import express, { Request, Response } from 'express';
import http from 'http';
import dotenv from 'dotenv';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  addDaysToDate,
  estimateShelfLifeDaysWithDefault,
  formatDateLocal,
} from './src/utils/shelfLife';
import { buildDishRecipe, sanitizeDishRecipe } from './src/utils/dishRecipes';
import { buildMealKitPairing } from './src/utils/mealKitPairing';
import { buildRealRecipeBundle } from './src/utils/realRecipes';

dotenv.config();

// 정적 파일 서빙용 기준 경로 (서버리스에서는 사용하지 않는다)
const __dirname = process.cwd();

const app = express();

// ---------- 조사 보정 (api/[...path].ts 와 동일 규칙) ----------
const hasFinalConsonantSrv = (word: string) => {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0);
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
};

function polishKoreanSrv(text: string): string {
  return text
    .replace(/([가-힣]+)[은는]\([는은]\)/g, (_m, w: string) => `${w}${hasFinalConsonantSrv(w) ? '은' : '는'}`)
    .replace(/([가-힣]+)[을를]\([를을]\)/g, (_m, w: string) => `${w}${hasFinalConsonantSrv(w) ? '을' : '를'}`)
    .replace(/([가-힣]+)[과와]\([와과]\)/g, (_m, w: string) => `${w}${hasFinalConsonantSrv(w) ? '과' : '와'}`)
    .replace(/([가-힣]+)\(으\)로/g, (_m, w: string) => `${w}${hasFinalConsonantSrv(w) ? '으로' : '로'}`);
}
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '25mb' }));

// Health check: 배포 환경에서 API 라우트와 GEMINI_API_KEY 설정을 바로 확인한다.
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    runtime: process.env.VERCEL ? 'vercel' : 'local',
    hasGeminiKey: !!process.env.GEMINI_API_KEY,
    today: formatDateLocal(new Date()),
  });
});

// Initialize GoogleGenAI
const getAIClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

function buildChefSystemInstruction(todayStr: string): string {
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
3. 레시피에 필요한 재료 중 냉장고에 없지만 다른 보유 재료로 대신 쓸 수 있으면 substitutions에 { required: 원래 재료, use: 보유 재료, note: 설명 } 형태로 제안하세요.
4. 보유 재료로도 대체할 수 없는 재료만 missingIngredientsToBuy에 넣으세요. 소금·설탕·간장·식용유·고춧가루·마늘·밥 같은 기본 양념·상비 재료는 제외하세요.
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

interface FallbackIngredient {
  name: string;
  quantity?: string;
  expiryDate?: string;
  status?: 'fresh' | 'warning' | 'expired';
  itemType?: string;
}

// Sanitize recipes against actual inventory to prevent any ghost ingredients (e.g. 콩나물)
function sanitizeRecipesAgainstInventory(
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
      .trim()
      .toLowerCase();
    return validNamesLower.some((v) => v.includes(clean) || clean.includes(v));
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
function parseSpokenIngredientToken(token: string, idx: number): FallbackIngredient {
  const now = new Date();
  // Detect explicit date if written in token
  const explicitDateMatch = token.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  const shortDateMatch = !explicitDateMatch ? token.match(/(\d{1,2})[/](\d{1,2})/) : null;

  // Strip bracketed annotations for clean name/quantity parsing
  let core = token.replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '').trim();

  // Normalize Korean spoken units & numbers
  const koreanNumMap: Record<string, string> = {
    '한': '1',
    '하나': '1',
    '두': '2',
    '둘': '2',
    '세': '3',
    '셋': '3',
    '네': '4',
    '넷': '4',
    '다섯': '5',
    '여섯': '6',
    '일곱': '7',
    '여덟': '8',
    '아홉': '9',
    '열': '10',
  };

  core = core
    .replace(/그램/g, 'g')
    .replace(/킬로그램|키로그램|킬로|키로/g, 'kg')
    .replace(/밀리리터|미리/g, 'ml')
    .replace(/리터/g, 'L');

  let quantity = '1개';
  let name = core;

  // Match "반 단", "반 모", "반 포기", "반 봉지", "반 개"
  const halfMatch = core.match(/^(.*?)\s*(반\s*(?:판|단|모|포기|봉지|봉|개|팩|통|캔|마리|근|병|줄|쪽))\s*$/);
  // Match Korean numeral + unit: "한 판", "두 모", "세 개"
  const korNumMatch = !halfMatch
    ? core.match(/^(.*?)\s*(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(판|단|모|포기|봉지|봉|개|알|구|팩|통|캔|마리|근|병|줄|쪽|스푼)\s*$/)
    : null;
  // Match digit + unit: "300g", "2개", "1.5kg"
  const digitMatch = !halfMatch && !korNumMatch
    ? core.match(/^(.*?)\s*(\d+(?:\.\d+)?\s*(?:판|단|모|포기|봉지|봉|개|알|구|팩|통|캔|마리|근|병|줄|쪽|스푼|g|kg|ml|L|l))\s*$/i)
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

function ensureParsedIngredientsHaveExpiry(items: any[]): any[] {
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

/** (2026-12-09) 재료 이름을 요리 이름에 끼워 맞추던 템플릿 엔진은 삭제했습니다.
 * 추천은 src/utils/realRecipes.ts 의 실제 레시피 카탈로그에서만 고릅니다. */

// Smart fallback generator that strictly respects actual inventory ingredients without hallucination
function generateSmartChefFallback(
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

  // 1. Gather concrete inventory items
  let inventory: FallbackIngredient[] = [];

  // In extract mode, ALWAYS parse newly entered textPrompt/extraContext first!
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

  // If no inventory gathered yet, parse from prompt text
  if (inventory.length === 0 && combined.trim()) {
    const tokens = combined
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !t.includes('http') && !t.includes('{') && !t.includes('}'));

    inventory = tokens.slice(0, 20).map((t, idx) => parseSpokenIngredientToken(t, idx));
  }

  // 2. 실제 레시피 카탈로그에서 추천을 고른다.
  //    - 재료 이름을 요리 템플릿에 끼워 넣지 않는다. 카탈로그에 있는 실제 요리만 쓴다.
  //    - 보유 재료 일치율·주재료 보유 여부가 높은 요리 우선, 임박 재료가 주재료면 가산점.
  //    - 최근 추천 제외 + 점수 가중 랜덤이라 새로고침마다 5개가 달라진다.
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
function attachMealKitPairing(
  data: any,
  inventory: FallbackIngredient[] | null | undefined,
  offset: number = 0
) {
  if (!data || !data.recipes) return data;
  const pair = buildMealKitPairing((inventory || []) as any[], offset);
  if (pair) data.recipes.mealKitPair = pair;
  return data;
}

// Helper to parse image input safely avoiding Gemini 400 base64 errors on SVGs
// '먹고 싶은 음식' 맞춤 레시피를 응답에 붙인다 (폴백·Gemini 공통)
function attachDesiredDish(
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
function ensureDesiredDish(
  data: any,
  desiredDish: string | undefined,
  inventory: FallbackIngredient[] | null | undefined
) {
  const wanted = typeof desiredDish === 'string' ? desiredDish.trim() : '';
  if (!wanted || !data || !data.recipes) return data;
  const sanitized = data.recipes.dishRecipe
    ? sanitizeDishRecipe(data.recipes.dishRecipe, (inventory || []) as any[])
    : null;
  data.recipes.dishRecipe =
    sanitized || buildDishRecipe(wanted, (inventory || []) as any[]);
  return data;
}

function parseImagePayload(imageBase64?: string, mimeType?: string): {
  inlineData?: { mimeType: string; data: string };
  extractedText?: string;
} {
  if (!imageBase64) return {};

  // Check if it's an SVG data URI or raw SVG XML
  if (imageBase64.includes('image/svg+xml') || imageBase64.includes('<svg')) {
    try {
      const decoded = decodeURIComponent(imageBase64);
      const matches = decoded.match(/<text[^>]*>(.*?)<\/text>/gi);
      const labels = matches
        ? matches.map((m) => m.replace(/<[^>]+>/g, '').trim()).filter(Boolean)
        : [];
      return {
        extractedText: labels.length > 0
          ? `[제출된 이미지(영수증/선반) 텍스트 라벨 추출]:\n${labels.join(', ')}`
          : undefined,
      };
    } catch (_) {
      return {};
    }
  }

  // Handle standard raster base64 data URLs: data:image/png;base64,...
  const match = imageBase64.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    const detectedMime = match[1].toLowerCase();
    const rawData = match[2].trim();
    // Only accept valid raster image MIME types supported by Gemini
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

  // If raw base64 string provided without prefix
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

// API: Analyze Fridge (Text or Image)
app.post('/api/analyze-fridge', async (req: Request, res: Response) => {
  try {
    const { text, imageBase64, mimeType, mainIngredients, currentIngredients, mode, desiredDish, pairingOffset, variation, excludeTitles, seed } =
      req.body;
    const recipeVariation = Number(variation) || 0;
    const varietySeed = Number(seed) || 0;
    const avoidTitles: string[] = Array.isArray(excludeTitles)
      ? excludeTitles.filter((t: any) => typeof t === 'string').slice(0, 24)
      : [];
    const isExtractMode = mode === 'extract';
    const wantedDish =
      !isExtractMode && typeof desiredDish === 'string' ? desiredDish.trim() : '';
    const todayStr = formatDateLocal(new Date());

    const inventoryList: FallbackIngredient[] | null =
      Array.isArray(currentIngredients) && currentIngredients.length > 0
        ? currentIngredients
        : null;

    const parsedImage = parseImagePayload(imageBase64, mimeType);
    const combinedContext = [text, parsedImage.extractedText].filter(Boolean).join('\n');
    const mainDirective =
      Array.isArray(mainIngredients) && mainIngredients.length > 0
        ? `\n[★ 중요: 사용자가 지정한 메인 식재료: ${mainIngredients.join(', ')}]\n반드시 지정된 메인 식재료(${mainIngredients.join(', ')})를 주인공으로 삼아 맛있는 요리 레시피를 제안하세요.`
        : '';

    const dishDirective =
      wantedDish && !isExtractMode
        ? `\n\n[★ 사용자가 지금 먹고 싶어 하는 음식: "${wantedDish}" ★]
- recipes.dishRecipe에 반드시 "${wantedDish}" 레시피를 작성하세요. 다른 음식으로 바꾸지 마세요.
- 냉장고 보유 재료를 최대한 활용하고, 없는 재료는 보유 재료로 대체(substitutions)하거나 부족 재료(missingIngredientsToBuy)로 나누세요.
- steps에는 실제 보유·대체 재료 이름을 넣어 4~6단계로 구체적으로 쓰세요.`
        : '';

    const extractDirective = isExtractMode
      ? `\n\n[★ 신규 등록 추출 모드 ★]
- parsedIngredients 배열에는 오직 사용자가 지금 입력한 텍스트/음성 메모나 사진 속 신규 식재료들만 추출해 주세요(기존 냉장고 보유 목록을 중복 복사하지 마세요).
- 날짜가 적혀 있지 않은 품목도 오늘(${todayStr}) 기준으로 품목 특성에 맞는 예상 소비기한(YYYY-MM-DD)을 반드시 자동으로 채워주세요.`
      : '';

    // If current registered ingredients exist, construct a strict inventory list directive
    let inventoryDirective = '';
    if (!isExtractMode && inventoryList && inventoryList.length > 0) {
      const itemsFormatted = inventoryList
        .map(
          (i) =>
            `- ${i.name} (수량: ${i.quantity || '1개'}, 유통기한/보관일: ${i.expiryDate || '정보 없음'}, 상태: ${i.status || '확인 필요'}, 구분: ${i.itemType === 'side_dish' ? '반찬' : '식재료'})`
        )
        .join('\n');

      inventoryDirective = `\n\n[★ 사용자의 실제 냉장고 보유 식재료 목록 (총 ${inventoryList.length}개) ★]\n${itemsFormatted}\n
[★ 엄격 준수 규칙 - 식재료 임의 날조 절대 금지 ★]
1. 위 보유 식재료 목록에 존재하지 않는 재료(예: 콩나물이 없는데 콩나물 요리를 추천하거나, 콩나물을 usedExpiringIngredients에 넣는 행위)를 절대로 '유통기한 임박 레시피(urgentRecipe)'의 구출 재료(usedExpiringIngredients)나 주재료로 날조하지 마세요!
2. '유통기한 임박 레시피(urgentRecipe)'는 반드시 사용자의 실제 재고 중 유통기한이 가장 임박하거나 지난 재료(또는 사용자가 지정한 메인 재료)만을 최우선 구출 재료(usedExpiringIngredients)로 지정해야 합니다.
3. 기본 양념(소금, 간장, 참기름, 식용유, 설탕, 고춧가루, 다진 마늘, 밥 등)을 제외한 모든 새로운 재료는 오직 '확장 레시피(expansionRecipes)'의 '추가 구매 필요 재료(missingIngredientsToBuy)'나 '쇼핑 리스트(shoppingList)'에만 위치해야 합니다.
4. 사용자의 실제 재고(${inventoryList.map((i) => i.name).join(', ')})만을 바탕으로 최고의 레시피를 제안하세요.
5. 보유 목록에 샌드위치·칼국수·파스타·만두·피자·돈까스·볶음밥·떡볶이·찌개 같은 '완제품/밀키트'가 있으면 일반 요리 주재료로 볶거나 끓이지 말고, 포장대로 데워 먹는 품목으로만 다루세요. 이 품목의 곁들임 사이드 조합은 별도 카드로 표시됩니다.`;
    }

    // Gemini 연결 시에도 매번 다른 메뉴가 나오도록 이번 추천의 '변주'를 지시한다.
    const varietyStyles = [
      '담백한 구이·조림',
      '얼큰한 국물·찌개',
      '간단한 덮밥·볶음밥',
      '새콤한 무침·샐러드',
      '든든한 전골·볶음',
      '고소한 버터·간장 풍미',
    ];
    const styleHint =
      varietyStyles[Math.abs(recipeVariation * 7 + varietySeed + (isExtractMode ? 1 : 0)) % varietyStyles.length];
    const varietyDirective = isExtractMode
      ? ''
      : `\n\n[★ 이번 추천 변주 ★]\n- 이번에는 '${styleHint}' 쪽으로 메뉴를 구성해 주세요.\n- 최근에 추천한 메뉴(${avoidTitles.length ? avoidTitles.join(', ') : '없음'})와 겹치지 않게 서로 다른 요리를 제안하세요.`;

    const ai = getAIClient();
    if (!ai) {
      console.warn('GEMINI_API_KEY not found. Using intelligent chef fallback.');
      const fallback = generateSmartChefFallback(
        text,
        parsedImage.extractedText,
        mainIngredients,
        inventoryList || undefined,
        isExtractMode ? 'extract' : 'recommend',
        recipeVariation,
        avoidTitles,
        varietySeed
      );
      attachDesiredDish(fallback, wantedDish, inventoryList);
      attachMealKitPairing(fallback, inventoryList, Number(pairingOffset) || 0);
      return res.json({ success: true, data: fallback });
    }

    const contents: any[] = [];

    if (parsedImage.inlineData) {
      contents.push({
        inlineData: parsedImage.inlineData,
      });
      contents.push({
        text: `다음 냉장고 내부 또는 영수증 사진을 정밀 분석해주세요. 
식재료 이름과 추정 유통기한/상태를 파악하고, 유통기한 임박 레시피, 남은 재료 대체 레시피, 확장 레시피 및 쇼핑 리스트를 도출하세요.${mainDirective}${dishDirective}${extractDirective}${inventoryDirective}${varietyDirective}
사용자 추가 메모: ${combinedContext || '없음'}`,
      });
    } else {
      contents.push({
        text: `다음 냉장고 보관 식재료 텍스트(또는 음성 메모)를 정밀 분석해주세요:
"${combinedContext || '냉장고 재료'}"${mainDirective}${dishDirective}${extractDirective}${inventoryDirective}${varietyDirective}

식재료 이름, 수량, 유통기한(날짜 미입력 항목은 오늘 ${todayStr} 기준 품목별 예상 소비기한 자동 지정)을 파악하고, 3가지 핵심 레시피와 쇼핑 리스트를 도출하세요.`,
      });
    }

    // Wrap in Promise.race with a generous 18-second timeout to allow complete recipe generation
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini API timeout - using smart chef engine')), 18000)
    );

    const geminiCall = ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: { parts: contents },
      config: {
        systemInstruction: buildChefSystemInstruction(todayStr),
        responseMimeType: 'application/json',
        temperature: 0.7,
      },
    });

    const response = await Promise.race([geminiCall, timeoutPromise]);
    const outputText = response.text || '';
    let parsed: any;

    try {
      // Clean up markdown fences if present
      const cleaned = outputText
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();
      parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed?.parsedIngredients)) {
        parsed.parsedIngredients = ensureParsedIngredientsHaveExpiry(parsed.parsedIngredients);
      }
      if (parsed?.recipes && !isExtractMode) {
        parsed.recipes = sanitizeRecipesAgainstInventory(parsed.recipes, inventoryList);
        ensureDesiredDish(parsed, wantedDish, inventoryList);
      }
    } catch (parseErr) {
      console.error('Failed to parse model JSON:', parseErr, outputText);
      parsed = generateSmartChefFallback(
        text,
        parsedImage.extractedText,
        mainIngredients,
        inventoryList || undefined,
        isExtractMode ? 'extract' : 'recommend',
        recipeVariation,
        avoidTitles,
        varietySeed
      );
    }
    attachDesiredDish(parsed, wantedDish, inventoryList);
    if (!isExtractMode) attachMealKitPairing(parsed, inventoryList, Number(pairingOffset) || 0);

    return res.json({ success: true, data: parsed });
  } catch (err: any) {
    console.warn('Handling request with smart chef engine fallback:', err?.message || err);
    const parsedImage = parseImagePayload(req.body?.imageBase64, req.body?.mimeType);
    const fallback = generateSmartChefFallback(
      req.body?.text,
      parsedImage.extractedText,
      req.body?.mainIngredients,
      req.body?.currentIngredients,
      req.body?.mode === 'extract' ? 'extract' : 'recommend',
      Number(req.body?.variation) || 0,
      Array.isArray(req.body?.excludeTitles)
        ? req.body.excludeTitles.filter((t: any) => typeof t === 'string').slice(0, 24)
        : [],
      Number(req.body?.seed) || 0
    );
    attachDesiredDish(fallback, req.body?.desiredDish, req.body?.currentIngredients);
    attachMealKitPairing(
      fallback,
      req.body?.currentIngredients,
      Number(req.body?.pairingOffset) || 0
    );
    return res.json({
      success: true,
      data: fallback,
      note: '스마트 셰프 레시피 엔진이 즉시 가동되었습니다.',
    });
  }
});

// API: Generate illustrative stylized food image using Imagen / Gemini
app.post('/api/generate-ingredient-image', async (req: Request, res: Response) => {
  try {
    const { ingredientName } = req.body;
    if (!ingredientName) {
      return res.status(400).json({ error: 'ingredientName is required' });
    }

    const ai = getAIClient();
    if (!ai) {
      return res.json({ success: true, imageUrl: null });
    }

    const prompt = `A charming, stylized, illustrative culinary illustration of food ingredient "${ingredientName}". Cute storybook vector and watercolor art style, cozy kitchen aesthetic, isolated on a clean soft cream background, studio lighting, appetizing and whimsical food sticker, vibrant colors, high quality.`;

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Image generation timeout')), 4500)
    );

    const callPromise = ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: {
        parts: [{ text: prompt }],
      },
      config: {
        imageConfig: {
          aspectRatio: '1:1',
        },
      },
    });

    const response = await Promise.race([callPromise, timeoutPromise]);
    let base64Data: string | null = null;

    if (response?.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || 'image/png';
          base64Data = `data:${mime};base64,${part.inlineData.data}`;
          break;
        }
      }
    }

    return res.json({ success: true, imageUrl: base64Data });
  } catch (err: any) {
    console.warn('Image generation fallback used:', err?.message || err);
    return res.json({ success: true, imageUrl: null });
  }
});

// API: Audio Voice Guidance (TTS)
app.post('/api/tts', async (req: Request, res: Response) => {
  try {
    const { text, voiceName = 'Kore' } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Text is required for TTS' });
    }

    const ai = getAIClient();
    if (!ai) {
      return res.status(503).json({ error: 'AI Client unavailable' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `친절하고 명쾌한 한국인 셰프 어조로 말해주세요: ${text}`,
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceName as any },
          },
        },
      },
    });

    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      return res.status(500).json({ error: 'Audio generation failed' });
    }

    return res.json({ success: true, audioBase64: base64Audio });
  } catch (err: any) {
    console.error('TTS error:', err);
    return res.status(500).json({ error: err.message || 'TTS failed' });
  }
});

// Setup Vite middleware in dev or static files in prod
async function startServer() {
  const server = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  server.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

// Vercel 같은 서버리스 환경에서는 Express 앱만 내보내고 포트를 열지 않는다.
if (!process.env.VERCEL) {
  startServer();
}

export default app;
