import React, { useMemo, useState } from 'react';
import { ChefHat, Plus, Search, Sparkles, Sparkle, Trash2, Refrigerator, ChevronRight } from 'lucide-react';
import { ParsedIngredient, ShoppingListItem } from '../types/fridge';
import { calculateIngredientFreshness } from '../utils/recipeLogic';
import {
  CATEGORY_ICON,
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  INGREDIENT_CATEGORIES,
  IngredientCategoryKey,
  getIngredientCategoryKey,
  isNoExpiryStorage,
} from '../utils/ingredientIcons';
import { IngredientCard } from './IngredientCard';
import { ExpiryEditSheet } from './ExpiryEditSheet';

interface KitchenHomeProps {
  ingredients: ParsedIngredient[];
  cartItems: ShoppingListItem[];
  loading: boolean;
  userName: string;
  generatingRecipes: boolean;
  onAskRecipes: () => void;
  onOpenAdd: () => void;
  onAdjustQuantity: (item: ParsedIngredient, delta: number) => void;
  onConsume: (item: ParsedIngredient) => void;
  onDelete: (item: ParsedIngredient) => void;
  onAddToCart: (name: string) => void;
  onCleanExpired: () => void;
  onSaveExpiry: (item: ParsedIngredient, expiryDate: string) => Promise<void>;
}

type SortKey = 'urgency' | 'recent' | 'name';
type StatusFilter = 'any' | 'warning' | 'expired';
type CategoryFilter = 'all' | IngredientCategoryKey;

const STORAGE_TIPS = [
  '대파는 뿌리를 살짝 남겨 키친타월로 감싸 두면 일주일이 넘게 갑니다.',
  '두부는 개봉 후 물을 갈아주며 밀폐 용기에 담아 두면 이틀이 더 버팁니다.',
  '버섯은 씻지 말고 종이봉투에 넣어 두면 수분이 적어 오래갑니다.',
  '달걀은 뾰족한 쪽을 아래로 두면 노른자가 덜 흔들려 오래 보관됩니다.',
  '감자와 양파는 서로 멀리 두세요. 함께 두면 싹이 빨리 납니다.',
  '남은 밥은 한 공기씩 눌러 담아 냉동하면 갓 지은 밥처럼 데워 먹을 수 있어요.',
];

