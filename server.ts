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

/** 양념·향신 채소는 '구출 레시피' 주인공으로 쓰지 않는다 */
const HERO_EXCLUDE_PATTERN =
  /^(소금|설탕|간장|진간장|국간장|참기름|들기름|식용유|올리브유|올리브오일|고춧가루|후추|후춧가루|통깨|깨소금|물|고추장|초고추장|된장|쌈장|춘장|굴소스|맛술|미림|올리고당|물엿|식초|양조식초|발사믹식초|전분|밀가루|부침가루|버터|마늘|다진\s?마늘|대파|쪽파|청양고추|홍고추|베트남건고추|건대추|치아씨드|와사비|케첩|마요네즈|머스타드|홀그레인머스타드)$/;

/** 소스·양념·밀키트·완제품 이름에는 요리 주인공으로 쓰기 어려운 품목이 많다 */
const HERO_EXCLUDE_INCLUDES =
  /케첩|마요|와사비|머스타드|소스|드레싱|양념|액젓|액$|시럽|잼|식초|맛술|미림|올리고당|물엿|청$|가루|시즈닝|주스|김자반|구운김|샌드위치|치아바타|바게트|핫도그|브리또|또띠아|칼국수|빠네|파스타|피자|돈까스|만두|교자|떡볶이|리조또|그라탕|즉석|블루베리|딸기|망고|바나나|포도|키위/;

