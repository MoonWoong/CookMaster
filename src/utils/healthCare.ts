/**
 * 혈관 케어 레시피 태그 판정 모듈
 * - 레시피의 재료 목록과 조리 분류를 기준으로
 *   '저포화지방', '저당', '식이섬유' 태그와 간단한 판정 이유를 계산한다.
 */

import { cleanIngredientName } from './quantity';
import { getIngredientGroup } from './ingredientMatch';
import { findCatalogRecipe, canonicalIngredientKey } from './realRecipes';

export type HealthCareTag = 'low-sat-fat' | 'low-sugar' | 'high-fiber';

export interface HealthCareTagMeta {
  key: HealthCareTag;
  label: string;
}

export const HEALTH_CARE_TAGS: readonly HealthCareTagMeta[] = [
  { key: 'low-sat-fat', label: '저포화지방' },
  { key: 'low-sugar', label: '저당' },
  { key: 'high-fiber', label: '식이섬유' },
] as const;

export const HEALTH_CARE_LABEL: Record<HealthCareTag, string> = {
  'low-sat-fat': '저포화지방',
  'low-sugar': '저당',
  'high-fiber': '식이섬유',
};

export interface HealthCareEvaluation {
  tags: HealthCareTag[];
  reasons: Partial<Record<HealthCareTag, string>>;
}

export interface HealthCareRecipeInput {
  title: string;
  ingredients: string[];
  category?: string;
}

const HIGH_SAT_FAT_KEYWORDS = [
  '삼겹살',
  '목살',
  '베이컨',
  '소시지',
  '소세지',
  '햄',
  '스팸',
  '버터',
  '마가린',
  '치즈',
  '생크림',
  '휘핑크림',
  '라면',
  '돈까스',
  '돈가스',
  '튀김',
  '크림소스',
] as const;

const EXCLUDED_LOW_FAT_COOKING =
  /(튀김|돈까스|돈가스|탕수육|치킨까스|너겟|치킨텐더|가라아게|전·부침|부침개|부침|김치전|파전|호박전|감자전|동그랑땡|해물전|전$|크림|까르보나라|카르보나라|빠네|알프레도)/;

const HIGH_SUGAR_KEYWORDS = [
  '설탕',
  '물엿',
  '올리고당',
  '케첩',
  '캐첩',
  '스위트칠리',
  '연유',
  '잼',
  '초콜릿',
] as const;

const FIBER_INGREDIENT_PATTERN =
  /(토마토|방울토마토|대추방울|양파|대파|쪽파|실파|당근|애호박|호박|쥬키니|감자|고구마|양배추|알배추|배추|상추|양상추|로메인|깻잎|시금치|오이|가지|브로콜리|파프리카|피망|청양고추|홍고추|풋고추|오이고추|아삭이고추|꽈리고추|고추$|열무|부추|미나리|쑥갓|청경채|봄동|샐러드|루꼴라|아보카도|버섯|새송이|표고|느타리|팽이|양송이|미역|다시마|김자반|김가루|조미김|구운김|소금김|파래|매생이|톳|^김$|완두콩|강낭콩|검은콩|병아리콩|렌틸콩|대두|비지|콩$|두부|순두부|연두부|유부|현미|잡곡|귀리|오트밀|보리|퀴노아|치아씨드|통밀|메밀|김치|묵은지|깍두기|나물|콩나물|숙주|고사리|도라지|취나물|^파$|^무$)/;

function compactText(raw: string): string {
  return String(raw || '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function isExcludedCookingCategory(title: string, category?: string): boolean {
  const cat = compactText(category || '');
  const titleCompact = compactText(title);
  if (cat && EXCLUDED_LOW_FAT_COOKING.test(cat)) return true;
  if (titleCompact && EXCLUDED_LOW_FAT_COOKING.test(titleCompact)) return true;
  return false;
}

function countHighSatFat(title: string, ingredients: string[]): number {
  const matched = new Set<string>();
  const check = (text: string) => {
    const compact = compactText(text);
    if (!compact) return;
    for (const kw of HIGH_SAT_FAT_KEYWORDS) {
      if (compact.includes(kw)) {
        // 소시지/소세지, 돈까스/돈가스, 생크림/휘핑크림은 같은 항목으로 묶어 중복 카운트 방지
        const normKw =
          kw === '소세지'
            ? '소시지'
            : kw === '돈가스'
            ? '돈까스'
            : kw === '휘핑크림'
            ? '생크림'
            : kw;
        matched.add(normKw);
      }
    }
  };
  ingredients.forEach(check);
  check(title);
  return matched.size;
}

function hasHighSugar(title: string, ingredients: string[]): boolean {
  const check = (text: string) => {
    const compact = compactText(text);
    if (!compact) return false;
    return HIGH_SUGAR_KEYWORDS.some((kw) => compact.includes(kw));
  };
  return ingredients.some(check) || check(title);
}

function countFiberIngredients(ingredients: string[]): number {
  const matchedKeys = new Set<string>();
  for (const raw of ingredients) {
    const cleaned = cleanIngredientName(raw);
    const compact = compactText(cleaned);
    if (!compact) continue;
    // 소스·양념·음료·유제품이나 다진마늘·마늘가루는 식이섬유 재료로 세지 않는다
    const group = getIngredientGroup(compact);
    if (group === 'sauce' || group === 'beverage' || group === 'dairy') continue;
    if (compact.includes('다진마늘') || compact.includes('마늘가루')) continue;

    if (FIBER_INGREDIENT_PATTERN.test(compact)) {
      const key = canonicalIngredientKey(cleaned) || compact;
      matchedKeys.add(key);
    }
  }
  return matchedKeys.size;
}

/**
 * 레시피의 재료 이름과 조리 분류로 혈관 케어 태그·이유를 계산한다.
 */
export function evaluateHealthCare(input: HealthCareRecipeInput): HealthCareEvaluation {
  const title = String(input.title || '').trim();
  const ingredients = Array.isArray(input.ingredients) ? input.ingredients : [];
  const category = input.category || findCatalogRecipe(title)?.category;

  const tags: HealthCareTag[] = [];
  const reasons: Partial<Record<HealthCareTag, string>> = {};

  const satFatCount = countHighSatFat(title, ingredients);
  const excludedMethod = isExcludedCookingCategory(title, category);
  if (!excludedMethod && satFatCount <= 1) {
    tags.push('low-sat-fat');
    reasons['low-sat-fat'] =
      satFatCount === 0
        ? '포화지방이 높은 재료 없이 담백하게 조리해요'
        : '포화지방이 높은 재료가 1가지 이하로 부담이 적어요';
  }

  if (!hasHighSugar(title, ingredients)) {
    tags.push('low-sugar');
    reasons['low-sugar'] = '설탕·물엿·올리고당·케첩 같은 당류 재료가 없어요';
  }

  const fiberCount = countFiberIngredients(ingredients);
  if (fiberCount >= 2) {
    tags.push('high-fiber');
    reasons['high-fiber'] = `채소·버섯·해조·콩·두부·잡곡·김치·나물 ${fiberCount}가지가 들어가요`;
  }

  return { tags, reasons };
}

export function matchesHealthCareFilters(
  tags: readonly HealthCareTag[],
  selected: readonly HealthCareTag[]
): boolean {
  if (selected.length === 0) return true;
  return selected.every((req) => tags.includes(req));
}
