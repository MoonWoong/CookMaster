import React from 'react';
import { CheckCircle2, ShoppingBasket } from 'lucide-react';

interface MissingIngredientsNoticeProps {
  /** 장바구니에 담길 부족 재료 */
  items: string[];
  /** 부족한 재료가 없을 때 보여줄 문구 */
  emptyText?: string;
  /** 칩 위에 붙는 레이블 (기본: 장바구니에 담을 부족 재료) */
  label?: string;
  className?: string;
}

/**
 * `부족 N개 담기` 버튼을 누르기 전에, 장바구니에 담길 재료가 무엇인지 카드 안에서 바로 보여 준다.
 * 버튼이 있는 모든 레시피 카드가 같은 모양으로 쓴다.
 */
export const MissingIngredientsNotice: React.FC<MissingIngredientsNoticeProps> = ({
  items,
  emptyText = '냉장고 재료로 충분해요',
  label = '장바구니에 담을 부족 재료',
  className,
}) => {
  if (items.length === 0) {
    return (
      <div
        className={`${className ? className : 'mt-2.5'} flex items-center justify-center gap-1.5 rounded-xl bg-[#E8F2ED] px-3 py-2 text-[11.5px] font-extrabold text-[#1F6F5C]`}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        {emptyText}
      </div>
    );
  }

  return (
    <div
      className={`${className ? className : 'mt-2.5'} rounded-xl bg-[#FDF6EC] px-3 py-2.5 ring-1 ring-[#F1E3CB]`}
    >
      <p className="flex items-center gap-1 text-[10.5px] font-extrabold tracking-wide text-[#B67A0C]">
        <ShoppingBasket className="h-3 w-3 shrink-0" />
        {label} {items.length}개
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {items.map((name) => (
          <span
            key={name}
            className="rounded-full bg-white px-2 py-1 text-[10.5px] font-bold text-[#A9680A] ring-1 ring-[#F1E3CB]"
          >
            {name}
          </span>
        ))}
      </div>
    </div>
  );
};
