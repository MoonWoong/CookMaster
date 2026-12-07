import React, { useEffect, useMemo, useState } from 'react';
import {
  ChefHat,
  Clock,
  Flame,
  Loader2,
  Plus,
  Search,
  ShoppingBasket,
  Sparkles,
  Star,
  Trash2,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import {
  AlternativeRecipe,
  DishRecipe,
  ExpansionRecipe,
  FavoriteRecipe,
  MealKitPairing,
  ParsedIngredient,
  UrgentRecipe,
} from '../types/fridge';
import { cleanIngredientName } from '../utils/quantity';
import { buildMealKitPairing } from '../utils/mealKitPairing';
import { MealKitPairCard } from './MealKitPairCard';
import { Sheet, ConfirmDialog } from './Sheet';

export interface RecipesBundle {
  urgentRecipe: UrgentRecipe;
  alternativeRecipe: AlternativeRecipe;
  expansionRecipes: ExpansionRecipe[];
  dishRecipe?: DishRecipe | null;
  mealKitPair?: MealKitPairing | null;
}

interface RecipesViewProps {
  ingredients: ParsedIngredient[];
  recipes: RecipesBundle | null;
  loading: boolean;
  favorites: FavoriteRecipe[];
  /** 지금 화면에 띄워 둔 '먹고 싶은 음식' */
  activeDish?: string;
  onGenerate: (dish?: string) => void;
  onToggleFavorite: (recipe: Omit<FavoriteRecipe, 'id' | 'userId' | 'createdAt'>) => void;
  onDeleteFavorite: (id: string) => void;
  onAddToCart: (items: string[], reason: string) => void;
  onStartCooking: (recipe: { title: string; steps: string[]; ingredients: string[] }) => void;
  onOpenAdd: () => void;
}

/** 입력창 아래 빠른 선택 칩 */
const QUICK_DISHES = ['오므라이스', '김치볶음밥', '부대찌개', '알리오올리오', '된장찌개'];

const STAPLES = [
  '소금',
  '설탕',
  '간장',
  '참기름',
  '들기름',
  '식용유',
  '올리브유',
  '고춧가루',
  '마늘',
  '후추',
  '통깨',
  '깨소금',
  '물',
  '고추장',
  '된장',
  '굴소스',
  '맛술',
  '올리고당',
  '물엿',
  '식초',
  '전분',
  '밀가루',
  '버터',
];

function normalizeName(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase();
}

function missingIngredients(recipeIngredients: string[], fridgeNames: string[]): string[] {
  const result: string[] = [];
  recipeIngredients.forEach((raw) => {
    const name = cleanIngredientName(raw);
    if (!name || name.length < 1) return;
    if (STAPLES.some((staple) => name.includes(staple))) return;
    const target = normalizeName(name);
    const has = fridgeNames.some((f) => f.includes(target) || target.includes(f));
    if (!has && !result.some((r) => normalizeName(r) === target)) {
      result.push(name);
    }
  });
  return result.slice(0, 8);
}

/* ------------------------------------------------------------------ */
/* 먹고 싶은 음식 맞춤 레시피 카드                                        */
/* ------------------------------------------------------------------ */
interface DesiredDishCardProps {
  dish: DishRecipe;
  isFavorite: boolean;
  onAddToCart: (items: string[], reason: string) => void;
  onStartCooking: (recipe: { title: string; steps: string[]; ingredients: string[] }) => void;
  onToggleFavorite: (recipe: Omit<FavoriteRecipe, 'id' | 'userId' | 'createdAt'>) => void;
  onClear: () => void;
}

const DesiredDishCard: React.FC<DesiredDishCardProps> = ({
  dish,
  isFavorite,
  onAddToCart,
  onStartCooking,
  onToggleFavorite,
  onClear,
}) => {
  const [mode, setMode] = useState<'all' | 'one'>('all');
  const [active, setActive] = useState(0);
  const [done, setDone] = useState<number[]>([]);

  useEffect(() => {
    setMode('all');
    setActive(0);
    setDone([]);
  }, [dish.title]);

  const steps = dish.steps || [];
  const total = steps.length;
  const firstUndone = steps.findIndex((_, i) => !done.includes(i));
  const safeActive = Math.min(active, Math.max(0, total - 1));
  const toggleDone = (index: number) =>
    setDone((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));

  const used = dish.usedFromFridge || [];
  const subs = dish.substitutions || [];
  const missing = dish.missingIngredientsToBuy || [];
  const expiring = dish.usedExpiringIngredients || [];

  return (
    <article className="cm-card overflow-hidden border-[#BFDCCF]">
      <div className="flex items-center justify-between gap-2 bg-[#E8F2ED] px-4 py-2">
        <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold tracking-wide text-[#1F6F5C]">
          <Sparkles className="h-3 w-3" />
          먹고 싶은 음식 맞춤
        </span>
        <button
          type="button"
          onClick={onClear}
          className="rounded-lg p-1 text-[#7FA898] hover:bg-white/60"
          aria-label="맞춤 레시피 닫기"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="px-4 pb-4 pt-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[17px] font-black leading-snug text-[#2B2622]">{dish.title}</h2>
            {dish.intro && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#8B8176]">{dish.intro}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() =>
              onToggleFavorite({
                title: dish.title,
                recipeType: 'dish',
                ingredients: dish.ingredients,
                steps: dish.steps,
                estimatedTimeMinutes: dish.estimatedTimeMinutes,
                difficulty: dish.difficulty,
                chefTip: dish.chefTip,
              })
            }
            className="shrink-0 rounded-lg p-1.5 text-[#C9BEB0] hover:bg-[#F6F0E7]"
            aria-label="즐겨찾기"
          >
            <Star className={`h-4 w-4 ${isFavorite ? 'fill-[#E9A93B] text-[#E9A93B]' : ''}`} />
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-[#8B8176]">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {dish.estimatedTimeMinutes || 20}분
          </span>
          <span>냉장고 재료 {used.length}가지</span>
          {typeof dish.matchRate === 'number' && (
            <span className="text-[#1F6F5C]">재료 일치 {dish.matchRate}%</span>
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
            <p className="cm-label">냉장고에서 쓰는 재료</p>
            <div className="flex flex-wrap gap-1">
              {used.map((name) => (
                <span
                  key={name}
                  className="rounded-full bg-[#E8F2ED] px-2 py-1 text-[10.5px] font-bold text-[#1F6F5C]"
                >
                  ✓ {name}
                </span>
              ))}
            </div>
          </div>
        )}

        {subs.length > 0 && (
          <div className="mt-2.5 rounded-xl bg-[#FDF3DC] px-3 py-2.5 ring-1 ring-[#F4E3BC]">
            <p className="text-[10.5px] font-extrabold tracking-wide text-[#B67A0C]">
              대체 재료 제안
            </p>
            <ul className="mt-1.5 space-y-1">
              {subs.map((sub, idx) => (
                <li
                  key={`${sub.required}-${sub.use}-${idx}`}
                  className="text-[11.5px] leading-relaxed text-[#7A5A12]"
                >
                  <span className="font-extrabold">대체:</span> {sub.required} →{' '}
                  <span className="font-extrabold">{sub.use}</span> 활용
                </li>
              ))}
            </ul>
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
            냉장고 재료만으로 만들 수 있어요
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
                  mode === 'all' ? 'bg-white text-[#1F6F5C] shadow-sm' : 'text-[#8B8176]'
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
                  mode === 'one' ? 'bg-white text-[#1F6F5C] shadow-sm' : 'text-[#8B8176]'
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
                      isCurrent ? 'bg-[#F1F7F4] ring-1 ring-[#CFE4DA]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleDone(idx)}
                      aria-pressed={isDone}
                      aria-label={`${idx + 1}단계 ${isDone ? '완료 취소' : '완료 표시'}`}
                      className={`mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-black transition ${
                        isDone ? 'bg-[#1F6F5C] text-white' : 'bg-[#E8F2ED] text-[#1F6F5C]'
                      }`}
                    >
                      {isDone ? <Check className="h-3 w-3" strokeWidth={3} /> : idx + 1}
                    </button>
                    <p
                      className={`flex-1 text-[12.5px] leading-relaxed ${
                        isDone
                          ? 'text-[#A79C8F] line-through decoration-[#D9CCBC]'
                          : 'text-[#4A443C]'
                      }`}
                    >
                      {step}
                    </p>
                    {isCurrent && (
                      <span className="mt-0.5 shrink-0 rounded-full bg-[#1F6F5C]/10 px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#1F6F5C]">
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
                <span className="rounded-full bg-[#E8F2ED] px-2.5 py-1 text-[10.5px] font-black text-[#1F6F5C]">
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
                          ? 'w-5 bg-[#1F6F5C]'
                          : done.includes(idx)
                          ? 'w-1.5 bg-[#9CC7B8]'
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
              모든 단계 완료 — 맛있게 드세요!
            </div>
          )}
        </div>

        {dish.chefTip && (
          <p className="mt-3 rounded-xl bg-[#F8F4EC] px-3 py-2 text-[11.5px] leading-relaxed text-[#6B6157]">
            <span className="font-extrabold text-[#B67A0C]">셰프 팁</span> · {dish.chefTip}
          </p>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onStartCooking({ title: dish.title, steps: dish.steps, ingredients: dish.ingredients })
            }
            className="cm-btn cm-primary h-11 text-[12.5px]"
          >
            <ChefHat className="h-4 w-4" />
            조리 시작
          </button>
          <button
            type="button"
            onClick={() => onAddToCart(missing, `먹고 싶은 음식: ${dish.title}`)}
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

export const RecipesView: React.FC<RecipesViewProps> = ({
  ingredients,
  recipes,
  loading,
  favorites,
  activeDish,
  onGenerate,
  onToggleFavorite,
  onDeleteFavorite,
  onAddToCart,
  onStartCooking,
  onOpenAdd,
}) => {
  const [detail, setDetail] = useState<FavoriteRecipe | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FavoriteRecipe | null>(null);
  const [dishInput, setDishInput] = useState('');

  useEffect(() => {
    if (activeDish) setDishInput(activeDish);
  }, [activeDish]);
  /** 조리 순서 보기 방식 — 요리 중에는 전체 흐름이 먼저 보이도록 '전체 보기'가 기본 */
  const [stepMode, setStepMode] = useState<'all' | 'one'>('all');
  const [activeStep, setActiveStep] = useState(0);
  const [doneSteps, setDoneSteps] = useState<number[]>([]);

  useEffect(() => {
    setStepMode('all');
    setActiveStep(0);
    setDoneSteps([]);
  }, [detail?.id]);


  const fridgeNames = useMemo(
    () => ingredients.map((i) => normalizeName(i.name)),
    [ingredients]
  );

  const favoriteTitles = useMemo(
    () => new Set(favorites.map((f) => f.title)),
    [favorites]
  );

  const urgent = recipes?.urgentRecipe;
  const alternative = recipes?.alternativeRecipe;
  const expansions = recipes?.expansionRecipes || [];

  const urgentMissing = urgent ? missingIngredients(urgent.ingredients, fridgeNames) : [];
  const altMissing = alternative ? missingIngredients(alternative.ingredients, fridgeNames) : [];

  const urgentMatch = urgent
    ? Math.min(
        100,
        Math.round(
          ((urgent.ingredients.length - urgentMissing.length) / Math.max(1, urgent.ingredients.length)) * 100
        )
      )
    : 0;

  const addToCart = (items: string[], reason: string) => {
    if (items.length === 0) return;
    onAddToCart(items, reason);
  };

  const dishRecipe = recipes?.dishRecipe || null;

  // 밀키트·완제품 + 곁들임 한상 — 추천 결과에 없으면 로컬 엔진으로 보완하고, '다른 짝꿍'은 여기서 돌린다
  const [pairTurn, setPairTurn] = useState(0);
  const [pairOverride, setPairOverride] = useState<MealKitPairing | null>(null);
  useEffect(() => {
    setPairTurn(0);
    setPairOverride(null);
  }, [recipes]);

  const mealKitPair = useMemo(() => {
    if (pairOverride) return pairOverride;
    if (recipes?.mealKitPair) return recipes.mealKitPair;
    if (ingredients.length === 0) return null;
    return buildMealKitPairing(ingredients, 0);
  }, [pairOverride, recipes, ingredients]);

  return (
    <div className="space-y-4">
      {/* 먹고 싶은 음식 입력 */}
      <section className="cm-card px-4 py-3.5">
        <div className="flex items-start gap-2">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E8F2ED] text-[#1F6F5C]">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-black text-[#2B2622]">먹고 싶은 음식</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#8B8176]">
              이름만 적으면 냉장고 재료를 최대한 써서 레시피를 맞춰드려요.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const value = dishInput.trim();
            if (!value) return;
            onGenerate(value);
          }}
          className="mt-2.5 flex items-center gap-2"
        >
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#B4AA9D]" />
            <input
              value={dishInput}
              onChange={(e) => setDishInput(e.target.value)}
              placeholder="예: 오므라이스, 김치볶음밥, 부대찌개"
              aria-label="먹고 싶은 음식"
              maxLength={30}
              className="cm-input !py-2.5 pl-9 pr-9 text-[13.5px]"
            />
            {dishInput && (
              <button
                type="button"
                onClick={() => setDishInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#B4AA9D] hover:bg-[#F6F0E7]"
                aria-label="입력 지우기"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={!dishInput.trim() || loading || ingredients.length === 0}
            className="cm-btn cm-primary h-[42px] shrink-0 px-3.5 text-[12.5px]"
          >
            {loading && activeDish ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ChefHat className="h-3.5 w-3.5" />
            )}
            레시피
          </button>
        </form>

        <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
          {QUICK_DISHES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => {
                setDishInput(name);
                if (ingredients.length > 0 && !loading) onGenerate(name);
              }}
              className={`cm-chip ${dishInput === name ? '!border-[#1F6F5C] !text-[#1F6F5C]' : ''}`}
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      <section className="flex items-center justify-between px-0.5">
        <div>
          <h1 className="text-[17px] font-black text-[#2B2622]">오늘 뭐 먹지?</h1>
          <p className="mt-0.5 text-[11.5px] text-[#8B8176]">
            냉장고 {ingredients.length}개 재료로 만드는 맞춤 레시피
          </p>
        </div>
        <button
          type="button"
          onClick={() => onGenerate(activeDish || undefined)}
          disabled={ingredients.length === 0 || loading}
          className="cm-btn cm-primary h-9 px-3 text-[12px]"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {recipes ? '다시 추천' : '레시피 추천'}
        </button>
      </section>

      {/* 먹고 싶은 음식 맞춤 결과 */}
      {!loading && activeDish &&
        (dishRecipe ? (
          <DesiredDishCard
            dish={dishRecipe}
            isFavorite={favoriteTitles.has(dishRecipe.title)}
            onAddToCart={onAddToCart}
            onStartCooking={onStartCooking}
            onToggleFavorite={onToggleFavorite}
            onClear={() => {
              setDishInput('');
              onGenerate();
            }}
          />
        ) : (
          <div className="cm-card px-4 py-4 text-center">
            <p className="text-[12.5px] font-extrabold text-[#2B2622]">
              ‘{activeDish}’ 맞춤 레시피를 만들지 못했어요
            </p>
            <p className="mt-1 text-[11.5px] text-[#8B8176]">
              음식 이름을 조금 더 알려주시거나 다시 시도해 주세요.
            </p>
            <button
              type="button"
              onClick={() => onGenerate(activeDish)}
              className="cm-btn cm-ghost mt-2.5 h-9 px-3 text-[12px]"
            >
              다시 시도
            </button>
          </div>
        ))}

      {ingredients.length === 0 ? (
        <div className="cm-card px-5 py-9 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF6EF] text-[26px]">
            🍳
          </div>
          <p className="mt-3 text-[14px] font-extrabold text-[#2B2622]">먼저 재료를 넣어주세요</p>
          <p className="mt-1 text-[12px] text-[#8B8176]">냉장고에 재료가 있어야 레시피를 골라드릴 수 있어요.</p>
          <button
            type="button"
            onClick={onOpenAdd}
            className="cm-btn cm-primary mt-4 h-10 w-full max-w-[240px] text-[13px]"
          >
            <Plus className="h-4 w-4" />
            재료 추가하기
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="cm-card h-[168px] animate-pulse bg-white/70" />
          ))}
          <p className="text-center text-[11.5px] text-[#8B8176]">
            {activeDish
              ? `‘${activeDish}’ 레시피를 냉장고 재료에 맞추고 있어요...`
              : 'AI가 임박한 재료부터 쓰는 순서로 고르고 있어요...'}
          </p>
        </div>
      ) : !recipes ? (
        <div className="cm-card px-5 py-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F2ED] text-[#1F6F5C]">
            <ChefHat className="h-7 w-7" />
          </div>
          <p className="mt-3 text-[14px] font-extrabold text-[#2B2622]">버튼 한 번이면 레시피가 나와요</p>
          <p className="mt-1 text-[12px] leading-relaxed text-[#8B8176]">
            유통기한이 임박한 재료를 먼저 구출하고,
            <br />
            부족한 재료만 장바구니에 담아드려요.
          </p>
          <button
            type="button"
            onClick={() => onGenerate(activeDish || undefined)}
            className="cm-btn cm-primary mt-4 h-10 w-full max-w-[260px] text-[13px]"
          >
            <Sparkles className="h-4 w-4" />
            AI 레시피 추천받기
          </button>
        </div>
      ) : (
        <>
          {/* 1. 임박 재료 구출 레시피 */}
          {urgent && (
            <article className="cm-card overflow-hidden border-[#E9C9BC]">
              <div className="bg-[#FDEDE7] px-4 py-2">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold tracking-wide text-[#B8462A]">
                  <Flame className="h-3 w-3" />
                  기한 임박 재료 구출
                </span>
              </div>
              <div className="px-4 pb-4 pt-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-[16px] font-black leading-snug text-[#2B2622]">{urgent.title}</h2>
                  <button
                    type="button"
                    onClick={() =>
                      onToggleFavorite({
                        title: urgent.title,
                        recipeType: 'urgent',
                        ingredients: urgent.ingredients,
                        steps: urgent.steps,
                        usedExpiringIngredients: urgent.usedExpiringIngredients,
                        estimatedTimeMinutes: urgent.estimatedTimeMinutes,
                        difficulty: urgent.difficulty,
                        chefTip: urgent.chefTip,
                      })
                    }
                    className="shrink-0 rounded-lg p-1.5 text-[#C9BEB0] hover:bg-[#F6F0E7]"
                    aria-label="즐겨찾기"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        favoriteTitles.has(urgent.title) ? 'fill-[#E9A93B] text-[#E9A93B]' : ''
                      }`}
                    />
                  </button>
                </div>

                {urgent.usedExpiringIngredients?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {urgent.usedExpiringIngredients.map((name) => (
                      <span
                        key={name}
                        className="rounded-full bg-white px-2 py-1 text-[10.5px] font-bold text-[#B8462A] ring-1 ring-[#F2CFC3]"
                      >
                        {name} 사용
                      </span>
                    ))}
                  </div>
                )}

                <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-[#6B6157]">
                  {urgent.steps[0]}
                </p>

                <div className="mt-2.5 flex items-center gap-3 text-[11px] font-semibold text-[#8B8176]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {urgent.estimatedTimeMinutes || 15}분
                  </span>
                  <span>재료 {urgent.ingredients.length}가지</span>
                  <span className="text-[#1F6F5C]">보유 재료로 {urgentMatch}%</span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onStartCooking({
                        title: urgent.title,
                        steps: urgent.steps,
                        ingredients: urgent.ingredients,
                      })
                    }
                    className="cm-btn cm-primary h-10 text-[12.5px]"
                  >
                    <ChefHat className="h-4 w-4" />
                    조리 시작
                  </button>
                  <button
                    type="button"
                    onClick={() => addToCart(urgentMissing, `임박 레시피: ${urgent.title}`)}
                    disabled={urgentMissing.length === 0}
                    className="cm-btn cm-ghost h-10 text-[12px] disabled:opacity-100"
                  >
                    {urgentMissing.length === 0 ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-[#1F6F5C]" />
                        재료 충분해요
                      </>
                    ) : (
                      <>
                        <ShoppingBasket className="h-4 w-4" />
                        부족 {urgentMissing.length}개 담기
                      </>
                    )}
                  </button>
                </div>
              </div>
            </article>
          )}

          {/* 2. 남은 재료 레시피 */}
          {alternative && (
            <article className="cm-card px-4 py-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10.5px] font-extrabold tracking-wide text-[#1F6F5C]">
                    남은 재료 한 끼
                  </span>
                  <h2 className="mt-1 text-[15px] font-black leading-snug text-[#2B2622]">
                    {alternative.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onToggleFavorite({
                      title: alternative.title,
                      recipeType: 'alternative',
                      ingredients: alternative.ingredients,
                      steps: alternative.steps,
                      estimatedTimeMinutes: alternative.estimatedTimeMinutes,
                      difficulty: alternative.difficulty,
                      chefTip: alternative.chefTip,
                    })
                  }
                  className="shrink-0 rounded-lg p-1.5 text-[#C9BEB0] hover:bg-[#F6F0E7]"
                  aria-label="즐겨찾기"
                >
                  <Star
                    className={`h-4 w-4 ${
                      favoriteTitles.has(alternative.title) ? 'fill-[#E9A93B] text-[#E9A93B]' : ''
                    }`}
                  />
                </button>
              </div>

              <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-[#6B6157]">
                {alternative.steps[0]}
              </p>

              <div className="mt-2 flex items-center gap-3 text-[11px] font-semibold text-[#8B8176]">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {alternative.estimatedTimeMinutes || 20}분
                </span>
                <span>재료 {alternative.ingredients.length}가지</span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onStartCooking({
                      title: alternative.title,
                      steps: alternative.steps,
                      ingredients: alternative.ingredients,
                    })
                  }
                  className="cm-btn cm-primary h-10 text-[12.5px]"
                >
                  <ChefHat className="h-4 w-4" />
                  조리 시작
                </button>
                <button
                  type="button"
                  onClick={() => addToCart(altMissing, `한 끼 레시피: ${alternative.title}`)}
                  disabled={altMissing.length === 0}
                  className="cm-btn cm-ghost h-10 text-[12px] disabled:opacity-100"
                >
                  {altMissing.length === 0 ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-[#1F6F5C]" />
                      재료 충분해요
                    </>
                  ) : (
                    <>
                      <ShoppingBasket className="h-4 w-4" />
                      부족 {altMissing.length}개 담기
                    </>
                  )}
                </button>
              </div>
            </article>
          )}

          {/* 3. 밀키트·완제품 + 곁들임 사이드 한상 */}
          {mealKitPair && (
            <MealKitPairCard
              pair={mealKitPair}
              isFavorite={favoriteTitles.has(mealKitPair.title)}
              onToggleFavorite={onToggleFavorite}
              onAddToCart={onAddToCart}
              onStartCooking={onStartCooking}
              onShuffle={() => {
                const next = pairTurn + 1;
                setPairTurn(next);
                setPairOverride(buildMealKitPairing(ingredients, next));
              }}
            />
          )}

          {/* 4. 확장 레시피 */}
          {expansions.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="px-0.5 text-[13px] font-extrabold text-[#2B2622]">
                재료 몇 개만 더 사면
              </h2>
              {expansions.map((exp) => {
                const missing = missingIngredients(
                  [...exp.currentIngredientsUsed, ...exp.missingIngredientsToBuy],
                  fridgeNames
                );
                const buyList = exp.missingIngredientsToBuy.length > 0 ? exp.missingIngredientsToBuy : missing;
                return (
                  <article key={exp.title} className="cm-card px-4 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-extrabold tracking-wide text-[#B67A0C]">
                          +{buyList.length}개 추가
                        </span>
                        <h3 className="mt-0.5 text-[14px] font-black leading-snug text-[#2B2622]">
                          {exp.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onToggleFavorite({
                            title: exp.title,
                            recipeType: 'expansion',
                            ingredients: [...exp.currentIngredientsUsed, ...exp.missingIngredientsToBuy],
                            steps: exp.briefSteps ? [exp.briefSteps] : [],
                            missingIngredientsToBuy: exp.missingIngredientsToBuy,
                            briefSteps: exp.briefSteps,
                            estimatedTimeMinutes: exp.estimatedTimeMinutes,
                          })
                        }
                        className="shrink-0 rounded-lg p-1.5 text-[#C9BEB0] hover:bg-[#F6F0E7]"
                        aria-label="즐겨찾기"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            favoriteTitles.has(exp.title) ? 'fill-[#E9A93B] text-[#E9A93B]' : ''
                          }`}
                        />
                      </button>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#6B6157]">{exp.briefSteps}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {buyList.slice(0, 5).map((m) => (
                        <span
                          key={m}
                          className="rounded-full bg-[#FDF3DC] px-2 py-1 text-[10.5px] font-bold text-[#B67A0C]"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => addToCart(buyList, `확장 레시피: ${exp.title}`)}
                      className="cm-btn cm-ghost mt-2.5 h-9 w-full text-[12px]"
                    >
                      <ShoppingBasket className="h-3.5 w-3.5" />
                      부족한 재료만 장바구니에 담기
                    </button>
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}

      {/* 즐겨찾기 레시피 */}
      <section className="pt-1">
        <h2 className="flex items-center gap-1.5 px-0.5 text-[13px] font-extrabold text-[#2B2622]">
          <Star className="h-3.5 w-3.5 text-[#E9A93B]" />
          저장한 레시피
          <span className="text-[11px] font-bold text-[#B4AA9D]">{favorites.length}</span>
        </h2>

        {favorites.length === 0 ? (
          <p className="cm-card mt-2 px-4 py-5 text-center text-[11.5px] text-[#8B8176]">
            마음에 드는 레시피의 별을 눌러 저장해보세요.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {favorites.map((recipe) => (
              <div key={recipe.id} className="cm-card flex items-center gap-2 px-3.5 py-3">
                <button
                  type="button"
                  onClick={() => setDetail(recipe)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-[13px] font-extrabold text-[#2B2622]">{recipe.title}</p>
                  <p className="mt-0.5 text-[11px] text-[#8B8176]">
                    재료 {recipe.ingredients.length}가지 ·{' '}
                    {recipe.recipeType === 'urgent'
                      ? '임박 구출'
                      : recipe.recipeType === 'alternative'
                      ? '한 끼'
                      : recipe.recipeType === 'expansion'
                      ? '확장'
                      : recipe.recipeType === 'dish'
                      ? '맞춤'
                      : recipe.recipeType === 'mealKit'
                      ? '밀키트 한상'
                      : '내 레시피'}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setDetail(recipe)}
                  className="rounded-lg p-1.5 text-[#B4AA9D] hover:bg-[#F6F0E7]"
                  aria-label="레시피 보기"
                >
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(recipe)}
                  className="rounded-lg p-1.5 text-[#C3B8AA] hover:bg-[#FDEDE7] hover:text-[#C24A28]"
                  aria-label="저장한 레시피 삭제"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <Sheet
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.title}
        subtitle={
          detail
            ? `${detail.estimatedTimeMinutes ? `${detail.estimatedTimeMinutes}분 · ` : ''}재료 ${detail.ingredients.length}가지`
            : undefined
        }
      >
        {detail && (
          <div className="space-y-4">
            {detail.usedExpiringIngredients && detail.usedExpiringIngredients.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {detail.usedExpiringIngredients.map((n) => (
                  <span
                    key={n}
                    className="rounded-full bg-[#FDEDE7] px-2 py-1 text-[10.5px] font-bold text-[#B8462A]"
                  >
                    {n} 사용
                  </span>
                ))}
              </div>
            )}

            <div>
              <p className="cm-label">재료</p>
              <ul className="space-y-1">
                {detail.ingredients.map((ing, idx) => (
                  <li key={`${ing}-${idx}`} className="flex items-center gap-2 text-[12.5px] text-[#4A443C]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#1F6F5C]" />
                    {ing}
                  </li>
                ))}
              </ul>
            </div>

            {detail.steps.length > 0 &&
              (() => {
                const totalSteps = detail.steps.length;
                const doneCount = doneSteps.length;
                const allDone = doneCount === totalSteps;
                const firstUndone = detail.steps.findIndex((_, i) => !doneSteps.includes(i));
                const safeActive = Math.min(activeStep, totalSteps - 1);
                const currentStep = detail.steps[safeActive];
                const toggleDone = (index: number) =>
                  setDoneSteps((prev) =>
                    prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]
                  );

                return (
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="cm-label !mb-0">
                        조리 순서
                        <span className="ml-1.5 text-[11px] font-bold text-[#B4AA9D]">
                          {doneCount > 0 ? `${doneCount}/${totalSteps} 완료` : `${totalSteps}단계`}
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
                          aria-selected={stepMode === 'all'}
                          onClick={() => setStepMode('all')}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                            stepMode === 'all'
                              ? 'bg-white text-[#1F6F5C] shadow-sm'
                              : 'text-[#8B8176]'
                          }`}
                        >
                          전체 보기
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={stepMode === 'one'}
                          onClick={() => {
                            setStepMode('one');
                            setActiveStep(firstUndone >= 0 ? firstUndone : 0);
                          }}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                            stepMode === 'one'
                              ? 'bg-white text-[#1F6F5C] shadow-sm'
                              : 'text-[#8B8176]'
                          }`}
                        >
                          한 단계씩
                        </button>
                      </div>
                    </div>

                    {stepMode === 'all' ? (
                      <ol className="mt-2.5 space-y-1">
                        {detail.steps.map((step, idx) => {
                          const done = doneSteps.includes(idx);
                          const isCurrent = !done && idx === firstUndone;
                          return (
                            <li
                              key={idx}
                              className={`flex items-start gap-2 rounded-xl px-2 py-1.5 transition ${
                                isCurrent ? 'bg-[#F1F7F4] ring-1 ring-[#CFE4DA]' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleDone(idx)}
                                aria-pressed={done}
                                aria-label={`${idx + 1}단계 ${done ? '완료 취소' : '완료 표시'}`}
                                className={`mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-black transition ${
                                  done
                                    ? 'bg-[#1F6F5C] text-white'
                                    : 'bg-[#E8F2ED] text-[#1F6F5C] hover:bg-[#DCEDE4]'
                                }`}
                              >
                                {done ? <Check className="h-3 w-3" strokeWidth={3} /> : idx + 1}
                              </button>
                              <p
                                className={`flex-1 text-[12.5px] leading-relaxed ${
                                  done
                                    ? 'text-[#A79C8F] line-through decoration-[#D9CCBC]'
                                    : 'text-[#4A443C]'
                                }`}
                              >
                                {step}
                              </p>
                              {isCurrent && (
                                <span className="mt-0.5 shrink-0 rounded-full bg-[#1F6F5C]/10 px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#1F6F5C]">
                                  진행 중
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <div className="mt-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-[#E8F2ED] px-2.5 py-1 text-[10.5px] font-black text-[#1F6F5C]">
                            STEP {safeActive + 1} / {totalSteps}
                          </span>
                          <div className="flex items-center gap-1">
                            {detail.steps.map((_, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setActiveStep(idx)}
                                aria-label={`${idx + 1}단계로 이동`}
                                aria-current={idx === safeActive ? 'step' : undefined}
                                className={`h-1.5 rounded-full transition-all ${
                                  idx === safeActive
                                    ? 'w-5 bg-[#1F6F5C]'
                                    : doneSteps.includes(idx)
                                    ? 'w-1.5 bg-[#9CC7B8]'
                                    : 'w-1.5 bg-[#DCD2C4]'
                                }`}
                              />
                            ))}
                          </div>
                        </div>

                        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#F0E7DB]">
                          <div
                            className="h-1 rounded-full bg-[#1F6F5C] transition-all"
                            style={{ width: `${((safeActive + 1) / totalSteps) * 100}%` }}
                          />
                        </div>

                        <div className="mt-2 rounded-2xl border border-[#ECE2D4] bg-[#FFFDF9] px-4 py-5">
                          <p className="text-[15px] font-bold leading-relaxed text-[#2B2622]">
                            {currentStep}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleDone(safeActive)}
                          aria-pressed={doneSteps.includes(safeActive)}
                          className={`cm-btn mt-2 h-9 w-full text-[12px] ${
                            doneSteps.includes(safeActive) ? 'cm-soft-brand' : 'cm-ghost'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={3} />
                          {doneSteps.includes(safeActive) ? '이 단계 완료함' : '이 단계 완료 표시'}
                        </button>

                        <div className="mt-2 grid grid-cols-[auto_1fr] gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveStep((prev) => Math.max(0, prev - 1))}
                            disabled={safeActive === 0}
                            className="cm-btn cm-ghost h-10 px-3 text-[12px]"
                          >
                            <ChevronLeft className="h-4 w-4" />
                            이전
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveStep((prev) =>
                                prev < totalSteps - 1 ? prev + 1 : 0
                              )
                            }
                            className="cm-btn cm-primary h-10 text-[12.5px]"
                          >
                            {safeActive < totalSteps - 1 ? '다음 단계' : '1단계로'}
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )}

                    {allDone && (
                      <div className="mt-2 flex items-center justify-center gap-1.5 rounded-xl bg-[#E8F2ED] px-3 py-2 text-[11.5px] font-extrabold text-[#1F6F5C]">
                        <CheckCircle2 className="h-4 w-4" />
                        모든 단계 완료 — 맛있게 드세요!
                      </div>
                    )}
                  </div>
                );
              })()}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onStartCooking({
                    title: detail.title,
                    steps: detail.steps,
                    ingredients: detail.ingredients,
                  });
                  setDetail(null);
                }}
                className="cm-btn cm-primary h-11 text-[12.5px]"
              >
                <ChefHat className="h-4 w-4" />
                조리 시작
              </button>
              <button
                type="button"
                onClick={() => {
                  const missing = missingIngredients(detail.ingredients, fridgeNames);
                  addToCart(missing.length > 0 ? missing : detail.ingredients, `저장한 레시피: ${detail.title}`);
                }}
                className="cm-btn cm-ghost h-11 text-[12px]"
              >
                <ShoppingBasket className="h-4 w-4" />
                장바구니 담기
              </button>
            </div>
          </div>
        )}
      </Sheet>

      <ConfirmDialog
        open={!!deleteTarget}
        title="저장한 레시피를 지울까요?"
        description={deleteTarget ? `'${deleteTarget.title}'` : undefined}
        confirmLabel="지우기"
        danger
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteFavorite(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
