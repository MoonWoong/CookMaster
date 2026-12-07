/** 수량 문자열("300g", "1판", "반단")을 숫자+단위로 나눈다. */
export function splitQuantity(quantity?: string): { num: number; unit: string; hasNumber: boolean } {
  const raw = (quantity || '').trim();
  if (!raw) return { num: 1, unit: '', hasNumber: false };
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (match) {
    return { num: parseFloat(match[1]), unit: match[2].trim(), hasNumber: true };
  }
  return { num: 1, unit: raw, hasNumber: false };
}

export function formatQuantity(num: number, unit: string): string {
  const value = Number.isInteger(num) ? String(num) : num.toFixed(1);
  return `${value}${unit ? unit : ''}`;
}

/**
 * -/+ 버튼으로 수량을 조정한다.
 * 숫자가 없던 수량("반단" 등)은 1로 보고 조정하며, 0 이하가 되면 소진으로 처리한다.
 */
export function changeQuantity(
  current: string | undefined,
  delta: number
): { quantity: string; depleted: boolean } {
  const { num, unit } = splitQuantity(current);
  const next = num + delta;
  if (next <= 0) {
    return { quantity: formatQuantity(0, unit), depleted: true };
  }
  return { quantity: formatQuantity(next, unit), depleted: false };
}

/** 레시피 재료 문자열에서 수량/설명을 떼고 이름만 남긴다. */
export function cleanIngredientName(raw: string): string {
  return (raw || '')
    .replace(/\(.*?\)/g, '')
    .replace(/\[.*?\]/g, '')
    .replace(/\d+(\.\d+)?\s*(개|알|구|모|단|봉|봉지|캔|통|팩|마리|포기|쪽|줄|스푼|큰술|작은술|g|kg|ml|L|리터|인분|공기)/gi, '')
    .replace(/(약간|적당량|조금|한\s*꼬집|반\s*(개|단|모|포기))/g, '')
    .replace(/[·,]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
