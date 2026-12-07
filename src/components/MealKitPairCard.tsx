import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  RefreshCw,
  ShoppingBasket,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { FavoriteRecipe, MealKitPairing } from '../types/fridge';

interface MealKitPairCardProps {
  pair: MealKitPairing;
  isFavorite: boolean;
  onToggleFavorite: (recipe: Omit<FavoriteRecipe, 'id' | 'userId' | 'createdAt'>) => void;
  onAddToCart: (items: string[], reason: string) => void;
  onStartCooking: (recipe: { title: string; steps: string[]; ingredients: string[] }) => void;
  onShuffle: () => void;
}

/**
 * '🍽️ 밀키트 한상 짝꿍' 카드
 * 완제품·밀키트에 냉장고 재료로 만드는 5분 컷 곁들임을 짝지어 보여 준다.
 */
export const MealKitPairCard: React.FC<MealKitPairCardProps> = ({
  pair,
  isFavorite,
  onToggleFavorite,
  onAddToCart,
  onStartCooking,
  onShuffle,
}) => {
  const [mode, setMode] = useState<'all' | 'one'>('all');
  const [active, setActive] = useState(0);
  const [done, setDone] = useState<number[]>([]);

  useEffect(() => {
    setMode('all');
    setActive(0);
    setDone([]);
  }, [pair.title]);

  const steps = pair.steps || [];
  const total = steps.length;
  const firstUndone = steps.findIndex((_, i) => !done.includes(i));
  const safeActive = Math.min(active, Math.max(0, total - 1));
  const toggleDone = (index: number) =>
    setDone((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));

  const used = pair.usedFromFridge || [];
  const missing = pair.missingIngredientsToBuy || [];
  const expiring = pair.usedExpiringIngredients || [];

  return (
    <article className="cm-card overflow-hidden border-[#EAD9B5]">
      <div className="flex items-center justify-between gap-2 bg-[#FDF3DC] px-4 py-2">
        <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold tracking-wide text-[#B67A0C]">
          <UtensilsCrossed className="h-3 w-3" />
          밀키트 한상 짝꿍
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onShuffle}
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10.5px] font-extrabold text-[#B67A0C] hover:bg-white/70"
            aria-label="다른 짝꿍 조합 보기"
          >
            <RefreshCw className="h-3 w-3" />
            다른 짝꿍
          </button>
          <button
            type="button"
            onClick={() =>
              onToggleFavorite({
                title: pair.title,
                recipeType: 'mealKit',
                ingredients: pair.ingredients,
                steps: pair.steps,
                estimatedTimeMinutes: pair.estimatedTimeMinutes,
                difficulty: pair.difficulty,
                chefTip: pair.chefTip,
              })
            }
            className="rounded-lg p-1 text-[#C9BEB0] hover:bg-white/70"
            aria-label="즐겨찾기"
          >
            <Star className={`h-4 w-4 ${isFavorite ? 'fill-[#E9A93B] text-[#E9A93B]' : ''}`} />
          </button>
        </div>
      </div>

      <div className="px-4 pb-4 pt-3">
        <div className="flex flex-wrap items-center gap-1">
          <span className="rounded-full bg-[#F1EAE0] px-2 py-0.5 text-[10px] font-extrabold text-[#8B6B33]">
            {pair.kitLabel}
          </span>
          <span className="rounded-full bg-[#FDF3DC] px-2 py-0.5 text-[10px] font-extrabold text-[#B67A0C]">
            + {pair.sideName} {pair.sideTimeMinutes || 5}분 컷
          </span>
        </div>

        <h2 className="mt-1.5 text-[16px] font-black leading-snug text-[#2B2622]">{pair.title}</h2>
        {pair.intro && (
          <p className="mt-0.5 text-[11px] leading-relaxed text-[#8B8176]">{pair.intro}</p>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-[#8B8176]">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {pair.estimatedTimeMinutes || 12}분
            <span className="font-bold text-[#B4AA9D]">
              (데우기 {pair.kitTimeMinutes || 8} + 사이드 {pair.sideTimeMinutes || 5})
            </span>
          </span>
          <span>냉장고 재료 {Math.max(0, used.length - 1)}가지</span>
          {typeof pair.matchRate === 'number' && (
            <span className="text-[#B67A0C]">재료 일치 {pair.matchRate}%</span>
          )}
          {expiring.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[#B8462A]">
              <Flame className="h-3 w-3" />
              {expiring.join('·')} 소진
            </span>
          )}
        </div>

        {used.length > 0 && (
          <div className="mt-3">
            <p className="cm-label">한상에 쓰는 재료</p>
            <div className="flex flex-wrap gap-1">
              {used.map((name) => (
                <span
                  key={name}
                  className={`rounded-full px-2 py-1 text-[10.5px] font-bold ${
                    name === pair.kitName
                      ? 'bg-[#FDF3DC] text-[#B67A0C]'
                      : 'bg-[#E8F2ED] text-[#1F6F5C]'
                  }`}
                >
                  ✓ {name}
                </span>
              ))}
            </div>
          </div>
        )}

        {missing.length > 0 ? (
          <div className="mt-2.5">
            <p className="cm-label">부족한 재료 {missing.length}</p>
            <div className="flex flex-wrap gap-1">
              {missing.map((name) => (
                <span
                  key={name}
                  className="rounded-full bg-[#FDEDE7] px-2 py-1 text-[10.5px] font-bold text-[#B8462A]"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-[#E8F2ED] px-3 py-2 text-[11.5px] font-extrabold text-[#1F6F5C]">
            <CheckCircle2 className="h-4 w-4" />
            냉장고 재료만으로 한상 완성
          </div>
        )}

        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="cm-label !mb-0">
              조리 순서
              <span className="ml-1.5 text-[11px] font-bold text-[#B4AA9D]">
                {done.length > 0 ? `${done.length}/${total} 완료` : `${total}단계`}
              </span>
            </p>
            <div
              className="inline-flex shrink-0 rounded-full bg-[#F3ECE2] p-0.5"
              role="tablist"
              aria-label="조리 순서 보기 방식"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'all'}
                onClick={() => setMode('all')}
                className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                  mode === 'all' ? 'bg-white text-[#B67A0C] shadow-sm' : 'text-[#8B8176]'
                }`}
              >
                전체 보기
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'one'}
                onClick={() => {
                  setMode('one');
                  setActive(firstUndone >= 0 ? firstUndone : 0);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                  mode === 'one' ? 'bg-white text-[#B67A0C] shadow-sm' : 'text-[#8B8176]'
                }`}
              >
                한 단계씩
              </button>
            </div>
          </div>

          {mode === 'all' ? (
            <ol className="mt-2 space-y-1">
              {steps.map((step, idx) => {
                const isDone = done.includes(idx);
                const isCurrent = !isDone && idx === firstUndone;
                return (
                  <li
                    key={idx}
                    className={`flex items-start gap-2 rounded-xl px-2 py-1.5 ${
                      isCurrent ? 'bg-[#FDF7EC] ring-1 ring-[#EAD9B5]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleDone(idx)}
                      aria-pressed={isDone}
                      aria-label={`${idx + 1}단계 ${isDone ? '완료 취소' : '완료 표시'}`}
                      className={`mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-black transition ${
                        isDone ? 'bg-[#B67A0C] text-white' : 'bg-[#FDF3DC] text-[#B67A0C]'
                      }`}
                    >
                      {isDone ? <Check className="h-3 w-3" strokeWidth={3} /> : idx + 1}
                    </button>
                    <p
                      className={`flex-1 text-[12.5px] leading-relaxed ${
                        isDone ? 'text-[#A79C8F] line-through decoration-[#D9CCBC]' : 'text-[#4A443C]'
                      }`}
                    >
                      {step}
                    </p>
                    {isCurrent && (
                      <span className="mt-0.5 shrink-0 rounded-full bg-[#B67A0C]/10 px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#B67A0C]">
                        진행 중
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="mt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-[#FDF3DC] px-2.5 py-1 text-[10.5px] font-black text-[#B67A0C]">
                  STEP {safeActive + 1} / {total}
                </span>
                <div className="flex items-center gap-1">
                  {steps.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActive(idx)}
                      aria-label={`${idx + 1}단계로 이동`}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === safeActive
                          ? 'w-5 bg-[#B67A0C]'
                          : done.includes(idx)
                          ? 'w-1.5 bg-[#E3C98F]'
                          : 'w-1.5 bg-[#DCD2C4]'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-2 rounded-2xl border border-[#ECE2D4] bg-[#FFFDF9] px-4 py-4">
                <p className="text-[14px] font-bold leading-relaxed text-[#2B2622]">
                  {steps[safeActive]}
                </p>
              </div>

              <button
                type="button"
                onClick={() => toggleDone(safeActive)}
                aria-pressed={done.includes(safeActive)}
                className={`cm-btn mt-2 h-9 w-full text-[12px] ${
                  done.includes(safeActive) ? 'cm-soft-brand' : 'cm-ghost'
                }`}
              >
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
                {done.includes(safeActive) ? '이 단계 완료함' : '이 단계 완료 표시'}
              </button>

              <div className="mt-2 grid grid-cols-[auto_1fr] gap-2">
                <button
                  type="button"
                  onClick={() => setActive((prev) => Math.max(0, prev - 1))}
                  disabled={safeActive === 0}
                  className="cm-btn cm-ghost h-10 px-3 text-[12px]"
                >
                  <ChevronLeft className="h-4 w-4" />
                  이전
                </button>
                <button
                  type="button"
                  onClick={() => setActive((prev) => (prev < total - 1 ? prev + 1 : 0))}
                  className="cm-btn cm-primary h-10 text-[12.5px]"
                >
                  {safeActive < total - 1 ? '다음 단계' : '1단계로'}
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {total > 0 && done.length === total && (
            <div className="mt-2 flex items-center justify-center gap-1.5 rounded-xl bg-[#E8F2ED] px-3 py-2 text-[11.5px] font-extrabold text-[#1F6F5C]">
              <CheckCircle2 className="h-4 w-4" />
              한상 완성 — 맛있게 드세요!
            </div>
          )}
        </div>

        {pair.chefTip && (
          <p className="mt-3 rounded-xl bg-[#F8F4EC] px-3 py-2 text-[11.5px] leading-relaxed text-[#6B6157]">
            <span className="font-extrabold text-[#B67A0C]">셰프 팁</span> · {pair.chefTip}
          </p>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onStartCooking({ title: pair.title, steps: pair.steps, ingredients: pair.ingredients })
            }
            className="cm-btn cm-primary h-11 text-[12.5px]"
          >
            <ChefHat className="h-4 w-4" />
            조리 시작
          </button>
          <button
            type="button"
            onClick={() => onAddToCart(missing, `밀키트 한상: ${pair.title}`)}
            disabled={missing.length === 0}
            className="cm-btn cm-ghost h-11 text-[12px] disabled:opacity-100"
          >
            {missing.length > 0 ? (
              <>
                <ShoppingBasket className="h-4 w-4" />
                부족 {missing.length}개 담기
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-[#1F6F5C]" />
                재료 충분해요
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
};
