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
  CheckCircle2,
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
import { cleanIngredientName, isPlainRice } from '../utils/quantity';
import { canonicalIngredientKey, keysMatch } from '../utils/realRecipes';
import { buildMealKitPairing } from '../utils/mealKitPairing';
import {
  HEALTH_CARE_LABEL,
  HEALTH_CARE_TAGS,
  HealthCareTag,
  evaluateHealthCare,
  matchesHealthCareFilters,
} from '../utils/healthCare';
import { MealKitPairCard } from './MealKitPairCard';
import { RecipeStepsBlock, splitBriefSteps } from './RecipeStepsBlock';
import { MissingIngredientsNotice } from './MissingIngredientsNotice';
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
  /** 냉장고 재료 목록 최초 로딩 중 */
  ingredientsLoading?: boolean;
  recipes: RecipesBundle | null;
  loading: boolean;
  /** 계정에 저장된 마지막 추천을 불러오는 중 */
  restoring?: boolean;
  /** 지금 화면에 띄운 추천을 만든 시각(ISO) — 저장된 추천임을 알려 준다 */
  savedAt?: string | null;
  /** 추천을 뽑을 때의 냉장고 재료 수 */
  savedIngredientCount?: number;
  favorites: FavoriteRecipe[];
  /** 지금 화면에 띄워 둔 '먹고 싶은 음식' */
  activeDish?: string;
  onGenerate: (dish?: string) => void;
  /** 입력을 지웠을 때 맞춤 레시피 카드도 함께 내린다 */
  onClearDish?: () => void;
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

/** 집에 늘 있는 "밥"은 부족 재료에서 뺀다(김밥·볶음밥·초밥 같은 요리명은 그대로 둔다) */
const RICE_STAPLES = ['밥', '따뜻한 밥', '공기밥', '찬밥', '흰밥'];

function normalizeName(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase();
}

/** 저장된 추천 생성 시각을 '오늘 15:04' 처럼 짧게 보여 준다 */
function formatSavedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const hh = date.getHours();
  const mm = String(date.getMinutes()).padStart(2, '0');
  const hour12 = hh % 12 === 0 ? 12 : hh % 12;
  const ampm = hh < 12 ? '오전' : '오후';
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  const time = `${ampm} ${hour12}:${mm}`;
  if (sameDay) return `오늘 ${time}`;
  if (isYesterday) return `어제 ${time}`;
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`;
}

function missingIngredients(recipeIngredients: string[], fridgeNames: string[]): string[] {
  const result: string[] = [];
  const fridgeKeys = fridgeNames
    .map((f) => canonicalIngredientKey(f))
    .filter((key) => key.length > 0);
  recipeIngredients.forEach((raw) => {
    const name = cleanIngredientName(raw);
    if (!name || name.length < 1) return;
    if (STAPLES.some((staple) => name.includes(staple))) return;
    if (RICE_STAPLES.includes(name) || isPlainRice(name)) return;
    // 계란↔달걀, 자른미역↔미역, 김치찜↔김치처럼 다르게 적힌 같은 재료를 한 키로 맞춘다.
    const target = canonicalIngredientKey(name);
    const has = fridgeKeys.some((key) => keysMatch(key, target));
    if (!has && !result.some((r) => normalizeName(r) === normalizeName(name))) {
      result.push(name);
    }
  });
  return result.slice(0, 8);
}

/* ------------------------------------------------------------------ */
/* 혈관 케어 배지                                                       */
/* ------------------------------------------------------------------ */
const HealthCareBadges: React.FC<{
  tags: HealthCareTag[];
  activeTags: HealthCareTag[];
  className?: string;
}> = ({ tags, activeTags, className = '' }) => {
  if (tags.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      {tags.map((tag) => {
        const selected = activeTags.includes(tag);
        return (
          <span
            key={tag}
            className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
              selected ? 'bg-[#1F6F5C] text-white' : 'bg-[#E8F2ED] text-[#1F6F5C]'
            }`}
          >
            {HEALTH_CARE_LABEL[tag]}
          </span>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* 먹고 싶은 음식 맞춤 레시피 카드                                        */
/* ------------------------------------------------------------------ */
interface DesiredDishCardProps {
  dish: DishRecipe;
  isFavorite: boolean;
  healthTags?: HealthCareTag[];
  activeHealthTags?: HealthCareTag[];
  onAddToCart: (items: string[], reason: string) => void;
  onStartCooking: (recipe: { title: string; steps: string[]; ingredients: string[] }) => void;
  onToggleFavorite: (recipe: Omit<FavoriteRecipe, 'id' | 'userId' | 'createdAt'>) => void;
  onClear: () => void;
}