function isHeroIngredient(name?: string): boolean {
  const cleaned = (name || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return false;
  if (HERO_EXCLUDE_PATTERN.test(cleaned)) return false;
  return !HERO_EXCLUDE_INCLUDES.test(cleaned);
}

function isExpiringStatus(status?: string): boolean {
  return status === 'expired' || status === 'warning';
}

/* =====================================================================
 * 추천 다양화 엔진 (2026-12-09)
 *  - 같은 냉장고 재료라도 '처음 추천'마다 다른 메뉴가 나오도록
 *    ① 주인공 재료를 '임박 우선 + 가중 랜덤'으로 뽑고
 *    ② 요리 모양(템플릿)도 가중 랜덤으로 골라 조합을 흩뜨린다.
 *  - variation(다시 추천 횟수)과 seed(세션 난수)로 시드를 만들어
 *    같은 요청은 재현되지만 새 세션에서는 다른 결과가 나온다.
 * ===================================================================== */

/** 재현 가능한 난수 생성기(mulberry32) */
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

function pickWithRandom<T>(items: T[], rand: () => number): T {
  return items[Math.min(items.length - 1, Math.max(0, Math.floor(rand() * items.length)))];
}

/** 가중치대로 하나 고른다 (임박 재료일수록 높은 가중치) */
function pickWeighted<T>(items: T[], weights: number[], rand: () => number): T {
  if (items.length === 0) throw new Error('pickWeighted: empty list');
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (total <= 0) return pickWithRandom(items, rand);
  let point = rand() * total;
  for (let i = 0; i < items.length; i += 1) {
    point -= Math.max(0, weights[i]);
    if (point <= 0) return items[i];
  }
  return items[items.length - 1];
}

function heroPriorityWeight(status?: string): number {
  if (status === 'expired') return 4;
  if (status === 'warning') return 2.4;
  return 1;
}

/** 요리 주인공 분류 — 재료에 맞는 메뉴 묶음을 고른다 */
function classifyHeroName(name: string): string {
  if (/김치|묵은지|깍두기|장조림|멸치볶음|진미채|장아찌|젓갈|나물|무침|조림|볶음|반찬/.test(name)) {
    return 'kimchi';
  }
  if (/삼겹살|목살|소고기|돼지고기|닭고기|스팸|햄|베이컨|차돌박이|고기|소시지|불고기|닭가슴살|안심|등심/.test(name)) {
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

interface FallbackMenuTemplate {
  dish: (hero: string, sec: string) => string;
  steps: (hero: string, sec: string) => string[];
  seasoning?: string;
  minutes?: number;
  /** 이 재료에는 어울리지 않는 요리 모양이면 제외한다 (예: 계란 + 달걀말이) */
  avoid?: RegExp;
}

const MEAT_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 파기름 고소구이`,
    steps: (hero, sec) => [
      `팬을 달군 뒤 손질한 ${hero}을(를) 중불에 올려 기름이 배어 나올 때까지 3분간 굽습니다.`,
      `${sec}과(와) 다진 마늘 1스푼을 넣고 고기 기름에 달달 볶아 감칠맛을 더합니다.`,
      `진간장 1스푼과 후춧가루를 살짝 둘러 불맛을 입힙니다.`,
      `노릇하게 구워진 ${hero}에 참기름을 살짝 둘러 따뜻하게 담아냅니다.`,
    ],
    seasoning: '진간장 1스푼, 다진 마늘 1스푼, 참기름 1스푼, 식용유 1스푼, 후추 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 간장 버터구이`,
    steps: (hero, sec) => [
      `${hero}을(를) 키친타월로 눌러 물기를 닦고 한 입 크기로 썹니다.`,
      `팬에 버터 반 조각과 다진 마늘 1스푼을 넣고 중약불에서 향을 냅니다.`,
      `${hero}을(를) 올려 앞뒤로 2~3분씩 노릇하게 굽고 ${sec}을(를) 곁들여 볶습니다.`,
      `진간장 1스푼과 올리고당 반 스푼을 둘러 윤기 나게 졸인 뒤 통깨를 뿌립니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 1스푼, 진간장 1스푼, 올리고당 반 스푼, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 매콤 고추장 불고기`,
    steps: (hero, sec) => [
      `고추장 1스푼, 고춧가루 1스푼, 진간장 1스푼, 올리고당 1스푼, 다진 마늘 1스푼을 섞어 양념장을 만듭니다.`,
      `${hero}을(를) 먹기 좋게 썰어 양념장에 10분간 버무려 둡니다.`,
      `달군 팬에 ${sec}을(를) 먼저 볶아 향을 낸 뒤 양념한 ${hero}을(를) 넣고 센 불에서 3분간 볶습니다.`,
      `남은 양념에 물 3스푼을 넣어 자작하게 졸이고 참기름으로 마무리합니다.`,
    ],
    seasoning: '고추장 1스푼, 고춧가루 1스푼, 진간장 1스푼, 올리고당 1스푼, 다진 마늘 1스푼',
    minutes: 18,
  },
  {
    dish: (hero) => `${hero} 마늘 종지 볶음`,
    steps: (hero, sec) => [
      `다진 마늘 1스푼과 진간장 1스푼, 올리고당 반 스푼, 물 2스푼을 미리 섞어 둡니다.`,
      `팬에 기름을 두르고 ${sec}을(를) 센 불에 30초 볶아 향을 냅니다.`,
      `${hero}을(를) 넣고 센 불에서 겉면이 노릇해지도록 3분간 볶습니다.`,
      `미리 섞은 종지 양념을 부어 1분간 버무리듯 볶아 통깨를 뿌립니다.`,
    ],
    seasoning: '진간장 1스푼, 다진 마늘 1스푼, 올리고당 반 스푼, 식용유 1스푼, 통깨 약간',
    minutes: 12,
  },
];

const TOFU_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 칼칼 조림 & 짜글이`,
    steps: (hero, sec) => [
      `냄비에 ${hero}을(를) 도톰하게 썰어 바닥에 깔아줍니다.`,
      `위에 ${sec}을(를) 얹고 고춧가루 1.5스푼, 진간장 2스푼, 다진 마늘 1스푼, 물 200ml를 부어줍니다.`,
      `센 불로 끓어오르면 중약불로 줄이고 양념이 배도록 5분간 졸여냅니다.`,
      `참기름과 통깨를 얹어 밥 위에 비벼 먹기 좋게 담아냅니다.`,
    ],
    seasoning: '고춧가루 1.5스푼, 진간장 2스푼, 다진 마늘 1스푼, 참기름 1스푼, 통깨 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 간장 버터 스테이크`,
    steps: (hero, sec) => [
      `${hero}을(를) 두툼하게 썰어 키친타월로 물기를 빼 줍니다.`,
      `달군 팬에 버터 반 조각을 녹이고 ${hero}을(를) 올려 앞뒤로 노릇하게 굽습니다.`,
      `${sec}과 다진 마늘 반 스푼을 넣고 1분간 함께 볶습니다.`,
      `진간장 1스푼과 후추를 살짝 둘러 불을 끄고 잔열로 마무리합니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 반 스푼, 진간장 1스푼, 후추 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 달걀 탕`,
    steps: (hero, sec) => [
      `냄비에 물 500ml와 진간장 1스푼, 다진 마늘 반 스푼을 넣고 끓입니다.`,
      `${hero}을(를) 한 입 크기로 썰어 넣고 3분간 끓입니다.`,
      `계란 1알을 풀어 국물에 천천히 부어주고 ${sec}을(를) 송송 넣습니다.`,
      `소금으로 간을 맞추고 참기름을 몇 방울 떨어뜨려 마무리합니다.`,
    ],
    seasoning: '진간장 1스푼, 다진 마늘 반 스푼, 계란 1알, 소금 약간, 참기름 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 새송이 들기름 조림`,
    steps: (hero, sec) => [
      `${hero}을(를) 도톰하게 썰고 ${sec}은(는) 어슷하게 썹니다.`,
      `냄비 바닥에 들기름 반 스푼을 두르고 ${hero}을(를) 가지런히 깔아줍니다.`,
      `진간장 2스푼, 물 100ml, 대파를 넣고 중불에서 5분간 조립니다.`,
      `국물이 자작해지면 통깨를 뿌리고 들기름을 살짝 더 둘러냅니다.`,
    ],
    seasoning: '들기름 1스푼, 진간장 2스푼, 물 100ml, 통깨 약간',
    minutes: 15,
  },
];

const KIMCHI_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 매콤 고소 볶음밥`,
    steps: (hero, sec) => [
      `팬에 식용유 2스푼을 두르고 송송 썬 ${sec}을(를) 볶아 향긋한 파기름을 만듭니다.`,
      `먹기 좋게 자른 ${hero}을(를) 넣고 센 불에서 2~3분간 달달 볶아 감칠맛을 냅니다.`,
      `따뜻한 밥 1공기를 넣고 주걱을 세워 고슬고슬하게 볶아줍니다.`,
      `진간장 반 스푼으로 불맛을 낸 뒤 참기름과 김가루를 둘러 완성합니다.`,
    ],
    seasoning: '진간장 반 스푼, 참기름 1스푼, 식용유 2스푼, 김가루 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 얼큰 찌개`,
    steps: (hero, sec) => [
      `냄비에 참기름 반 스푼을 두르고 ${hero}을(를) 2분간 볶아 감칠맛을 끌어올립니다.`,
      `물 500ml를 붓고 고춧가루 1스푼, 진간장 1스푼, 다진 마늘 1스푼을 넣어 끓입니다.`,
      `두부나 ${sec}이(가) 있으면 한 입 크기로 썰어 넣고 5분간 더 끓입니다.`,
      `계란을 풀어 넣거나 대파를 올려 마무리하면 든든한 한 끼가 됩니다.`,
    ],
    seasoning: '고춧가루 1스푼, 진간장 1스푼, 다진 마늘 1스푼, 참기름 반 스푼',
    minutes: 18,
  },
  {
    dish: (hero) => `${hero} 달걀말이`,
    steps: (hero, sec) => [
      `${hero}을(를) 잘게 다져 수분을 살짝 짜 둡니다.`,
      `계란 2알을 풀고 다진 ${hero}과 송송 썬 ${sec}, 소금 한 꼬집을 섞습니다.`,
      `약불로 달군 팬에 계란물을 부어 반쯤 익으면 한쪽부터 말아줍니다.`,
      `한 김 식혀 먹기 좋게 썰어내면 도시락 반찬으로도 좋습니다.`,
    ],
    seasoning: '계란 2알, 소금 한 꼬집, 식용유 1스푼, 참기름 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 두부 볶음`,
    steps: (hero, sec) => [
      `두부 반 모를 한 입 크기로 썰어 키친타월로 물기를 닦습니다.`,
      `팬에 기름을 두르고 두부를 노릇하게 구워 따로 덜어 둡니다.`,
      `${hero}과(와) ${sec}을(를) 넣고 센 불에서 2분간 볶습니다.`,
      `구운 두부를 다시 넣고 진간장 반 스푼, 참기름으로 간해 담아냅니다.`,
    ],
    seasoning: '두부 반 모, 진간장 반 스푼, 참기름 1스푼, 식용유 1스푼, 통깨 약간',
    minutes: 15,
  },
];