export const KitchenHome: React.FC<KitchenHomeProps> = ({
  ingredients,
  cartItems,
  loading,
  userName,
  generatingRecipes,
  onAskRecipes,
  onOpenAdd,
  onAdjustQuantity,
  onConsume,
  onDelete,
  onAddToCart,
  onCleanExpired,
  onSaveExpiry,
}) => {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('urgency');
  const [status, setStatus] = useState<StatusFilter>('any');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [expiryTarget, setExpiryTarget] = useState<ParsedIngredient | null>(null);

  const decorated = useMemo(
    () =>
      ingredients.map((item) => ({
        item,
        freshness: calculateIngredientFreshness(item),
        categoryKey: getIngredientCategoryKey(item.name, {
          frozen: isNoExpiryStorage(item.expiryDate),
          sideDish: item.itemType === 'side_dish',
        }),
      })),
    [ingredients]
  );

  const expired = decorated.filter((d) => d.freshness.status === 'expired');
  const warning = decorated.filter((d) => d.freshness.status === 'warning');

  /** 카테고리별 품목 수 (칩 배지용) */
  const categoryCounts = useMemo(() => {
    const counts = {} as Record<IngredientCategoryKey, number>;
    for (const key of CATEGORY_ORDER) counts[key] = 0;
    for (const d of decorated) counts[d.categoryKey] += 1;
    return counts;
  }, [decorated]);

  const matched = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return decorated.filter(({ item, freshness }) => {
      if (keyword && !item.name.toLowerCase().includes(keyword)) return false;
      if (status === 'warning') return freshness.status === 'warning';
      if (status === 'expired') return freshness.status === 'expired';
      return true;
    });
  }, [decorated, search, status]);

  /** 카테고리별 그룹 (전체 보기에서 섹션으로) */
  const groups = useMemo(() => {
    const sortItems = (list: typeof decorated) =>
      [...list].sort((a, b) => {
        if (sortKey === 'name') return a.item.name.localeCompare(b.item.name, 'ko');
        if (sortKey === 'recent') {
          return (b.item.createdAt || '').localeCompare(a.item.createdAt || '');
        }
        // 임박순: 기한 지남 -> D-day 오름차순
        const rank = (s: string) => (s === 'expired' ? 0 : s === 'warning' ? 1 : 2);
        const diff = rank(a.freshness.status) - rank(b.freshness.status);
        if (diff !== 0) return diff;
        return a.freshness.label.localeCompare(b.freshness.label, 'ko', { numeric: true });
      });

    const visible = category === 'all' ? matched : matched.filter((d) => d.categoryKey === category);
    const keys = category === 'all' ? CATEGORY_ORDER : [category];

    return keys
      .map((key) => ({
        key,
        label: CATEGORY_LABEL[key],
        icon: CATEGORY_ICON[key],
        items: sortItems(visible.filter((d) => d.categoryKey === key)),
      }))
      .filter((g) => g.items.length > 0);
  }, [matched, category, sortKey]);

  const visibleCount = useMemo(() => groups.reduce((sum, g) => sum + g.items.length, 0), [groups]);

  const cartNames = useMemo(
    () => new Set(cartItems.map((c) => c.item.replace(/\s+/g, '').toLowerCase())),
    [cartItems]
  );

  const today = new Date();
  const dateLabel = `${today.getMonth() + 1}월 ${today.getDate()}일 ${['일', '월', '화', '수', '목', '금', '토'][today.getDay()]}요일`;

  const expiredCount = expired.length;
  const warningCount = warning.length;

  const headline =
    ingredients.length === 0
      ? '냉장고를 먼저 채워볼까요?'
      : expiredCount > 0
      ? `기한 지난 재료 ${expiredCount}개, 오늘 정리해요`
      : warningCount > 0
      ? `임박 재료 ${warningCount}개로 한 끼 어때요?`
      : '오늘 냉장고는 아주 든든해요';

  const subline =
    ingredients.length === 0
      ? '사진 한 장이나 짧은 메모면 AI가 알아서 정리해 드려요.'
      : '임박한 재료부터 쓰는 레시피를 AI가 골라드려요.';

  const tip = STORAGE_TIPS[(today.getDate() + today.getMonth()) % STORAGE_TIPS.length];

  const renderGrid = (list: typeof decorated) => (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
      {list.map(({ item }) => (
        <IngredientCard
          key={item.id}
          item={item}
          cartHas={cartNames.has(item.name.replace(/\s+/g, '').toLowerCase())}
          onAdjust={onAdjustQuantity}
          onConsume={onConsume}
          onDelete={onDelete}
          onAddToCart={onAddToCart}
          onEditExpiry={setExpiryTarget}
        />
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* 상단 요약 + 레시피 CTA */}
      <section className="relative overflow-hidden rounded-[22px] border border-[#E4DCCF] bg-gradient-to-br from-[#235F50] via-[#1F6F5C] to-[#2A8A72] p-5 text-white shadow-[0_18px_36px_-24px_rgba(31,111,92,0.75)]">
        <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-12 -left-6 h-28 w-28 rounded-full bg-white/5" />
        <p className="text-[11px] font-bold tracking-wide text-white/70">
          {dateLabel} · {userName}님의 주방
        </p>
        <h1 className="mt-1.5 text-[19px] font-black leading-snug sm:text-[22px]">{headline}</h1>
        <p className="mt-1 text-[12px] leading-relaxed text-white/80">{subline}</p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-white/12 px-2.5 py-2">
            <p className="text-[10px] font-bold text-white/70">임박</p>
            <p className="text-[16px] font-black leading-tight">{warningCount}</p>
          </div>
          <div className="rounded-xl bg-white/12 px-2.5 py-2">
            <p className="text-[10px] font-bold text-white/70">기한 지남</p>
            <p className="text-[16px] font-black leading-tight">{expiredCount}</p>
          </div>
          <div className="rounded-xl bg-white/12 px-2.5 py-2">
            <p className="text-[10px] font-bold text-white/70">전체</p>
            <p className="text-[16px] font-black leading-tight">{ingredients.length}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onAskRecipes}
          disabled={ingredients.length === 0 || generatingRecipes}
          className="cm-btn mt-3.5 h-11 w-full bg-white text-[13.5px] font-extrabold text-[#1F6F5C] shadow-sm disabled:bg-white/70"
        >
          <ChefHat className="h-4 w-4" />
          {generatingRecipes ? 'AI가 레시피를 고르는 중...' : '오늘 뭐 먹지? AI 레시피 추천'}
        </button>
      </section>

      {/* 기한 지난 재료 정리 */}
      {expiredCount > 0 && (
        <div className="flex items-center gap-3 rounded-2xl border border-[#F7D3C8] bg-[#FDEDE7] px-3.5 py-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/70 text-[14px]">
            🥲
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-extrabold text-[#B8462A]">
              기한이 지난 재료가 {expiredCount}개 있어요
            </p>
            <p className="truncate text-[11px] text-[#B8462A]/75">
              {expired.slice(0, 3).map((d) => d.item.name).join(', ')}
              {expiredCount > 3 ? ' 외' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onCleanExpired}
            className="cm-btn h-8 shrink-0 border border-[#E9B9A9] bg-white px-2.5 text-[11.5px] font-bold text-[#B8462A]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            정리
          </button>
        </div>
      )}

      {/* 식재료 카드 그리드 */}
      <section>
        <div className="flex items-center justify-between px-0.5">
          <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-[#2B2622]">
            <Refrigerator className="h-4 w-4 text-[#1F6F5C]" />
            내 냉장고
            <span className="text-[11px] font-bold text-[#B4AA9D]">{ingredients.length}</span>
          </h2>
          <button
            type="button"
            onClick={onOpenAdd}
            className="cm-btn h-8 px-2.5 text-[11.5px] font-bold text-[#1F6F5C] hover:bg-[#E8F2ED]"
          >
            <Plus className="h-3.5 w-3.5" />
            재료 추가
          </button>
        </div>

        <div className="mt-2 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#B4AA9D]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="식재료 검색"
              className="cm-input !py-2.5 !pl-9 text-[12.5px]"
            />
          </div>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="cm-input !w-auto !py-2.5 text-[12px] font-semibold"
            aria-label="정렬"
          >
            <option value="urgency">임박순</option>
            <option value="recent">최근 등록순</option>
            <option value="name">이름순</option>
          </select>
        </div>

        {/* 카테고리 필터 칩 */}
        <div className="no-scrollbar -mx-0.5 mt-2.5 flex gap-1.5 overflow-x-auto px-0.5 pb-1">
          <button
            type="button"
            className="cm-chip shrink-0"
            data-active={category === 'all'}
            onClick={() => setCategory('all')}
          >
            전체
            <span className="text-[10px] font-bold opacity-60">{ingredients.length}</span>
          </button>
          {INGREDIENT_CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              className="cm-chip shrink-0"
              data-active={category === c.key}
              onClick={() => setCategory(category === c.key ? 'all' : c.key)}
            >
              <span className="text-[11px] leading-none">{c.icon}</span>
              {c.short}
              <span className="text-[10px] font-bold opacity-60">{categoryCounts[c.key]}</span>
            </button>
          ))}
        </div>

        {/* 상태 필터 (임박 · 기한 지남) */}
        {(warningCount > 0 || expiredCount > 0) && (
          <div className="no-scrollbar mt-1 flex gap-1.5 overflow-x-auto pb-0.5">
            {warningCount > 0 && (
              <button
                type="button"
                className="cm-chip shrink-0 !text-[10.5px]"
                data-active={status === 'warning'}
                onClick={() => setStatus(status === 'warning' ? 'any' : 'warning')}
                title="임박 재료만 보기"
              >
                ⏰ 임박 {warningCount}
              </button>
            )}
            {expiredCount > 0 && (
              <button
                type="button"
                className="cm-chip shrink-0 !text-[10.5px]"
                data-active={status === 'expired'}
                onClick={() => setStatus(status === 'expired' ? 'any' : 'expired')}
                title="기한 지난 재료만 보기"
              >
                🥲 기한 지남 {expiredCount}
              </button>
            )}
            {status !== 'any' && (
              <button
                type="button"
                className="cm-chip shrink-0 !text-[10.5px]"
                onClick={() => setStatus('any')}
                title="상태 필터 해제"
              >
                필터 해제 ✕
              </button>
            )}
          </div>
        )}

        <div className="mt-3">
          {loading ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="cm-card h-[142px] animate-pulse bg-white/70" />
              ))}
            </div>
          ) : ingredients.length === 0 ? (
            <div className="cm-card px-5 py-9 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF6EF] text-[26px]">
                🧺
              </div>
              <p className="mt-3 text-[14px] font-extrabold text-[#2B2622]">냉장고가 비어 있어요</p>
              <p className="mt-1 text-[12px] leading-relaxed text-[#8B8176]">
                영수증 사진 한 장, 또는 "삼겹살 300g, 대파 한 단" 한 줄이면
                <br />
                AI가 알아서 정리해 드려요.
              </p>
              <button
                type="button"
                onClick={onOpenAdd}
                className="cm-btn cm-primary mt-4 h-10 w-full max-w-[240px] text-[13px]"
              >
                <Plus className="h-4 w-4" />
                재료 추가하기
              </button>
            </div>
          ) : visibleCount === 0 ? (
            <div className="cm-card px-5 py-8 text-center text-[12.5px] text-[#8B8176]">
              조건에 맞는 재료가 없어요.
            </div>
          ) : category === 'all' ? (
            <div className="space-y-4">
              {groups.map((g) => (
                <div key={g.key}>
                  <div className="mb-1.5 flex items-center justify-between px-0.5">
                    <h3 className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-[#2B2622]">
                      <span className="text-[13px] leading-none" aria-hidden>
                        {g.icon}
                      </span>
                      {g.label}
                      <span className="text-[10.5px] font-bold text-[#B4AA9D]">{g.items.length}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setCategory(g.key)}
                      className="flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[10.5px] font-bold text-[#1F6F5C] hover:bg-[#E8F2ED]"
                    >
                      모아보기
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>
                  {renderGrid(g.items)}
                </div>
              ))}
            </div>
          ) : (
            <div>
              <div className="mb-1.5 flex items-center justify-between px-0.5">
                <h3 className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-[#2B2622]">
                  <span className="text-[13px] leading-none" aria-hidden>
                    {groups[0]?.icon}
                  </span>
                  {groups[0]?.label}
                  <span className="text-[10.5px] font-bold text-[#B4AA9D]">{visibleCount}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setCategory('all')}
                  className="flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[10.5px] font-bold text-[#1F6F5C] hover:bg-[#E8F2ED]"
                >
                  전체 보기
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
              {renderGrid(groups[0].items)}
            </div>
          )}
        </div>
      </section>

      {/* 보관 팁 */}
      <section className="cm-card flex items-start gap-3 px-4 py-3.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FDF3DC] text-[#B67A0C]">
          <Sparkle className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-[#B67A0C]">오늘의 보관 팁</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-[#5A5249]">{tip}</p>
        </div>
      </section>

      <p className="flex items-center justify-center gap-1 pb-1 text-[10.5px] text-[#B4AA9D]">
        <Sparkles className="h-3 w-3" />
        냉장고를 부탁해 · CookMaster
      </p>

      <ExpiryEditSheet
        item={expiryTarget}
        onClose={() => setExpiryTarget(null)}
        onSave={onSaveExpiry}
      />
    </div>
  );
};