const DesiredDishCard: React.FC<DesiredDishCardProps> = ({
  dish,
  isFavorite,
  healthTags = [],
  activeHealthTags = [],
  onAddToCart,
  onStartCooking,
  onToggleFavorite,
  onClear,
}) => {
  const steps = dish.steps || [];
  const used = dish.usedFromFridge || [];
  const subs = dish.substitutions || [];
  const missing = dish.missingIngredientsToBuy || [];
  const expiring = dish.usedExpiringIngredients || [];

  return (
    <article className="cm-card overflow-hidden border-[#BFDCCF]">
      <div className="flex items-center justify-between gap-2 bg-[#E8F2ED] px-4 py-2">
        <span className="inline-flex items-center gap-1 text-[12px] font-extrabold tracking-wide text-[#1F6F5C]">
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
        <HealthCareBadges tags={healthTags} activeTags={activeHealthTags} className="mb-1.5" />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[17px] font-black leading-snug text-[#2B2622]">{dish.title}</h2>
            {dish.intro && (
              <p className="mt-0.5 text-[12px] leading-relaxed text-[#8B8176]">{dish.intro}</p>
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

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-semibold text-[#8B8176]">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {dish.estimatedTimeMinutes || 20}분
          </span>
          <span>냉장고 재료 {used.length}가지</span>
          {typeof dish.matchRate === 'number' && (
            <span className="text-[#1F6F5C]">
              재료 일치 {subs.length > 0 ? Math.min(95, dish.matchRate) : dish.matchRate}%
            </span>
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
                  className="rounded-full bg-[#E8F2ED] px-2 py-1 text-[12px] font-bold text-[#1F6F5C]"
                >
                  ✓ {name}
                </span>
              ))}
            </div>
          </div>
        )}

        {subs.length > 0 && (
          <div className="mt-2.5 rounded-xl bg-[#FDF3DC] px-3 py-2.5 ring-1 ring-[#F4E3BC]">
            <p className="text-[12px] font-extrabold tracking-wide text-[#B67A0C]">
              대체 재료 제안
            </p>
            <ul className="mt-1.5 space-y-1">
              {subs.map((sub, idx) => (
                <li
                  key={`${sub.required}-${sub.use}-${idx}`}
                  className="text-[12px] leading-relaxed text-[#7A5A12]"
                >
                  <span className="font-extrabold">대체:</span> {sub.required} →{' '}
                  <span className="font-extrabold">{sub.use}</span> 활용
                </li>
              ))}
            </ul>
          </div>
        )}

        <MissingIngredientsNotice items={missing} emptyText="냉장고 재료만으로 만들 수 있어요" />

        <RecipeStepsBlock steps={steps} />

        {dish.chefTip && (
          <p className="mt-3 rounded-xl bg-[#F8F4EC] px-3 py-2 text-[12px] leading-relaxed text-[#6B6157]">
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
  ingredientsLoading = false,
  recipes,
  loading,
  restoring,
  savedAt,
  savedIngredientCount,
  favorites,
  activeDish,
  onGenerate,
  onClearDish,
  onToggleFavorite,
  onDeleteFavorite,
  onAddToCart,
  onStartCooking,
  onOpenAdd,
}) => {
  const [detail, setDetail] = useState<FavoriteRecipe | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FavoriteRecipe | null>(null);
  const [dishInput, setDishInput] = useState('');
  const [selectedHealthTags, setSelectedHealthTags] = useState<HealthCareTag[]>([]);

  const toggleHealthTag = (tag: HealthCareTag) => {
    setSelectedHealthTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  useEffect(() => {
    if (activeDish) setDishInput(activeDish);
  }, [activeDish]);

  // 입력창을 비우면(직접 지우기·X 버튼) 화면에 붙어 있던 맞춤 레시피 카드도 내린다.
  useEffect(() => {
    if (dishInput.trim() === '' && activeDish && onClearDish) onClearDish();
  }, [dishInput, activeDish, onClearDish]);

  const fridgeNames = useMemo(
    () => ingredients.map((i) => i.name),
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

  const urgentExpiring = (urgent?.usedExpiringIngredients?.length || 0) > 0;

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

  // 혈관 케어 태그 평가 (긴급·대체·확장·맞춤·밀키트 카드 전체)
  const dishHealth = useMemo(
    () =>
      dishRecipe
        ? evaluateHealthCare({
            title: dishRecipe.title,
            ingredients: [
              ...(dishRecipe.ingredients || []),
              ...(dishRecipe.usedFromFridge || []),
            ],
          })
        : null,
    [dishRecipe]
  );

  const urgentHealth = useMemo(
    () =>
      urgent
        ? evaluateHealthCare({
            title: urgent.title,
            ingredients: urgent.ingredients || [],
          })
        : null,
    [urgent]
  );

  const altHealth = useMemo(
    () =>
      alternative
        ? evaluateHealthCare({
            title: alternative.title,
            ingredients: alternative.ingredients || [],
          })
        : null,
    [alternative]
  );

  const mealKitHealth = useMemo(
    () =>
      mealKitPair
        ? evaluateHealthCare({
            title: mealKitPair.title,
            ingredients: [
              ...(mealKitPair.ingredients || []),
              ...(mealKitPair.usedFromFridge || []),
            ],
            category: mealKitPair.kitKind,
          })
        : null,
    [mealKitPair]
  );

  const evaluatedExpansions = useMemo(
    () =>
      expansions.map((exp) => ({
        exp,
        health: evaluateHealthCare({
          title: exp.title,
          ingredients: [...exp.currentIngredientsUsed, ...exp.missingIngredientsToBuy],
        }),
      })),
    [expansions]
  );

  const hasHealthFilter = selectedHealthTags.length > 0;
  const showDishCard =
    Boolean(dishRecipe && activeDish) &&
    (!hasHealthFilter ||
      matchesHealthCareFilters(dishHealth?.tags || [], selectedHealthTags));
  const showUrgentCard =
    Boolean(urgent) &&
    (!hasHealthFilter ||
      matchesHealthCareFilters(urgentHealth?.tags || [], selectedHealthTags));
  const showAltCard =
    Boolean(alternative) &&
    (!hasHealthFilter ||
      matchesHealthCareFilters(altHealth?.tags || [], selectedHealthTags));
  const showMealKitCard =
    Boolean(mealKitPair) &&
    (!hasHealthFilter ||
      matchesHealthCareFilters(mealKitHealth?.tags || [], selectedHealthTags));

  const visibleExpansions = useMemo(() => {
    const filtered = hasHealthFilter
      ? evaluatedExpansions.filter(({ health }) =>
          matchesHealthCareFilters(health.tags, selectedHealthTags)
        )
      : evaluatedExpansions;
    if (!hasHealthFilter) return filtered;
    return [...filtered].sort((a, b) => b.health.tags.length - a.health.tags.length);
  }, [evaluatedExpansions, hasHealthFilter, selectedHealthTags]);

  const totalHealthMatchedCards =
    (showDishCard ? 1 : 0) +
    (showUrgentCard ? 1 : 0) +
    (showAltCard ? 1 : 0) +
    (showMealKitCard ? 1 : 0) +
    visibleExpansions.length;

  const hasAnyEvaluatedCard = Boolean(
    (activeDish && dishRecipe) || urgent || alternative || mealKitPair || expansions.length > 0
  );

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
            <p className="mt-0.5 text-[12px] leading-relaxed text-[#8B8176]">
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

      <section className="space-y-2.5 px-0.5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[17px] font-black text-[#2B2622]">오늘 뭐 먹지?</h1>
            <p className="mt-0.5 text-[12px] text-[#8B8176]">
              냉장고{' '}
              <span className={ingredientsLoading ? 'animate-pulse font-bold' : ''}>
                {ingredientsLoading ? '—' : ingredients.length}
              </span>
              개 재료로 만드는 맞춤 레시피
            </p>
            {recipes && savedAt && formatSavedAt(savedAt) && (
              <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#E8F2ED] px-2 py-[3px] text-[11.5px] font-bold text-[#1F6F5C]">
                <Clock className="h-3 w-3" />
                {formatSavedAt(savedAt)} 추천
                {savedIngredientCount ? ` · 재료 ${savedIngredientCount}개` : ''}
                <span className="text-[#7FA898]">· 저장됨</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onGenerate(activeDish || undefined)}
            disabled={ingredientsLoading || ingredients.length === 0 || loading}
            className="cm-btn cm-primary h-9 px-3 text-[12px]"
            aria-label={recipes ? '다시 추천' : '레시피 추천'}
            hidden={!recipes}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {recipes ? '다시 추천' : '레시피 추천'}
          </button>
        </div>

        {/* 혈관 케어 추천 필터 */}
        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
          aria-label="혈관 케어 필터"
        >
          <span className="shrink-0 text-[11.5px] font-extrabold text-[#1F6F5C]">혈관 케어</span>
          <button
            type="button"
            className="cm-chip shrink-0"
            data-active={selectedHealthTags.length === 0}
            onClick={() => setSelectedHealthTags([])}
          >
            전체
          </button>
          {HEALTH_CARE_TAGS.map((tag) => (
            <button
              key={tag.key}
              type="button"
              className="cm-chip shrink-0"
              data-active={selectedHealthTags.includes(tag.key)}
              onClick={() => toggleHealthTag(tag.key)}
            >
              {tag.label}
            </button>
          ))}
        </div>
      </section>

      {/* 먹고 싶은 음식 맞춤 결과 */}
      {!loading && activeDish &&
        (dishRecipe ? (
          showDishCard ? (
            <DesiredDishCard
              dish={dishRecipe}
              isFavorite={favoriteTitles.has(dishRecipe.title)}
              healthTags={dishHealth?.tags || []}
              activeHealthTags={selectedHealthTags}
              onAddToCart={onAddToCart}
              onStartCooking={onStartCooking}
              onToggleFavorite={onToggleFavorite}
              onClear={() => {
                setDishInput('');
                if (onClearDish) onClearDish();
              }}
            />
          ) : null
        ) : (
          <div className="cm-card px-4 py-4 text-center">
            <p className="text-[12.5px] font-extrabold text-[#2B2622]">
              ‘{activeDish}’ 맞춤 레시피를 만들지 못했어요
            </p>
            <p className="mt-1 text-[12px] text-[#8B8176]">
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

      {ingredientsLoading && !recipes ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="cm-card h-[168px] animate-pulse bg-white/70" />
          ))}
        </div>
      ) : !ingredientsLoading && ingredients.length === 0 ? (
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
          <p className="text-center text-[12px] text-[#8B8176]">
            {activeDish
              ? `‘${activeDish}’ 레시피를 냉장고 재료에 맞추고 있어요...`
              : 'AI가 임박한 재료부터 쓰는 순서로 고르고 있어요...'}
          </p>
        </div>
      ) : restoring && !recipes ? (
        <div className="cm-card px-5 py-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F2ED] text-[#1F6F5C]">
            <Loader2 className="h-7 w-7 animate-spin" />
          </div>
          <p className="mt-3 text-[14px] font-extrabold text-[#2B2622]">
            저장된 추천을 불러오고 있어요
          </p>
          <p className="mt-1 text-[12px] text-[#8B8176]">잠시만 기다려 주세요.</p>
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
          {hasHealthFilter && hasAnyEvaluatedCard && totalHealthMatchedCards === 0 && (
            <div className="cm-card px-5 py-7 text-center">
              <p className="text-[13px] font-extrabold leading-relaxed text-[#2B2622]">
                이 조건에 맞는 추천이 없어요 · 조건을 줄이거나 다시 추천해 보세요
              </p>
              <button
                type="button"
                onClick={() => setSelectedHealthTags([])}
                className="cm-btn cm-primary mt-3 h-9 px-4 text-[12px]"
              >
                전체 보기
              </button>
            </div>
          )}

          {/* 1. 임박 재료 구출 레시피 */}
          {urgent && showUrgentCard && (
            <article className="cm-card overflow-hidden border-[#E9C9BC]">
              <div className={`px-4 py-2 ${urgentExpiring ? 'bg-[#FDEDE7]' : 'bg-[#F6EEE3]'}`}>
                <span
                  className={`inline-flex items-center gap-1 text-[12px] font-extrabold tracking-wide ${
                    urgentExpiring ? 'text-[#B8462A]' : 'text-[#8B6B33]'
                  }`}
                >
                  <Flame className="h-3 w-3" />
                  {urgentExpiring ? '기한 임박 재료 구출' : '오늘의 추천 레시피'}
                </span>
              </div>
              <div className="px-4 pb-4 pt-3">
                <HealthCareBadges
                  tags={urgentHealth?.tags || []}
                  activeTags={selectedHealthTags}
                  className="mb-1.5"
                />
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
                        className="rounded-full bg-white px-2 py-1 text-[12px] font-bold text-[#B8462A] ring-1 ring-[#F2CFC3]"
                      >
                        {name} 사용
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-2.5 flex items-center gap-3 text-[12px] font-semibold text-[#8B8176]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {urgent.estimatedTimeMinutes || 15}분
                  </span>
                  <span>재료 {urgent.ingredients.length}가지</span>
                  <span className="text-[#1F6F5C]">보유 재료로 {urgentMatch}%</span>
                </div>

                <RecipeStepsBlock steps={urgent.steps} accent="rose" allDoneText="구출 완료 — 맛있게 드세요!" />

                <MissingIngredientsNotice items={urgentMissing} />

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
                  {urgentMissing.length === 0 ? (
                    <div className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E8F2ED] px-2.5 text-[12px] font-bold text-[#1F6F5C]">
                      <CheckCircle2 className="h-4 w-4" />
                      담을 재료 없음
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => addToCart(urgentMissing, `임박 레시피: ${urgent.title}`)}
                      className="cm-btn cm-ghost h-10 text-[12px]"
                    >
                      <ShoppingBasket className="h-4 w-4" />
                      부족 {urgentMissing.length}개 담기
                    </button>
                  )}
                </div>
              </div>
            </article>
          )}

          {/* 2. 남은 재료 레시피 */}
          {alternative && showAltCard && (
            <article className="cm-card px-4 py-4">
              <HealthCareBadges
                tags={altHealth?.tags || []}
                activeTags={selectedHealthTags}
                className="mb-1.5"
              />
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[12px] font-extrabold tracking-wide text-[#1F6F5C]">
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

              <div className="mt-2 flex items-center gap-3 text-[12px] font-semibold text-[#8B8176]">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {alternative.estimatedTimeMinutes || 20}분
                </span>
                <span>재료 {alternative.ingredients.length}가지</span>
              </div>

              <RecipeStepsBlock steps={alternative.steps} accent="green" allDoneText="한 끼 완성 — 맛있게 드세요!" />

              <MissingIngredientsNotice items={altMissing} />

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
                {altMissing.length === 0 ? (
                  <div className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#E8F2ED] px-2.5 text-[12px] font-bold text-[#1F6F5C]">
                    <CheckCircle2 className="h-4 w-4" />
                    담을 재료 없음
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => addToCart(altMissing, `한 끼 레시피: ${alternative.title}`)}
                    className="cm-btn cm-ghost h-10 text-[12px]"
                  >
                    <ShoppingBasket className="h-4 w-4" />
                    부족 {altMissing.length}개 담기
                  </button>
                )}
              </div>
            </article>
          )}

          {/* 3. 밀키트·완제품 + 곁들임 사이드 한상 */}
          {mealKitPair && showMealKitCard && (
            <MealKitPairCard
              pair={mealKitPair}
              isFavorite={favoriteTitles.has(mealKitPair.title)}
              healthTags={mealKitHealth?.tags || []}
              activeHealthTags={selectedHealthTags}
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
          {visibleExpansions.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="px-0.5 text-[13px] font-extrabold text-[#2B2622]">
                재료 몇 개만 더 사면
              </h2>
              {visibleExpansions.map(({ exp, health }) => {
                const missing = missingIngredients(
                  [...exp.currentIngredientsUsed, ...exp.missingIngredientsToBuy],
                  fridgeNames
                );
                const buyList = exp.missingIngredientsToBuy.length > 0 ? exp.missingIngredientsToBuy : missing;
                return (
                  <article key={exp.title} className="cm-card px-4 py-3.5">
                    <HealthCareBadges
                      tags={health.tags}
                      activeTags={selectedHealthTags}
                      className="mb-1.5"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[12px] font-extrabold tracking-wide text-[#B67A0C]">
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
                            steps: splitBriefSteps(exp.briefSteps),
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
                    <RecipeStepsBlock
                      steps={splitBriefSteps(exp.briefSteps)}
                      accent="amber"
                      className="mt-2"
                    />
                    <MissingIngredientsNotice
                      items={buyList}
                      label="장바구니에 담길 부족 재료"
                      className="mt-2.5"
                    />
                    <button
                      type="button"
                      onClick={() => addToCart(buyList, `확장 레시피: ${exp.title}`)}
                      disabled={buyList.length === 0}
                      className="cm-btn cm-ghost mt-2.5 h-9 w-full text-[12px] disabled:opacity-100"
                    >
                      <ShoppingBasket className="h-3.5 w-3.5" />
                      부족 {buyList.length}개 담기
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
          <span className="text-[12px] font-bold text-[#B4AA9D]">{favorites.length}</span>
        </h2>

        {favorites.length === 0 ? (
          <p className="cm-card mt-2 px-4 py-5 text-center text-[12px] text-[#8B8176]">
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
                  <p className="mt-0.5 text-[12px] text-[#8B8176]">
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
                    className="rounded-full bg-[#FDEDE7] px-2 py-1 text-[12px] font-bold text-[#B8462A]"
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

            <RecipeStepsBlock steps={detail.steps} />

            <MissingIngredientsNotice
              items={missingIngredients(detail.ingredients, fridgeNames)}
              emptyText="냉장고 재료만으로 만들 수 있어요"
            />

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
