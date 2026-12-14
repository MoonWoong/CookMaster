import React, { useEffect, useState } from 'react';
import { Check, Minus } from 'lucide-react';
import { ParsedIngredient } from '../types/fridge';
import { Sheet } from './Sheet';
import { changeQuantity } from '../utils/quantity';
import { isPantrySeasoning } from '../utils/pantrySeasoning';

interface ConsumeConfirmSheetProps {
  open: boolean;
  recipeTitle: string;
  items: ParsedIngredient[];
  onClose: () => void;
  /** 체크된 재료만 넘긴다 */
  onConfirm: (selected: ParsedIngredient[]) => void;
}

/**
 * 조리 후 '쓴 재료 확인' 시트.
 * 주재료·소모성 식재료는 기본 체크(ON), 기본 양념·조미료는 기본 해제(OFF)로 보여 주고
 * 확인을 누르면 체크된 재료만 수량을 -1 차감한다.
 */
export const ConsumeConfirmSheet: React.FC<ConsumeConfirmSheetProps> = ({
  open,
  recipeTitle,
  items,
  onClose,
  onConfirm,
}) => {
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    const next: Record<string, boolean> = {};
    for (const item of items) next[item.id] = !isPantrySeasoning(item.name);
    setChecked(next);
  }, [open, items]);

  if (!open) return null;

  const selected = items.filter((item) => checked[item.id]);
  const toggle = (id: string) =>
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="쓴 재료 정리할까요?"
      subtitle={`${recipeTitle} · 체크한 재료의 수량을 1씩 줄여요`}
    >
      <p className="mb-2.5 rounded-xl bg-[#FAF6EF] px-3 py-2 text-[12px] font-semibold text-[#6B6157]">
        양념은 기본으로 빼 두었어요 · 쓰신 것만 눌러 주세요
      </p>

      <div className="space-y-2">
        {items.length === 0 ? (
          <p className="rounded-2xl bg-[#FAF6EF] px-4 py-5 text-center text-[12.5px] text-[#8B8176]">
            냉장고에 있는 재료 중 이 레시피에 쓴 것이 없어요.
          </p>
        ) : (
          items.map((item) => {
            const isOn = !!checked[item.id];
            const after = changeQuantity(item.quantity, -1);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggle(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition-all ${
                  isOn ? 'border-[#D3E6DD] bg-[#F7FBF9]' : 'border-[#ECE2D4] bg-white'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                    isOn
                      ? 'border-[#1F6F5C] bg-[#1F6F5C] text-white'
                      : 'border-[#E0D5C6] bg-white text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-bold text-[#2B2622]">
                    {item.name}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1 text-[12px] text-[#8B8176]">
                    {item.quantity || '1개'}
                    <Minus className="h-3 w-3" />1
                    <span className="text-[#B4AA9D]">
                      → {after.depleted ? '다 씀(목록에서 빼기)' : after.quantity}
                    </span>
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onClose} className="cm-btn cm-ghost h-11 flex-1 text-[13px]">
          건너뛰기
        </button>
        <button
          type="button"
          onClick={() => onConfirm(selected)}
          disabled={selected.length === 0}
          className="cm-btn cm-primary h-11 flex-1 text-[13px] disabled:opacity-50"
        >
          {selected.length > 0 ? `${selected.length}개 반영` : '반영할 재료 없음'}
        </button>
      </div>
    </Sheet>
  );
};
