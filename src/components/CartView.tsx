import React, { useState } from 'react';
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
}

export const CartView: React.FC<CartViewProps> = ({
  items,
  onToggle,
  onDelete,
  onAdd,
  onMoveToFridge,
}) => {
  const [draft, setDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ShoppingListItem | null>(null);

  const pending = items.filter((i) => !i.checked);
  const done = items.filter((i) => i.checked);

  const submit = () => {
    const value = draft.trim();
    if (!value) return;
    onAdd(value, '직접 추가');
    setDraft('');
  };

  const renderItem = (item: ShoppingListItem) => (
    <div
      key={item.id}
      className={`cm-card flex items-center gap-2.5 px-3.5 py-3 ${item.checked ? 'opacity-60' : ''}`}
    >
      <button
        type="button"
        onClick={() => onToggle(item)}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
          item.checked
            ? 'border-[#1F6F5C] bg-[#1F6F5C] text-white'
            : 'border-[#E0D5C6] bg-white text-transparent'
        }`}
        aria-label={item.checked ? '구매 완료 취소' : '구매 완료'}
      >
        <Check className="h-3.5 w-3.5" />
      </button>

      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-[13px] font-bold text-[#2B2622] ${
            item.checked ? 'line-through' : ''
          }`}
        >
          {item.item}
        </p>
        <div className="mt-1 flex min-w-0 items-center gap-1.5">
          {item.reason && (
            <p className="min-w-0 flex-1 truncate text-[10.5px] text-[#8B8176]">{item.reason}</p>
          )}
          <a
            href={coupangSearchUrl(item.item)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#F3D8CB] bg-[#FDEDE7] px-2 py-1 text-[10px] font-bold leading-none text-[#C24A28] transition-colors hover:bg-[#F9DFD4]"
            aria-label={`${item.item} 쿠팡에서 검색`}
            title="쿠팡에서 검색 (새 창)"
          >
            <Search className="h-3 w-3" />
            쿠팡 검색
          </a>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onMoveToFridge(item)}
        className="cm-btn cm-soft-brand h-8 shrink-0 px-2 text-[10.5px]"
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
  );

  return (
    <div className="space-y-4">
      <section className="flex items-center justify-between px-0.5">
        <div>
          <h1 className="text-[17px] font-black text-[#2B2622]">장바구니</h1>
          <p className="mt-0.5 text-[11.5px] text-[#8B8176]">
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

      {items.length === 0 ? (
        <div className="cm-card px-5 py-10 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF6EF] text-[26px]">
            🛒
          </div>
          <p className="mt-3 text-[14px] font-extrabold text-[#2B2622]">장바구니가 비어 있어요</p>
          <p className="mt-1 text-[12px] leading-relaxed text-[#8B8176]">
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
              <p className="px-0.5 pt-1 text-[11px] font-bold text-[#B4AA9D]">산 것</p>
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
