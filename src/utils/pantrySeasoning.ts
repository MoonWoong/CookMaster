/**
 * 기본 양념·조미료 판정 헬퍼
 * - 조리 후 '쓴 재료 정리' 시트에서 주재료·소모성 식재료만 기본 체크하고,
 *   간장·참기름·소금·설탕 같은 기본 양념은 기본 해제하기 위해 사용한다.
 * - 이름이 목록 단어와 같거나 목록 단어로 끝나면 양념으로 본다.
 *   ('간장게장'처럼 단어 뒤에 다른 재료명이 붙은 경우는 주재료로 유지)
 */
export const PANTRY_SEASONING_WORDS = [
  '소금',
  '설탕',
  '간장',
  '진간장',
  '국간장',
  '양조간장',
  '참기름',
  '들기름',
  '식용유',
  '올리브유',
  '후추',
  '고춧가루',
  '고추장',
  '된장',
  '쌈장',
  '맛술',
  '미림',
  '식초',
  '굴소스',
  '물엿',
  '올리고당',
  '통깨',
  '깨소금',
  '마요네즈',
  '케첩',
  '다진마늘',
  '마늘가루',
] as const;

export function isPantrySeasoning(name?: string): boolean {
  const compact = String(name || '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\s+/g, '')
    .trim();
  if (!compact) return false;
  return PANTRY_SEASONING_WORDS.some(
    (word) => compact === word || compact.endsWith(word)
  );
}