const EGG_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 포슬포슬 스크램블`,
    steps: (hero, sec) => [
      `볼에 ${hero}을(를) 풀고 소금 한 꼬집과 참기름 반 스푼을 넣어 섞습니다.`,
      `송송 썬 ${sec}을(를) 계란물에 섞어 식감을 더합니다.`,
      `약불로 달군 팬에 계란물을 부어 포슬포슬하게 저어가며 익힙니다.`,
      `촉촉할 때 불을 끄고 잔열로 마무리해 담아냅니다.`,
    ],
    seasoning: '소금 한 꼬집, 참기름 반 스푼, 식용유 1스푼',
    minutes: 8,
  },
  {
    dish: (hero) => `${hero} 뚝배기 찜`,
    steps: (hero, sec) => [
      `${hero} 3알을 풀어 물 150ml와 소금 한 꼬집을 넣고 곱게 섞습니다.`,
      `뚝배기에 체에 걸러 붓고 다진 ${sec}을(를) 얹습니다.`,
      `약불에서 주걱으로 저어가며 6~7분간 몽글몽글하게 익힙니다.`,
      `불을 끄고 참기름과 통깨를 살짝 올려 완성합니다.`,
    ],
    seasoning: '물 150ml, 소금 한 꼬집, 참기름 약간, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero}말이`,
    steps: (hero, sec) => [
      `${hero} 2알을 풀고 송송 썬 ${sec}, 소금 한 꼬집을 섞습니다.`,
      `약불로 달군 팬에 기름을 얇게 두르고 계란물을 부어줍니다.`,
      `반쯤 익으면 한쪽부터 천천히 말아 모양을 잡습니다.`,
      `한 김 식혀 도톰하게 썰어 담아냅니다.`,
    ],
    seasoning: '소금 한 꼬집, 식용유 1스푼, 참기름 약간',
    minutes: 10,
  },
  {
    dish: () => '간장 계란장 덮밥',
    steps: (hero, sec) => [
      `진간장 3스푼, 물 3스푼, 올리고당 1스푼, 다진 마늘 반 스푼을 섞어 양념장을 만듭니다.`,
      `${hero} 4알을 반숙으로 삶아 껍질을 벗기고 양념장에 10분간 담가 둡니다.`,
      `따뜻한 밥 위에 간장 계란과 송송 썬 ${sec}을(를) 올립니다.`,
      `양념장을 한 스푼 두르고 참기름과 통깨를 뿌려 비벼 먹습니다.`,
    ],
    seasoning: '진간장 3스푼, 올리고당 1스푼, 다진 마늘 반 스푼, 참기름 1스푼',
    minutes: 15,
  },
];

