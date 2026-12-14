import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChefHat,
  LayoutGrid,
  List,
  Minus,
  Pencil,
  Plus,
  Refrigerator,
  Search,
  ShoppingBasket,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ParsedIngredient, ShoppingListItem } from '../types/fridge';
import { calculateIngredientFreshness } from '../utils/recipeLogic';
import {
  CATEGORY_ICON,
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  INGREDIENT_CATEGORIES,
  IngredientCategoryKey,
  getIngredientCategoryKey,
  getRecognizableIcon,
  isNoExpiryStorage,
} from '../utils/ingredientIcons';
import { changeQuantity } from '../utils/quantity';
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
type ViewMode = 'grid' | 'list';

/** 한 섹션에서 기본으로 보여 주는 카드 수 */
const COLLAPSED_COUNT = 3;

/** '계란'으로 '달걀'도 찾는다 — 흔한 동의어만 짧게 둔다 */
const SEARCH_ALIASES: Record<string, string[]> = {
  계란: ['달걀', '란'],
  달걀: ['계란', '란'],
  대파: ['파', '쪽파'],
  파: ['대파', '쪽파'],
  양파: ['어니언'],
  두부: ['순두부', '연두부'],
  김치: ['묵은지', '배추김치'],
  묵은지: ['김치'],
  밥: ['쌀밥', '현미밥'],
  오이: ['가시오이'],
  마늘: ['다진마늘'],
  소고기: ['쇠고기', '한우'],
  쇠고기: ['소고기'],
  닭고기: ['닭다리살', '닭가슴살'],
  우유: ['저지방우유'],
  고추: ['청양고추', '홍고추'],
};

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
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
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
    const raw = search.trim().toLowerCase();
    if (!raw) {
      return decorated.filter(({ freshness }) => {
        if (status === 'warning') return freshness.status === 'warning';
        if (status === 'expired') return freshness.status === 'expired';
        return true;
      });
    }
    const keywords = new Set<string>([raw]);
    for (const [key, aliases] of Object.entries(SEARCH_ALIASES)) {
      if (raw.includes(key)) {
        keywords.add(key);
        aliases.forEach((alias) => keywords.add(alias));
      }
      if (aliases.some((alias) => raw.includes(alias))) {
        keywords.add(key);
      }
    }
    return decorated.filter(({ item, freshness }) => {
      const name = item.name.toLowerCase().replace(/\s+/g, '');
      const hit = Array.from(keywords).some((k) => name.includes(k.replace(/\s+/g, '')));
      if (!hit) return false;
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

  const headline = loading
    ? '냉장고를 불러오고 있어요'
    : ingredients.length === 0
    ? '냉장고를 먼저 채워볼까요?'
    : expiredCount > 0
    ? `기한 지난 재료 ${expiredCount}개, 오늘 정리해요`
    : warningCount > 0
    ? `임박 재료 ${warningCount}개로 한 끼 어때요?`
    : '오늘 냉장고는 아주 든든해요';

  const subline = loading
    ? '저장된 재료와 소비기한을 확인하고 있어요.'
    : ingredients.length === 0
    ? '사진 한 장이나 짧은 메모면 AI가 알아서 정리해 드려요.'
    : '임박한 재료부터 쓰는 레시피를 AI가 골라드려요.';

  /** 필터나 검색이 걸리면 접힘을 풀고 전부 보여 준다 */
  const forceExpanded = status !== 'any' || search.trim().length > 0;

  const renderCardGrid = (list: typeof decorated) => (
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

  const renderList = (list: typeof decorated) => (
    <div className="overflow-hidden rounded-2xl border border-[#ECE2D4] bg-white">
      {list.map(({ item, freshness }, index) => {
        const icon = getRecognizableIcon(item.name);
        const expiredRow = freshness.status === 'expired';
        const warnRow = freshness.status === 'warning';
        return (
          <div
            key={item.id}
            className={`flex items-center gap-2.5 px-3 py-2.5 ${
              index > 0 ? 'border-t border-[#F3ECE2]' : ''
            }`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FAF6EF] text-[16px]">
              {icon.recognized && icon.icon ? icon.icon : item.name.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-extrabold leading-tight text-[#2B2622]">
                {item.name}
              </p>
              <button
                type="button"
                onClick={() => setExpiryTarget(item)}
                className={`mt-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 text-[12px] font-bold ${
                  expiredRow
                    ? 'text-[#C24A28]'
                    : warnRow
                    ? 'text-[#B67A0C]'
                    : 'text-[#1F6F5C]'
                }`}
              >
                {freshness.label}
                <Pencil className="h-2.5 w-2.5 opacity-60" />
              </button>
            </div>
            <span className="shrink-0 whitespace-nowrap text-[12px] font-bold text-[#6B6157]">
              {item.quantity || '1개'}
            </span>
            <div className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => {
                  const { depleted } = changeQuantity(item.quantity, -1);
                  if (depleted) onConsume(item);
                  else onAdjustQuantity(item, -1);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-l-xl border border-[#ECE2D4] bg-white text-[#8B8176]"
                aria-label={`${item.name} 수량 줄이기`}
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onAdjustQuantity(item, 1)}
                className="flex h-8 w-8 items-center justify-center rounded-r-xl border border-l-0 border-[#ECE2D4] bg-white text-[#8B8176]"
                aria-label={`${item.name} 수량 늘리기`}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onAddToCart(item.name)}
              className="ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#ECE2D4] bg-white text-[#8B8176]"
              aria-label={`${item.name} 장바구니에 담기`}
            >
              <ShoppingBasket className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onConsume(item)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#ECE2D4] bg-white text-[#8B8176]"
              aria-label={`${item.name} 다 씀`}
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(item)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#C3B8AA]"
              aria-label={`${item.name} 삭제`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );

  const renderItems = (list: typeof decorated) =>
    viewMode === 'list' ? renderList(list) : renderCardGrid(list);

  return (
    <div className="space-y-4">
      {/* 상단 요약 + 레시피 CTA */}
      <section className="relative overflow-hidden rounded-[22px] border border-[#E4DCCF] bg-gradient-to-br from-[#235F50] via-[#1F6F5C] to-[#2A8A72] p-4 text-white shadow-[0_18px_36px_-24px_rgba(31,111,92,0.75)]">
        <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-12 -left-6 h-28 w-28 rounded-full bg-white/5" />
        <p className="text-[12px] font-bold tracking-wide text-white/70">
          {dateLabel} · {userName}님의 주방
        </p>
        <h1 className="mt-1 text-[19px] font-black leading-snug sm:text-[22px]">{headline}</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-white/80">{subline}</p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setStatus(status === 'warning' ? 'any' : 'warning')}
            disabled={loading}
            className={`rounded-xl px-2.5 py-1.5 text-left transition-all ${
              status === 'warning' ? 'bg-white/25 ring-1 ring-white/40' : 'bg-white/12'
            }`}
            title="임박 재료만 보기"
          >
            <span className="block text-[12px] font-bold text-white/75">임박</span>
            <span
              className={`block text-[17px] font-black leading-tight ${loading ? 'animate-pulse opacity-70' : ''}`}
            >
              {loading ? '—' : warningCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setStatus(status === 'expired' ? 'any' : 'expired')}
            disabled={loading}
            className={`rounded-xl px-2.5 py-1.5 text-left transition-all ${
              status === 'expired' ? 'bg-white/25 ring-1 ring-white/40' : 'bg-white/12'
            }`}
            title="기한 지난 재료만 보기"
          >
            <span className="block text-[12px] font-bold text-white/75">기한 지남</span>
            <span
              className={`block text-[17px] font-black leading-tight ${loading ? 'animate-pulse opacity-70' : ''}`}
            >
              {loading ? '—' : expiredCount}
            </span>
          </button>
          <div className="rounded-xl bg-white/12 px-2.5 py-1.5">
            <p className="text-[12px] font-bold text-white/75">전체</p>
            <p
              className={`text-[17px] font-black leading-tight ${loading ? 'animate-pulse opacity-70' : ''}`}
            >
              {loading ? '—' : ingredients.length}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onAskRecipes}
          disabled={loading || ingredients.length === 0 || generatingRecipes}
          className="cm-btn mt-3 h-11 w-full bg-white text-[13.5px] font-extrabold text-[#1F6F5C] shadow-sm disabled:bg-white/70"
        >
          <ChefHat className="h-4 w-4" />
          {generatingRecipes ? 'AI가 레시피를 고르는 중...' : '오늘 뭐 먹지? AI 레시피 추천'}
        </button>
      </section>

      {/* 식재료 카드 그리드 */}
      <section>
        <div className="flex items-center justify-between px-0.5">
          <h2 className="flex items-center gap-1.5 text-[15px] font-extrabold text-[#2B2622]">
            <Refrigerator className="h-4 w-4 text-[#1F6F5C]" />
            내 냉장고
            <span className={`text-[12px] font-bold text-[#B4AA9D] ${loading ? 'animate-pulse' : ''}`}>
              {loading ? '—' : ingredients.length}
            </span>
          </h2>
          <button
            type="button"
            onClick={onOpenAdd}
            className="cm-btn h-8 px-2.5 text-[12px] font-bold text-[#1F6F5C] hover:bg-[#E8F2ED]"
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
              className="cm-input !py-2.5 !pl-9 text-[13px]"
            />
          </div>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="cm-input !w-auto !py-2.5 text-[12.5px] font-semibold"
            aria-label="정렬"
          >
            <option value="urgency">임박순</option>
            <option value="recent">최근 등록순</option>
            <option value="name">이름순</option>
          </select>
          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'grid' ? 'list' : 'grid')}
            className="cm-btn h-[42px] w-[42px] shrink-0 border border-[#ECE2D4] bg-white text-[#1F6F5C]"
            aria-label={viewMode === 'grid' ? '리스트로 보기' : '카드로 보기'}
            title={viewMode === 'grid' ? '리스트로 보기' : '카드로 보기'}
          >
            {viewMode === 'grid' ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
          </button>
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
            <span className="text-[12px] font-bold opacity-60">{loading ? '—' : ingredients.length}</span>
          </button>
          {INGREDIENT_CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              className="cm-chip shrink-0"
              data-active={category === c.key}
              onClick={() => setCategory(category === c.key ? 'all' : c.key)}
            >
              <span className="text-[12px] leading-none">{c.icon}</span>
              {c.short}
              <span className="text-[12px] font-bold opacity-60">{loading ? '—' : categoryCounts[c.key]}</span>
            </button>
          ))}
        </div>

        {/* 상태 필터 (임박 · 기한 지남) */}
        {(warningCount > 0 || expiredCount > 0) && (
          <div className="no-scrollbar mt-1 flex gap-1.5 overflow-x-auto pb-0.5">
            {warningCount > 0 && (
              <button
                type="button"
                className="cm-chip shrink-0 text-[12px]"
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
                className="cm-chip shrink-0 text-[12px]"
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
                className="cm-chip shrink-0 text-[12px]"
                onClick={() => setStatus('any')}
                title="상태 필터 해제"
              >
                필터 해제 ✕
              </button>
            )}
            {status === 'expired' && expiredCount > 0 && (
              <button
                type="button"
                onClick={onCleanExpired}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#E2603C] px-3 py-[6px] text-[12px] font-bold text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                기한 지난 {expiredCount}개 정리
              </button>
            )}
          </div>
        )}

        <div className="mt-3 pb-[120px]">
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
              <p className="mt-3 text-[15px] font-extrabold text-[#2B2622]">냉장고가 비어 있어요</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[#8B8176]">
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
              {groups.map((g) => {
                const isOpen = forceExpanded || !!expanded[g.key] || g.items.length <= COLLAPSED_COUNT;
                const shown = isOpen ? g.items : g.items.slice(0, COLLAPSED_COUNT);
                const hiddenCount = g.items.length - shown.length;
                return (
                  <div key={g.key}>
                    <div className="mb-1.5 flex items-center justify-between px-0.5">
                      <h3 className="flex items-center gap-1.5 text-[13.5px] font-extrabold text-[#2B2622]">
                        <span className="text-[13px] leading-none" aria-hidden>
                          {g.icon}
                        </span>
                        {g.label}
                        <span className="text-[12px] font-bold text-[#B4AA9D]">{g.items.length}</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => setCategory(g.key)}
                        className="flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[12px] font-bold text-[#1F6F5C] hover:bg-[#E8F2ED]"
                      >
                        모아보기
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    </div>
                    {renderItems(shown)}
                    {g.items.length > COLLAPSED_COUNT && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [g.key]: !prev[g.key] }))
                        }
                        className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-xl border border-[#ECE2D4] bg-white py-2 text-[12px] font-bold text-[#1F6F5C]"
                      >
                        {isOpen ? (
                          <>
                            접기 <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            {hiddenCount}개 더 보기 <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div>
              <div className="mb-1.5 flex items-center justify-between px-0.5">
                <h3 className="flex items-center gap-1.5 text-[13.5px] font-extrabold text-[#2B2622]">
                  <span className="text-[13px] leading-none" aria-hidden>
                    {groups[0]?.icon}
                  </span>
                  {groups[0]?.label}
                  <span className="text-[12px] font-bold text-[#B4AA9D]">{visibleCount}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setCategory('all')}
                  className="flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[12px] font-bold text-[#1F6F5C] hover:bg-[#E8F2ED]"
                >
                  전체 보기
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
              {renderItems(groups[0].items)}
            </div>
          )}
        </div>
      </section>

      <p className="flex items-center justify-center gap-1 pb-1 text-[12px] text-[#B4AA9D]">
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
