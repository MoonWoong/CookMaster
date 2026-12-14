/**
 * 한국어 받침 판별 및 조사 보정 공용 유틸
 * - dishRecipes · mealKitPairing · server · api 에서 공통으로 사용한다.
 */

export function hasFinalConsonant(word: string): boolean {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0);
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

export function josa(word: string, kind: '은는' | '을를' | '이가' | '으로로'): string {
  const w = word.trim();
  const final = hasFinalConsonant(w);
  if (kind === '은는') return `${w}${final ? '은' : '는'}`;
  if (kind === '을를') return `${w}${final ? '을' : '를'}`;
  if (kind === '이가') return `${w}${final ? '이' : '가'}`;
  return `${w}${final ? '으로' : '로'}`;
}

/** '밥은(는)' → '밥은', '김치을(를)' → '김치를' 처럼 받침에 맞는 조사를 골라 준다. */
export function polishKorean(text: string): string {
  return text
    .replace(/([가-힣]+)[은는]\([는은]\)/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '은' : '는'}`)
    .replace(/([가-힣]+)[을를]\([를을]\)/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '을' : '를'}`)
    .replace(/([가-힣]+)[과와]\([와과]\)/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '과' : '와'}`)
    .replace(/([가-힣]+)\(으\)로/g, (_m, w: string) => `${w}${hasFinalConsonant(w) ? '으로' : '로'}`);
}