const MUSHROOM_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 버터 갈릭 볶음`,
    steps: (hero, sec) => [
      `손질한 ${hero}의 밑동을 정리하고 먹기 좋게 찢어 준비합니다.`,
      `팬에 버터 1조각과 다진 마늘 1스푼을 중약불에서 볶아 풍미를 냅니다.`,
      `${hero}과(와) ${sec}을(를) 넣고 센 불에서 2분간 빠르게 볶습니다.`,
      `진간장 1스푼과 통깨, 후춧가루를 둘러 쫄깃한 식감을 살려냅니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 1스푼, 진간장 1스푼, 통깨 약간, 후추 약간',
    minutes: 10,
  },
  {
    dish: (hero) => `${hero} 간장 버터구이`,
    steps: (hero, sec) => [
      `${hero}을(를) 반으로 갈라 겉면에 칼집을 살짝 냅니다.`,
      `팬에 버터를 녹이고 ${hero}을(를) 올려 앞뒤로 노릇하게 굽습니다.`,
      `진간장 1스푼과 올리고당 반 스푼을 섞어 앞뒤로 발라줍니다.`,
      `${sec}을(를) 곁들여 30초 볶고 통깨를 뿌려 담아냅니다.`,
    ],
    seasoning: '버터 1조각, 진간장 1스푼, 올리고당 반 스푼, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 두부 찌개`,
    steps: (hero, sec) => [
      `냄비에 물 500ml와 된장 1스푼을 풀어 끓입니다.`,
      `${hero}과(와) ${sec}을(를) 한 입 크기로 썰어 넣고 5분간 끓입니다.`,
      `두부 반 모를 도톰하게 썰어 넣고 3분 더 끓입니다.`,
      `대파와 다진 마늘 반 스푼을 넣고 한소끔 끓여 마무리합니다.`,
    ],
    seasoning: '된장 1스푼, 두부 반 모, 다진 마늘 반 스푼, 대파 약간',
    minutes: 18,
  },
  {
    dish: (hero) => `${hero} 들기름 무침`,
    steps: (hero, sec) => [
      `${hero}을(를) 팬에 살짝 구워 수분을 날리고 한 김 식힙니다.`,
      `볼에 ${hero}, ${sec}, 들기름 1스푼을 넣습니다.`,
      `진간장 반 스푼과 통깨, 소금 한 꼬집으로 간을 맞춰 조물조물 무칩니다.`,
      `밥 위에 얹거나 반찬으로 곁들여 담아냅니다.`,
    ],
    seasoning: '들기름 1스푼, 진간장 반 스푼, 소금 한 꼬집, 통깨 약간',
    minutes: 10,
  },
];

