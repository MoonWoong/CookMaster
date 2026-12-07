import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Pencil, Snowflake } from 'lucide-react';
import { ParsedIngredient } from '../types/fridge';
import { Sheet } from './Sheet';
import { calculateDDay } from '../utils/recipeLogic';
import { addDaysToDate, formatDateLocal } from '../utils/shelfLife';

interface ExpiryEditSheetProps {
  item: ParsedIngredient | null;
  onClose: () => void;
  onSave: (item: ParsedIngredient, expiryDate: string) => Promise<void>;
}

const QUICK_CHIPS = [
  { label: '+3일', days: 3 },
  { label: '+1주', days: 7 },
  { label: '+2주', days: 14 },
  { label: '+1달', days: 30 },
  { label: '+3달', days: 90 },
  { label: '+6달', days: 180 },
];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 재료 카드에서 보관기한(소비기한)과 냉동/냉장 여부를 바로 고치는 시트 */
export const ExpiryEditSheet: React.FC<ExpiryEditSheetProps> = ({ item, onClose, onSave }) => {
  const open = !!item;
  const [expiry, setExpiry] = useState(addDaysToDate(7));
  const [frozen, setFrozen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !item) return;
    const current = (item.expiryDate || '').trim();
    if (current.includes('냉동') || current.includes('기한없음') || current.includes('기한 없음')) {
      setFrozen(true);
      setExpiry(addDaysToDate(7));
    } else if (DATE_PATTERN.test(current)) {
      setFrozen(false);
      setExpiry(current);
    } else {
      const registered = (item.registeredDate || '').trim();
      setFrozen(false);
      setExpiry(DATE_PATTERN.test(registered) ? registered : addDaysToDate(7));
    }
    setError(null);
    setSaving(false);
  }, [open, item?.id]);

  const nextValue = frozen ? '냉동' : expiry;
  const preview = useMemo(() => calculateDDay(nextValue), [nextValue]);
  const currentLabel = useMemo(
    () => calculateDDay(item?.expiryDate || '').label,
    [item?.expiryDate]
  );

  const handleSave = async () => {
    if (!item) return;
    if (!frozen && !DATE_PATTERN.test(expiry)) {
      setError('날짜를 골라주세요.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(item, nextValue);
      onClose();
    } catch (e: any) {
      setError(e?.message || '저장하지 못했어요. 잠시 후 다시 시도해주세요.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={item ? `${item.name} 보관기한 수정` : '보관기한 수정'}
      subtitle="날짜를 직접 고르거나 아래 칩으로 늘리고, 냉동이면 기한 없음으로 바꿀 수 있어요."
      maxWidth="max-w-md"
    >
      <div className="space-y-3.5">
        <div className="flex items-center justify-between rounded-xl bg-[#FAF6EF] px-3 py-2.5">
          <span className="text-[11.5px] font-bold text-[#8B8176]">지금</span>
          <span className="text-[12px] font-extrabold text-[#2B2622]">{currentLabel}</span>
        </div>

        {/* 날짜 직접 선택 */}
        <div>
          <label className="cm-label">소비기한 (날짜)</label>
          {frozen ? (
            <div className="flex h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#D3E6DD] bg-[#E8F2ED] text-[12.5px] font-bold text-[#1F6F5C]">
              <Snowflake className="h-4 w-4" />
              냉동 · 기한 없음으로 저장돼요
            </div>
          ) : (
            <input
              type="date"
              value={expiry}
              onChange={(e) => {
                setExpiry(e.target.value);
                setError(null);
              }}
              className="cm-input text-[13.5px]"
            />
          )}
        </div>

        {/* 빠른 칩 */}
        <div>
          <label className="cm-label">빠르게 늘리기 (오늘 기준)</label>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CHIPS.map((chip) => {
              const target = addDaysToDate(chip.days);
              return (
                <button
                  key={chip.label}
                  type="button"
                  className="cm-chip"
                  data-active={!frozen && expiry === target}
                  onClick={() => {
                    setFrozen(false);
                    setExpiry(target);
                    setError(null);
                  }}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 냉동 토글 */}
        <button
          type="button"
          onClick={() => {
            setFrozen((prev) => !prev);
            setError(null);
          }}
          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-all ${
            frozen
              ? 'border-[#B7D9CC] bg-[#E8F2ED]'
              : 'border-[#ECE2D4] bg-white hover:bg-[#FCF8F2]'
          }`}
          aria-pressed={frozen}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Snowflake
              className={`h-4 w-4 shrink-0 ${frozen ? 'text-[#1F6F5C]' : 'text-[#B4AA9D]'}`}
            />
            <span className="min-w-0">
              <span
                className={`block text-[12.5px] font-extrabold ${
                  frozen ? 'text-[#1F6F5C]' : 'text-[#2B2622]'
                }`}
              >
                ❄ 냉동 · 기한 없음
              </span>
              <span className="mt-0.5 block text-[10.5px] text-[#8B8176]">
                {frozen ? '끄면 다시 날짜로 관리해요' : '켜면 날짜 대신 냉동으로 저장해요'}
              </span>
            </span>
          </span>
          <span
            className={`relative ml-2 flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              frozen ? 'bg-[#1F6F5C]' : 'bg-[#E4DACA]'
            }`}
          >
            <span
              className={`absolute left-[3px] rounded-full bg-white shadow-sm transition-all ${
                frozen ? 'translate-x-[20px]' : 'translate-x-0'
              }`}
              style={{ height: 18, width: 18 }}
            />
          </span>
        </button>

        {/* 저장 결과 미리보기 */}
        <div className="flex items-center justify-between rounded-xl border border-[#ECE2D4] bg-white px-3 py-2.5">
          <span className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#8B8176]">
            <Pencil className="h-3.5 w-3.5" />
            저장하면
          </span>
          <span className="text-right">
            <span className="block text-[12.5px] font-extrabold text-[#2B2622]">
              {preview.label}
            </span>
            <span className="block text-[10.5px] text-[#B4AA9D]">
              {frozen ? '냉동/기한없음' : `유통기한 ${expiry || formatDateLocal()}`}
            </span>
          </span>
        </div>

        {error && (
          <p className="rounded-xl border border-[#F7D3C8] bg-[#FDEDE7] px-3 py-2 text-[11.5px] font-semibold text-[#B8462A]">
            {error}
          </p>
        )}

        {item?.dateManageType === 'registered' && (
          <p className="rounded-xl bg-[#F6F0E7] px-3 py-2 text-[10.5px] leading-relaxed text-[#8B8176]">
            지금은 등록일 기준으로 보고 있어요. 저장하면 유통기한 기준으로 바뀌어요.
          </p>
        )}

        <div className="flex gap-2 pt-0.5">
          <button type="button" onClick={onClose} className="cm-btn cm-ghost h-11 flex-1 text-[13px]">
            취소
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || (!frozen && !DATE_PATTERN.test(expiry))}
            className="cm-btn cm-primary h-11 flex-[1.4] text-[13px]"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {frozen ? '냉동으로 저장' : '이 날짜로 저장'}
          </button>
        </div>
      </div>
    </Sheet>
  );
};
