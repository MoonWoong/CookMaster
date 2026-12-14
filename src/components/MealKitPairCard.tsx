import React from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  RefreshCw,
  ShoppingBasket,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { FavoriteRecipe, MealKitPairing } from '../types/fridge';
import { HEALTH_CARE_LABEL, HealthCareTag } from '../utils/healthCare';
import { RecipeStepsBlock } from './RecipeStepsBlock';
import { MissingIngredientsNotice } from './MissingIngredientsNotice';

interface MealKitPairCardProps {
  pair: MealKitPairing;
  isFavorite: boolean;
  healthTags?: HealthCareTag[];
  activeHealthTags?: HealthCareTag[];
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
  healthTags = [],
  activeHealthTags = [],
  onToggleFavorite,
  onAddToCart,
  onStartCooking,
  onShuffle,
}) => {
  const steps = pair.steps || [];
  const used = pair.usedFromFridge || [];
  const missing = pair.missingIngredientsToBuy || [];
  const expiring = pair.usedExpiringIngredients || [];

  return (
    <article className="cm-card overflow-hidden border-[#EAD9B5]">
      <div className="flex items-center justify-between gap-2 bg-[#FDF3DC] px-4 py-2">
        <span className="inline-flex items-center gap-1 text-[12px] font-extrabold tracking-wide text-[#B67A0C]">
          <UtensilsCrossed className="h-3 w-3" />
          밀키트 한상 짝꿍
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onShuffle}
            className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[12px] font-extrabold text-[#B67A0C] hover:bg-white/70"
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
        {healthTags.length > 0 && (
          <div className="mb-1.5 flex flex-wrap items-center gap-1">
            {healthTags.map((tag) => {
              const selected = activeHealthTags.includes(tag);
              return (
                <span
                  key={tag}
                  className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                    selected
                      ? 'bg-[#1F6F5C] text-white'
                      : 'bg-[#E8F2ED] text-[#1F6F5C]'
                  }`}
                >
                  {HEALTH_CARE_LABEL[tag]}
                </span>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1">
          <span className="rounded-full bg-[#F1EAE0] px-2 py-0.5 text-[12px] font-extrabold text-[#8B6B33]">
            {pair.kitLabel}
          </span>
          <span className="rounded-full bg-[#FDF3DC] px-2 py-0.5 text-[12px] font-extrabold text-[#B67A0C]">
            + {pair.sideName} {pair.sideTimeMinutes || 5}분 컷
          </span>
        </div>

        <h2 className="mt-1.5 text-[16px] font-black leading-snug text-[#2B2622]">{pair.title}</h2>
        {pair.intro && (
          <p className="mt-0.5 text-[12px] leading-relaxed text-[#8B8176]">{pair.intro}</p>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-semibold text-[#8B8176]">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {(pair.kitTimeMinutes || 8) + (pair.sideTimeMinutes || 5)}분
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
                  className={`rounded-full px-2 py-1 text-[12px] font-bold ${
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

        <RecipeStepsBlock steps={steps} accent="amber" allDoneText="한상 완성 — 맛있게 드세요!" />

        <MissingIngredientsNotice items={missing} emptyText="냉장고 재료만으로 한상 완성" />

        {pair.chefTip && (
          <p className="mt-3 rounded-xl bg-[#F8F4EC] px-3 py-2 text-[12px] leading-relaxed text-[#6B6157]">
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