const SEAFOOD_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 노릇 구이`,
    steps: (hero, sec) => [
      `${hero}의 물기를 키친타월로 바싹 닦고 소금을 살짝 뿌립니다.`,
      `팬에 기름을 두르고 ${sec}을(를) 깔아 향이 나게 볶습니다.`,
      `${hero}을(를) 올려 중불에서 한 면당 3분씩 노릇하게 굽습니다.`,
      `레몬이나 식초를 살짝 두르고 참기름을 몇 방울 떨어뜨려 담아냅니다.`,
    ],
    seasoning: '소금 약간, 식용유 1스푼, 참기름 약간, 식초 약간',
    minutes: 15,
  },
  {
    dish: (hero) => `${hero} 간장 조림`,
    steps: (hero, sec) => [
      `냄비에 진간장 3스푼, 물 150ml, 올리고당 1스푼, 다진 마늘 1스푼을 넣고 끓입니다.`,
      `${hero}을(를) 넣고 중불에서 7분간 조립니다.`,
      `${sec}을(를) 큼직하게 썰어 넣고 3분 더 졸입니다.`,
      `국물이 자작해지면 불을 끄고 통깨를 뿌려 담아냅니다.`,
    ],
    seasoning: '진간장 3스푼, 올리고당 1스푼, 다진 마늘 1스푼, 통깨 약간',
    minutes: 20,
  },
  {
    dish: (hero) => `${hero} 칼칼 매운탕`,
    steps: (hero, sec) => [
      `냄비에 참기름 반 스푼을 두르고 ${hero}을(를) 살짝 볶습니다.`,
      `물 600ml를 붓고 고춧가루 1.5스푼, 진간장 1스푼, 다진 마늘 1스푼을 넣습니다.`,
      `${sec}과 두부를 넣고 7분간 보글보글 끓입니다.`,
      `대파를 넣고 한소끔 더 끓여 칼칼하게 마무리합니다.`,
    ],
    seasoning: '고춧가루 1.5스푼, 진간장 1스푼, 다진 마늘 1스푼, 참기름 반 스푼',
    minutes: 22,
  },
  {
    dish: (hero) => `${hero} 버터 구이`,
    steps: (hero, sec) => [
      `${hero}의 물기를 닦고 소금, 후추로 밑간합니다.`,
      `팬에 버터 1조각을 녹이고 다진 마늘 반 스푼을 볶습니다.`,
      `${hero}을(를) 올려 중불에서 앞뒤로 노릇하게 굽습니다.`,
      `${sec}을(를) 곁들여 볶고 진간장 반 스푼을 둘러 향을 더합니다.`,
    ],
    seasoning: '버터 1조각, 다진 마늘 반 스푼, 진간장 반 스푼, 소금·후추 약간',
    minutes: 12,
  },
];

const VEG_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (hero) => `${hero} 감칠맛 볶음`,
    steps: (hero, sec) => [
      `달군 팬에 식용유 1스푼을 두르고 ${sec}을(를) 중약불에서 1분간 볶아 향을 냅니다.`,
      `손질한 ${hero}을(를) 넣고 센 불에서 2~3분간 노릇하게 볶습니다.`,
      `진간장 1.5스푼, 올리고당 1스푼, 다진 마늘 반 스푼을 넣고 2분간 볶아냅니다.`,
      `불을 끄고 참기름과 통깨를 둘러 담아냅니다.`,
    ],
    seasoning: '진간장 1.5스푼, 올리고당 1스푼, 다진 마늘 반 스푼, 참기름 1스푼, 통깨 약간',
    minutes: 12,
  },
  {
    dish: (hero) => `${hero} 산뜻 무침`,
    steps: (hero, sec) => [
      `${hero}을(를) 먹기 좋은 크기로 썰어 찬물에 3분 담갔다가 물기를 뺍니다.`,
      `볼에 ${hero}, ${sec}, 식초 1스푼을 넣습니다.`,
      `진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼, 통깨로 간을 맞춥니다.`,
      `살살 버무려 그릇에 담고 통깨를 한 번 더 뿌립니다.`,
    ],
    seasoning: '식초 1스푼, 진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼, 통깨 약간',
    minutes: 10,
  },
  {
    dish: (hero) => `${hero} 버터 간장구이`,
    steps: (hero, sec) => [
      `${hero}을(를) 도톰하게 썰어 물기를 닦습니다.`,
      `팬에 버터 반 조각을 녹이고 ${hero}을(를) 올려 앞뒤로 굽습니다.`,
      `진간장 1스푼과 올리고당 반 스푼을 둘러 윤기 나게 코팅합니다.`,
      `${sec}을(를) 곁들여 30초 볶고 후추를 살짝 뿌려 담아냅니다.`,
    ],
    seasoning: '버터 반 조각, 진간장 1스푼, 올리고당 반 스푼, 후추 약간',
    minutes: 10,
  },
  {
    dish: (hero) => `${hero} 된장 들깨국`,
    steps: (hero, sec) => [
      `냄비에 물 600ml를 끓이고 된장 1.5스푼을 체에 걸러 풉니다.`,
      `${hero}과(와) ${sec}을(를) 한 입 크기로 썰어 넣고 5분간 끓입니다.`,
      `들깨가루 2스푼을 넣고 고소하게 3분 더 끓입니다.`,
      `다진 마늘 반 스푼과 대파를 넣고 한소끔 끓여 마무리합니다.`,
    ],
    seasoning: '된장 1.5스푼, 들깨가루 2스푼, 다진 마늘 반 스푼, 대파 약간',
    minutes: 15,
  },
];

/** 요리 주인공 분류별 메뉴 묶음 */
const MENU_POOLS: Record<string, FallbackMenuTemplate[]> = {
  meat: MEAT_MENUS,
  tofu: TOFU_MENUS,
  kimchi: KIMCHI_MENUS,
  egg: EGG_MENUS,
  mushroom: MUSHROOM_MENUS,
  seafood: SEAFOOD_MENUS,
  veg: VEG_MENUS,
};

/** '남은 재료 한 끼' 대체 레시피 템플릿 */
const ALT_MENUS: FallbackMenuTemplate[] = [
  {
    dish: (alt) => `든든한 ${alt} 덮밥`,
    steps: (alt) => [
      `팬에 ${alt}을(를) 먹기 좋은 크기로 손질해 노릇하게 볶아냅니다.`,
      `간장과 굴소스를 살짝 둘러 양념이 코팅되도록 센 불로 1분간 마무리합니다.`,
      `넓은 그릇에 따뜻한 밥을 담고 볶아낸 ${alt}을(를) 푸짐하게 얹습니다.`,
      `참기름과 김가루를 솔솔 뿌려 간편하게 비벼 드세요.`,
    ],
    seasoning: '굴소스 반 스푼, 진간장 1스푼, 참기름 1스푼, 김가루 약간',
    minutes: 15,
  },
  {
    dish: (alt) => `${alt} 달걀말이`,
    steps: (alt) => [
      `${alt}을(를) 잘게 다져 수분을 살짝 빼 둡니다.`,
      `계란 2알을 풀고 다진 ${alt}과 소금 한 꼬집을 섞습니다.`,
      `약불로 달군 팬에 계란물을 부어 반쯤 익으면 한쪽부터 말아줍니다.`,
      `한 김 식혀 도톰하게 썰어 담아냅니다.`,
    ],
    seasoning: '계란 2알, 소금 한 꼬집, 식용유 1스푼',
    minutes: 12,
    avoid: /계란|달걀/,
  },
  {
    dish: (alt) => `${alt} 산뜻 무침`,
    avoid: /계란|달걀|고기|삼겹살|목살|스팸|고등어|갈치/,
    steps: (alt) => [
      `${alt}을(를) 먹기 좋게 썰어 끓는 물에 1분 데친 뒤 찬물에 헹굽니다.`,
      `물기를 꼭 짜고 볼에 담습니다.`,
      `식초 1스푼, 진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼을 넣습니다.`,
      `통깨를 뿌려 조물조물 무쳐 담아냅니다.`,
    ],
    seasoning: '식초 1스푼, 진간장 반 스푼, 올리고당 반 스푼, 참기름 1스푼',
    minutes: 10,
  },
  {
    dish: (alt) => `${alt} 뚝배기 계란찜`,
    avoid: /계란|달걀|고기|삼겹살|목살|스팸|고등어|갈치|김치|묵은지/,
    steps: (alt) => [
      `${alt}을(를) 잘게 썰어 뚝배기에 담습니다.`,
      `계란 2알을 풀어 물 150ml와 함께 붓고 소금으로 간합니다.`,
      `약불에서 주걱으로 저어가며 6분간 몽글몽글하게 익힙니다.`,
      `참기름과 통깨를 살짝 올려 마무리합니다.`,
    ],
    seasoning: '계란 2알, 물 150ml, 소금 약간, 참기름 약간',
    minutes: 12,
  },
  {
    dish: (alt) => `${alt} 간장 버터 볶음`,
    steps: (alt) => [
      `${alt}을(를) 한 입 크기로 썰어 준비합니다.`,
      `팬에 버터 반 조각과 다진 마늘 반 스푼을 넣고 향을 냅니다.`,
      `${alt}을(를) 넣고 센 불에서 2분간 볶습니다.`,
      `진간장 1스푼과 후추를 둘러 1분 더 볶아 담아냅니다.`,
    ],
    seasoning: '버터 반 조각, 다진 마늘 반 스푼, 진간장 1스푼, 후추 약간',
    minutes: 10,
  },
];

interface FallbackExpansionTemplate {
  title: (hero: string) => string;
  used: (hero: string, sec: string) => string[];
  missing: string[];
  brief: (hero: string) => string;
  minutes?: number;
  /** 이 재료에는 어울리지 않는 요리면 제외한다 (예: 김치찜 크림 수프) */
  avoid?: RegExp;
}

/** 확장 레시피 후보 — 이 중 2~3개를 랜덤으로 골라 보여 준다. */
const EXPANSION_MENUS: FallbackExpansionTemplate[] = [
  {
    title: (hero) => `바삭 ${hero} 부침전`,
    used: (hero, sec) => [hero, sec],
    missing: ['부침가루 500g', '홍고추 1팩'],
    brief: (hero) => `${hero}을(를) 잘게 썰어 부침가루 반죽에 섞은 뒤 앞뒤로 노릇하게 부쳐냅니다.`,
  },
  {
    title: (hero) => `얼큰 ${hero} 뚝배기 전골`,
    used: (hero) => [hero],
    missing: ['느타리버섯 1팩', '알배기배추 1통'],
    brief: (hero) => `칼칼한 육수에 ${hero}과(와) 채소를 넣고 7분간 보글보글 끓여냅니다.`,
  },
  {
    title: (hero) => `고소한 ${hero} 치즈 리조또`,
    used: (hero) => [hero],
    missing: ['즉석밥 2개', '모차렐라 치즈 1봉'],
    brief: (hero) => `${hero}을(를) 볶아 밥과 함께 볶다가 우유와 치즈를 넣어 걸쭉하게 마무리합니다.`,
  },
  {
    title: (hero) => `${hero} 오믈렛`,
    used: (hero) => [hero],
    missing: ['달걀 6알', '우유 200ml'],
    brief: (hero) => `${hero}을(를) 볶아 달걀물에 섞고 약불에서 폭신하게 익혀 반으로 접어냅니다.`,
    minutes: 15,
  },
  {
    title: (hero) => `${hero} 볶음우동`,
    avoid: /계란|달걀/,
    used: (hero, sec) => [hero, sec],
    missing: ['우동사리 2개', '굴소스 1병'],
    brief: (hero) => `${hero}과(와) 채소를 볶다가 삶은 우동을 넣고 굴소스로 간해 볶아냅니다.`,
  },
  {
    title: (hero) => `${hero} 감자 샐러드`,
    avoid: /김치|묵은지|찌개|반찬|조림|볶음|김$|계란|달걀/,
    used: (hero) => [hero],
    missing: ['감자 3개', '마요네즈 1병'],
    brief: (hero) => `삶은 감자를 으깨고 ${hero}을(를) 다져 마요네즈와 버무려 샐러드로 냅니다.`,
    minutes: 25,
  },
  {
    title: (hero) => `${hero} 카레 덮밥`,
    used: (hero) => [hero],
    missing: ['카레가루 1봉', '양파 1개'],
    brief: (hero) => `${hero}과(와) 채소를 볶아 물을 붓고 카레가루를 풀어 밥 위에 얹어냅니다.`,
    minutes: 25,
  },
  {
    title: (hero) => `${hero} 크림 수프`,
    avoid: /김치|묵은지|찌개|반찬|조림|볶음|김$|계란|달걀|고등어|갈치/,
    used: (hero) => [hero],
    missing: ['우유 500ml', '생크림 200ml'],
    brief: (hero) => `${hero}을(를) 볶아 우유와 함께 끓인 뒤 믹서에 갈아 부드러운 수프로 냅니다.`,
    minutes: 25,
  },
];

/**
 * 주인공 재료를 고른다.
 * - 유통기한 임박·경고 재료는 우선순위 가중치를 높게 주되,
 * - 상위 후보군(최대 6개) 안에서 가중 랜덤으로 뽑아 매번 다른 재료가 뽑히게 한다.
 * - 최근 추천 제목(excludeTitles)에 이름이 들어간 재료는 뒤로 미룬다.
 */
function pickHeroByTurn(
  inventory: FallbackIngredient[],
  variation: number,
  excludeTitles: string[],
  seed = 0
): FallbackIngredient {
  const pool = inventory.filter((i) => isHeroIngredient(i.name));
  const candidates = pool.length > 0 ? pool : inventory;
  const rand = createVarietyRandom(Math.abs(Math.trunc(variation)) * 7919 + seed * 104729 + 17);
  // 같은 우선순위 안에서는 순서를 섞어, 유통기한이 하루 이른 재료만 계속 뽑히지 않게 한다.
  const shuffled = [...candidates];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const ordered = [...shuffled].sort(
    (a, b) => heroPriorityWeight(b.status) - heroPriorityWeight(a.status)
  );
  const isSeen = (item: FallbackIngredient) =>
    excludeTitles.some((title) => typeof title === 'string' && title.includes(item.name));
  const topN = Math.max(3, Math.min(6, ordered.length));
  const top = ordered.slice(0, topN);
  let picks = top.filter((item) => !isSeen(item));
  if (picks.length === 0) picks = ordered.filter((item) => !isSeen(item));
  if (picks.length === 0) picks = top;
  // 우선순위 가중치 + 약한 난수 흔들림으로 상위 후보군 안에서 매번 다르게 뽑는다.
  const weights = picks.map((item) => heroPriorityWeight(item.status) * (0.85 + rand() * 0.3));
  return pickWeighted(picks, weights, rand);
}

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

  // 2. Identify Hero Item (Strictly from actual inventory)
  let hero: FallbackIngredient;
  if (Array.isArray(mainIngredients) && mainIngredients.length > 0) {
    const requested = mainIngredients[0].trim();
    const matched = inventory.find((i) => i.name.toLowerCase().includes(requested.toLowerCase()));
    hero = matched || {
      name: requested,
      quantity: '1인분',
      expiryDate: addDaysToDate(estimateShelfLifeDaysWithDefault(requested), now),
      status: 'fresh',
      itemType: 'ingredient',
    };
    if (!matched) {
      inventory.unshift(hero);
    }
  } else if (inventory.length > 0) {
    hero = pickHeroByTurn(inventory, variation, excludeTitles);
  } else {
    // True empty fallback (only when no input at all)
    hero = { name: '달걀', quantity: '2알', expiryDate: addDaysToDate(14, now), status: 'fresh' };
    inventory = [
      hero,
      { name: '대파', quantity: '1/2대', expiryDate: addDaysToDate(7, now), status: 'fresh' },
    ];
  }

  const turn = Math.abs(Math.trunc(variation));
  const secondaryItems = inventory.filter(
    (i) =>
      i.name !== hero.name &&
      isHeroIngredient(i.name) &&
      i.itemType !== 'side_dish' &&
      !i.name.includes('냉동') &&
      i.name.trim().length <= 12
  );
  const secPool = secondaryItems.length > 0
    ? secondaryItems
    : inventory.filter(
        (i) =>
          i.name !== hero.name &&
          i.itemType !== 'side_dish' &&
          i.name.trim().length <= 12
      );
  const sec1 =
    secPool.length > 0
      ? pickWithRandom(secPool, createVarietyRandom(turn * 7919 + Number(seed || 0) * 104729 + 31))
      : { name: '대파', quantity: '송송 썬 것' };

  // 3. 주인공 재료에 맞는 메뉴 묶음에서 '가중 랜덤'으로 요리를 고른다.
  const heroName = hero.name;
  const heroIsExpiring = hero.status === 'expired' || hero.status === 'warning';
  const heroTag = heroIsExpiring ? '기한 임박' : '오늘의 추천';
  const varietyRand = createVarietyRandom(turn * 7919 + Number(seed || 0) * 104729 + 17);
  const compactText = (value: string) => String(value || '').replace(/[\s[\](){}·]/g, '');
  const recentTitles = excludeTitles.filter((t): t is string => typeof t === 'string');
  const isRecentDish = (dishName: string) => {
    const target = compactText(dishName);
    if (!target) return false;
    return recentTitles.some((title) => compactText(title).includes(target));
  };

  const menuPool = MENU_POOLS[classifyHeroName(heroName)] || VEG_MENUS;
  const freshMenus = menuPool.filter(
    (menu) =>
      !isRecentDish(menu.dish(heroName, sec1.name)) && !(menu.avoid && menu.avoid.test(heroName))
  );
  const menu = pickWithRandom(freshMenus.length > 0 ? freshMenus : menuPool, varietyRand);

  const formatIngLabel = (name: string, qty?: string) => {
    if (!qty || name.includes(qty)) return name;
    return `${name} ${qty}`;
  };
  const secLabel = sec1.name && sec1.name !== heroName ? sec1.name : '대파';
  const secQty = sec1.name && sec1.name !== heroName ? sec1.quantity || '약간' : '약간';

  // 4. 레시피 조립 — 구출·대체·확장 모두 시드 난수로 조합을 흩뜨린다.
  const urgentRecipe = {
    title: `${heroTag} ${menu.dish(heroName, secLabel)}`,
    usedExpiringIngredients: heroIsExpiring ? [heroName] : [],
    ingredients: [
      formatIngLabel(heroName, hero.quantity || '1~2인분'),
      formatIngLabel(secLabel, secQty),
      menu.seasoning || '진간장 1.5스푼, 다진 마늘 1스푼, 참기름 1스푼, 식용유 1스푼, 통깨 약간',
    ],
    steps: menu.steps(heroName, secLabel),
    estimatedTimeMinutes: menu.minutes || 15,
    difficulty: '쉬움' as const,
  };

  // 대체 레시피: 주인공과 다른 재료 + 다른 요리 모양
  const altCandidates = secPool.filter((item) => item.name !== heroName);
  const altFresh = altCandidates.filter(
    (item) => !recentTitles.some((title) => typeof title === 'string' && title.includes(item.name))
  );
  const altPool = altFresh.length > 0 ? altFresh : altCandidates;
  const altHero =
    altPool.length > 0
      ? pickWeighted(
          altPool,
          altPool.map((item, index) => Math.max(0.8, heroPriorityWeight(item.status) - index * 0.2)),
          varietyRand
        ).name
      : heroName;
  const altMenuPool = ALT_MENUS.filter(
    (template) =>
      !isRecentDish(template.dish(altHero, secLabel)) && !(template.avoid && template.avoid.test(altHero))
  );
  const altMenu = pickWithRandom(altMenuPool.length > 0 ? altMenuPool : ALT_MENUS, varietyRand);
  const alternativeRecipe = {
    title: altMenu.dish(altHero, secLabel),
    ingredients: [
      `${altHero} 1인분`,
      '따뜻한 밥 1공기',
      altMenu.seasoning || '굴소스 반 스푼, 진간장 1스푼, 참기름, 김가루',
    ],
    steps: altMenu.steps(altHero, secLabel),
    estimatedTimeMinutes: altMenu.minutes || 15,
    difficulty: '쉬움' as const,
  };

  // 확장 레시피: 후보 8종 중 2~3개를 랜덤으로 골라 매번 다른 조합을 보여 준다.
  const expansionCount = varietyRand() > 0.65 ? 3 : 2;
  const expansionPick: FallbackExpansionTemplate[] = [];
  const expansionRest = EXPANSION_MENUS.filter(
    (template) => !(template.avoid && template.avoid.test(heroName))
  );
  while (expansionPick.length < expansionCount && expansionRest.length > 0) {
    const idx = Math.min(expansionRest.length - 1, Math.floor(varietyRand() * expansionRest.length));
    expansionPick.push(expansionRest.splice(idx, 1)[0]);
  }
  const expansionRecipes = expansionPick.map((template) => ({
    title: template.title(heroName),
    currentIngredientsUsed: Array.from(new Set(template.used(heroName, secLabel).filter(Boolean))),
    missingIngredientsToBuy: template.missing,
    briefSteps: template.brief(heroName),
    estimatedTimeMinutes: template.minutes || 20,
  }));

  const shoppingList = Array.from(
    new Set(expansionPick.flatMap((template) => template.missing).slice(0, 3))
  ).map((item) => ({
    item,
    reason: '확장 레시피를 함께 만들 때 필요한 재료',
  }));
  if (shoppingList.length === 0) {
    shoppingList.push({ item: `신선한 ${heroName} 보충팩`, reason: '냉장고 재고 보충용' });
  }

  // 조사 보정·대괄호 정리 — 폴백 엔진이 만든 모든 문장에 적용
  const naturalizeText = (value: string) =>
    polishKoreanSrv(String(value).replace(/\[([^\]]+)\]/g, '$1'))
      .replace(/\s{2,}/g, ' ')
      .trim();

  const naturalizeRecipe = (recipe: any) => ({
    ...recipe,
    title: naturalizeText(String(recipe.title || '')),
    ingredients: Array.isArray(recipe.ingredients)
      ? recipe.ingredients.map((s: any) => naturalizeText(String(s)))
      : recipe.ingredients,
    steps: Array.isArray(recipe.steps)
      ? recipe.steps.map((s: any) => naturalizeText(String(s)))
      : recipe.steps,
    briefSteps: recipe.briefSteps ? naturalizeText(String(recipe.briefSteps)) : recipe.briefSteps,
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
      urgentRecipe: naturalizeRecipe(urgentRecipe),
      alternativeRecipe: naturalizeRecipe(alternativeRecipe),
      expansionRecipes: expansionRecipes.map(naturalizeRecipe),
    },
    shoppingList: shoppingList.map((s) => ({
      ...s,
      item: naturalizeText(s.item),
      reason: naturalizeText(s.reason),
    })),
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
