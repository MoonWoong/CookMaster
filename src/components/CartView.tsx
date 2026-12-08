import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Refrigerator, Search, ShoppingBasket, Trash2 } from 'lucide-react';
import { ShoppingListItem } from '../types/fridge';
import { ConfirmDialog } from './Sheet';

const coupangSearchUrl = (keyword: string) =>
  `https://www.coupang.com/np/search?component=&q=${encodeURIComponent(keyword.trim())}`;

interface CartViewProps {
  items: ShoppingListItem[];
  onToggle: (item: ShoppingListItem) => void;
  onDelete: (item: ShoppingListItem) => void;
  onAdd: (name: string, reason?: string) => void;
  onMoveToFridge: (item: ShoppingListItem) => void;
  /** 체크한 항목을 한 번에 냉장고로 옮긴다 */
  onMoveManyToFridge: (items: ShoppingListItem[]) => void;
}

export const CartView: React.FC<CartViewProps> = ({
  items,
  onToggle,
  onDelete,
  onAdd,
  onMoveToFridge,
  onMoveManyToFridge,
}) => {
  const [draft, setDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ShoppingListItem | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});

  const pending = items.filter((i) => !i.checked);
  const done = items.filter((i) => i.checked);

  // 새로 담긴 항목은 기본으로 선택해 두어 '장 보고 한 번에 넣기'가 바로 되게 한다
  useEffect(() => {
    setSelected((prev) => {
      const next: Record<string, boolean> = {};
      for (const item of items) {
        next[item.id] = prev[item.id] ?? !item.checked;
      }
      return next;
    });
  }, [items]);

  const selectedItems = useMemo(
    () => items.filter((item) => selected[item.id]),
    [items, selected]
  );
  const allSelected = items.length > 0 && selectedItems.length === items.length;

  const submit = () => {
    const value = draft.trim();
    if (!value) return;
    onAdd(value, '직접 추가');
    setDraft('');
  };

  const renderItem = (item: ShoppingListItem) => (
    <div
      key={item.id}
      className={`cm-card flex items-center gap-2 px-3 py-3 ${item.checked ? 'opacity-60' : ''}`}
    >
      <button
        type="button"
        onClick={() => setSelected((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 ${
          selected[item.id]
            ? 'border-[#E2603C] bg-[#E2603C] text-white'
            : 'border-[#E0D5C6] bg-white text-transparent'
        }`}
        aria-label={selected[item.id] ? '선택 해제' : '선택'}
      >
        <Check className="h-3 w-3" />
      </button>

      <button
        type="button"
        onClick={() => onToggle(item)}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
          item.checked
            ? 'border-[#1F6F5C] bg-[#1F6F5C] text-white'
            : 'border-[#E0D5C6] bg-white text-transparent'
        }`}
        aria-label={item.checked ? '구매 완료 취소' : '구매 완료'}
        title={item.checked ? '구매 완료 취소' : '구매 완료'}
      >
        <Check className="h-3.5 w-3.5" />
      </button>

      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-[13.5px] font-bold text-[#2B2622] ${
            item.checked ? 'line-through' : ''
          }`}
        >
          {item.item}
        </p>
        {item.reason && <p className="mt-1 truncate text-[12px] text-[#8B8176]">{item.reason}</p>}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <a
          href={coupangSearchUrl(item.item)}
          target="_blank"
          rel="noopener noreferrer"
          className="cm-btn h-8 shrink-0 whitespace-nowrap border-[#F3D8CB] bg-[#FDEDE7] px-2 text-[12px] text-[#C24A28] hover:bg-[#F9DFD4]"
          aria-label={`${item.item} 쿠팡에서 검색`}
          title="쿠팡에서 검색 (새 창)"
        >
          <Search className="h-3.5 w-3.5" />
          쿠팡 검색
        </a>
        <button
          type="button"
          onClick={() => onMoveToFridge(item)}
          className="cm-btn cm-soft-brand h-8 shrink-0 whitespace-nowrap px-2 text-[12px]"
          title="산 재료를 냉장고에 넣기"
        >
          <Refrigerator className="h-3.5 w-3.5" />
          냉장고로
        </button>
        <button
          type="button"
          onClick={() => setDeleteTarget(item)}
          className="shrink-0 rounded-lg p-1.5 text-[#C3B8AA] hover:bg-[#FDEDE7] hover:text-[#C24A28]"
          aria-label="장바구니에서 지우기"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4 pb-[120px]">
      <section className="flex items-center justify-between px-0.5">
        <div>
          <h1 className="text-[17px] font-black text-[#2B2622]">장바구니</h1>
          <p className="mt-0.5 text-[12px] text-[#8B8176]">
            살 게 {pending.length}개 · 산 것 {done.length}개
          </p>
        </div>
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E8F2ED] text-[#1F6F5C]">
          <ShoppingBasket className="h-4.5 w-4.5" />
        </div>
      </section>

      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !(e.nativeEvent as any).isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="살 것 적기 (예: 두부 1모)"
          className="cm-input !py-2.5 text-[13px]"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!draft.trim()}
          className="cm-btn cm-primary h-[42px] w-[46px] shrink-0"
          aria-label="장바구니에 추가"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      {items.length > 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#ECE2D4] bg-white px-3 py-2">
          <button
            type="button"
            onClick={() => {
              const next: Record<string, boolean> = {};
              for (const item of items) next[item.id] = !allSelected;
              setSelected(next);
            }}
            className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#5A5249]"
          >
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-md border-2 ${
                allSelected
                  ? 'border-[#E2603C] bg-[#E2603C] text-white'
                  : 'border-[#E0D5C6] bg-white text-transparent'
              }`}
            >
              <Check className="h-3 w-3" />
            </span>
            전체 선택
          </button>
          <span className="ml-auto text-[12px] text-[#8B8176]">{selectedItems.length}개 선택</span>
          <button
            type="button"
            onClick={() => onMoveManyToFridge(selectedItems)}
            disabled={selectedItems.length === 0}
            className="cm-btn cm-primary h-8 whitespace-nowrap px-2.5 text-[12px] disabled:opacity-40"
          >
            <Refrigerator className="h-3.5 w-3.5" />
            냉장고로
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="cm-card px-5 py-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF6EF] text-[26px]">
            🛒
          </div>
          <p className="mt-3 text-[15px] font-extrabold text-[#2B2622]">장바구니가 비어 있어요</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#8B8176]">
            레시피에서 부족한 재료만 골라 담거나,
            <br />
            위에 직접 적어 넣을 수 있어요.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {pending.length > 0 && <div className="space-y-2">{pending.map(renderItem)}</div>}
          {done.length > 0 && (
            <div className="space-y-2">
              <p className="px-0.5 pt-1 text-[12px] font-bold text-[#B4AA9D]">산 것</p>
              {done.map(renderItem)}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title="장바구니에서 지울까요?"
        description={deleteTarget?.item}
        confirmLabel="지우기"
        danger
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDelete(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
