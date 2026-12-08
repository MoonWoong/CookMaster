import React, { useMemo } from 'react';
import { Minus, Plus, ShoppingBasket, Trash2, Check, Pencil } from 'lucide-react';
import { ParsedIngredient } from '../types/fridge';
import { calculateIngredientFreshness } from '../utils/recipeLogic';
import { getRecognizableIcon, getIngredientCategoryKey, CATEGORY_SHORT, isNoExpiryStorage } from '../utils/ingredientIcons';
import { changeQuantity } from '../utils/quantity';

interface IngredientCardProps {
  item: ParsedIngredient;
  cartHas: boolean;
  onAdjust: (item: ParsedIngredient, delta: number) => void;
  onConsume: (item: ParsedIngredient) => void;
  onDelete: (item: ParsedIngredient) => void;
  onAddToCart: (name: string) => void;
  onEditExpiry: (item: ParsedIngredient) => void;
}

export const IngredientCard: React.FC<IngredientCardProps> = ({
  item,
  cartHas,
  onAdjust,
  onConsume,
  onDelete,
  onAddToCart,
  onEditExpiry,
}) => {
  const freshness = useMemo(() => calculateIngredientFreshness(item), [item.expiryDate, item.dateManageType, item.registeredDate, item.itemType]);
  const icon = getRecognizableIcon(item.name);
  const categoryShort = CATEGORY_SHORT[
    getIngredientCategoryKey(item.name, {
      frozen: isNoExpiryStorage(item.expiryDate),
      sideDish: item.itemType === 'side_dish',
    })
  ];
  const expired = freshness.status === 'expired';
  const warning = freshness.status === 'warning';

  const statusStyle = expired
    ? 'bg-[#FDEDE7] text-[#C24A28] border-[#F7D3C8]'
    : warning
    ? 'bg-[#FDF3DC] text-[#B67A0C] border-[#F4E3BC]'
    : 'bg-[#E8F2ED] text-[#1F6F5C] border-[#D3E6DD]';

  return (
    <div
      className={`cm-card relative flex flex-col p-3 ${
        expired ? 'border-[#F7D3C8] bg-[#FFFBF9]' : ''
      }`}
    >
      <div className="flex items-start justify-between">
        <div
          className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FAF6EF] text-[20px] leading-none"
          aria-hidden
        >
          {icon.recognized && icon.icon ? (
            <span>{icon.icon}</span>
          ) : (
            <span className="text-[14px] font-black text-[#B4AA9D]">{item.name.slice(0, 1)}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onDelete(item)}
          className="rounded-lg p-1.5 text-[#C3B8AA] hover:bg-[#FDEDE7] hover:text-[#C24A28]"
          aria-label={`${item.name} 삭제`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2.5 min-w-0">
        <p className="truncate text-[14px] font-extrabold leading-tight text-[#2B2622]">{item.name}</p>
        <p className="mt-0.5 truncate text-[11.5px] font-medium text-[#8B8176]">
          {item.itemType === 'side_dish' ? `반찬 · ${categoryShort}` : categoryShort}
        </p>
      </div>

      <button
        type="button"
        onClick={() => onEditExpiry(item)}
        className={`mt-2 inline-flex w-fit items-center gap-1 rounded-full border px-2 py-1 text-[10.5px] font-bold transition-all hover:brightness-[0.97] active:scale-[0.97] ${statusStyle}`}
        aria-label={`${item.name} 보관기한 수정`}
        title="눌러서 보관기한 수정"
      >
        <span>{freshness.label}</span>
        <Pencil className="h-2.5 w-2.5 opacity-60" />
      </button>

      <div className="mt-auto flex items-center gap-1.5 pt-3">
        <div className="flex flex-1 items-center justify-between rounded-xl border border-[#ECE2D4] bg-white">
          <button
            type="button"
            onClick={() => {
              const { depleted } = changeQuantity(item.quantity, -1);
              if (depleted) onConsume(item);
              else onAdjust(item, -1);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-l-xl text-[#8B8176] hover:bg-[#FAF6EF]"
            aria-label={`${item.name} 수량 줄이기`}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-0 flex-1 truncate px-0.5 text-center text-[10.5px] font-black text-[#2B2622]">
            {item.quantity || '1개'}
          </span>
          <button
            type="button"
            onClick={() => onAdjust(item, 1)}
            className="flex h-8 w-8 items-center justify-center rounded-r-xl text-[#8B8176] hover:bg-[#FAF6EF]"
            aria-label={`${item.name} 수량 늘리기`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onAddToCart(item.name)}
          className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
            cartHas
              ? 'border-[#D3E6DD] bg-[#E8F2ED] text-[#1F6F5C]'
              : 'border-[#ECE2D4] bg-white text-[#8B8176] hover:bg-[#FAF6EF]'
          }`}
          aria-label={`${item.name} 장바구니에 담기`}
          title={cartHas ? '장바구니에 있음' : '장바구니에 담기'}
        >
          <ShoppingBasket className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onConsume(item)}
          className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#ECE2D4] bg-white text-[#8B8176] hover:bg-[#E8F2ED] hover:text-[#1F6F5C]"
          aria-label={`${item.name} 다 씀`}
          title="다 씀 (냉장고에서 빼기)"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
