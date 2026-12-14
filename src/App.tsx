import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  ChefHat,
  LogIn,
  Plus,
  Refrigerator,
  ShoppingBasket,
  Star,
  WifiOff,
  X,
} from 'lucide-react';
import { KitchenHome } from './components/KitchenHome';
import { AddIngredientSheet } from './components/AddIngredientSheet';
import { RecipesView, RecipesBundle } from './components/RecipesView';
import { CartView } from './components/CartView';
import { AuthPanel } from './components/AuthPanel';
import { ConfirmDialog, Toast } from './components/Sheet';
import { CookingGuideModal } from './components/CookingGuideModal';
import { ConsumeConfirmSheet } from './components/ConsumeConfirmSheet';
import { NotificationSettingsModal } from './components/NotificationSettingsModal';
import {
  FavoriteRecipe,
  ParsedIngredient,
  ShoppingListItem,
} from './types/fridge';
import {
  normalizeFridgeResponse,
  calculateIngredientFreshness,
  calculateDDay,
  extractQuantityFromName,
} from './utils/recipeLogic';
import { addDaysToDate, estimateShelfLifeDaysWithDefault } from './utils/shelfLife';
import { buildLocalRecipes, parseMemoLocally } from './utils/localRecipes';
import { changeQuantity } from './utils/quantity';
import {
  displayNameOf,
  getActiveSimpleUser,
  hydrateStoredUser,
  logoutSimpleUser,
  SimpleUser,
} from './lib/simpleAuth';
import {
  testFirestoreConnection,
  resumeFirestoreNetwork,
  getCurrentUserId,
  subscribeToIngredients,
  addIngredientToFirestore,
  updateIngredientInFirestore,
  deleteIngredientFromFirestore,
  batchAddIngredientsToFirestore,
  subscribeToFavoriteRecipes,
  addFavoriteRecipeToFirestore,
  deleteFavoriteRecipeFromFirestore,
  subscribeToCartItems,
  addCartItemToFirestore,
  updateCartItemInFirestore,
  deleteCartItemFromFirestore,
} from './lib/ingredientsService';
import {
  saveLatestRecommendation,
  subscribeToLatestRecommendation,
} from './lib/recommendationService';
import { NotificationSettings, DEFAULT_NOTIFICATION_SETTINGS } from './types/notification';
import {
  fetchNotificationSettings,
  persistNotificationSettings,
  evaluateScheduledAlarm,
  sendBrowserPushNotification,
} from './lib/notificationService';

type NavTab = 'home' | 'recipes' | 'cart';

type PendingAction =
  | { kind: 'consume'; item: ParsedIngredient }
  | { kind: 'delete'; item: ParsedIngredient }
  | { kind: 'clean'; items: ParsedIngredient[] }
  | { kind: 'logout' }
  | null;

export default function App() {
  const [tab, setTab] = useState<NavTab>('home');
  const initialUser = useMemo(() => getActiveSimpleUser(), []);
  const [currentUser, setCurrentUser] = useState<SimpleUser | null>(initialUser);
  const [currentUserId, setCurrentUserId] = useState<string>(
    () => initialUser?.uid || getCurrentUserId()
  );

  const [ingredients, setIngredients] = useState<ParsedIngredient[]>([]);
  const [ingredientsLoaded, setIngredientsLoaded] = useState(false);
  const [ingredientsLoadFailed, setIngredientsLoadFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const autoRetryUsedRef = React.useRef(false);
  const [cartItems, setCartItems] = useState<ShoppingListItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteRecipe[]>([]);

  const [recipes, setRecipes] = useState<RecipesBundle | null>(null);
  const [generating, setGenerating] = useState(false);
  /** 저장된 마지막 추천을 불러오는 중인지 (레시피 탭에서 빈 화면 대신 안내를 보여 준다) */
  const [restoringRecommendation, setRestoringRecommendation] = useState(true);
  /** 지금 화면에 띄운 추천을 만든 시각 — 늦게 도착한 옛 결과가 새 추천을 덮지 않게 한다 */
  const recommendationSavedAtRef = React.useRef<string>('');
  /** 화면에 띄운 추천의 생성 시각·재료 수 (카드 위 '저장됨' 안내에 쓴다) */
  const [recommendationSavedAt, setRecommendationSavedAt] = useState<string | null>(null);
  const [recommendationIngredientCount, setRecommendationIngredientCount] = useState(0);
  /** 사용자가 입력해 지금 화면에 띄워 둔 '먹고 싶은 음식' */
  const [desiredDish, setDesiredDish] = useState('');
  /**
   * 세션 난수 — 새로고침·새 세션마다 새 값으로 시작해 '처음 추천'도 매번 다른 메뉴가 나온다.
   * 서버 폴백은 (variation, seed) 조합으로 레시피를 고르므로 두 값 모두 흩뜨려 준다.
   */
  const sessionSeedRef = React.useRef(Math.floor(Math.random() * 1_000_000));
  /** 추천을 돌릴 때마다 1씩 늘려 밀키트·곁들임 조합을 돌려 보여 준다 */
  const pairingTurnRef = React.useRef(Math.floor(Math.random() * 97));
  /** '다시 추천'을 누를 때마다 1씩 올라가며, 서버·로컬 폴백의 레시피 후보를 돌린다 */
  const variationRef = React.useRef(
    (() => {
      const stored = Number(window.localStorage.getItem('cookmaster.recommendTurn') || '0');
      const carried = Number.isFinite(stored) ? Math.abs(Math.trunc(stored)) : 0;
      return carried + Math.floor(Math.random() * 23);
    })()
  );
  /** 최근에 보여 준 레시피 제목 — 새로고침해도 남아 같은 조합이 또 나오지 않게 서버에 넘긴다 */
  const seenTitlesRef = React.useRef<string[]>((() => {
    try {
      const raw = window.localStorage.getItem('cookmaster.recentRecipeTitles');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
    } catch {
      return [];
    }
  })());

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addPrefill, setAddPrefill] = useState<string>('');
  const [cartPrefill, setCartPrefill] = useState<ShoppingListItem | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [cookingRecipe, setCookingRecipe] = useState<{
    title: string;
    steps: string[];
    ingredients: string[];
  } | null>(null);
  /** 조리 후 '쓴 재료 정리' 시트 대상 */
  const [consumeDraft, setConsumeDraft] = useState<{
    title: string;
    items: ParsedIngredient[];
  } | null>(null);
  /** Firestore 실시간 구독이 끊겼을 때 상단에 보여 주는 안내 */
  const [connectionIssue, setConnectionIssue] = useState(false);

  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [alarmBanner, setAlarmBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /** 토스트의 되돌리기 버튼이 실행할 동작 */
  const [toastAction, setToastAction] = useState<{ run: () => void } | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const showToast = useCallback((message: string, action?: () => void) => {
    setToast(null);
    setToastAction(action ? { run: action } : null);
    setTimeout(() => setToast(message), 10);
  }, []);

  /* ---------- 로그인 상태 ---------- */
  useEffect(() => {
    testFirestoreConnection();
    const stored = getActiveSimpleUser();
    if (stored) {
      hydrateStoredUser(stored).then((fixed) => {
        if (fixed.displayName !== stored.displayName) setCurrentUser(fixed);
      });
    }
  }, []);

  const handleRetryIngredients = useCallback(async () => {
    setIngredientsLoadFailed(false);
    setConnectionIssue(false);
    try {
      await resumeFirestoreNetwork();
    } catch (err) {
      console.warn('Firestore network resume notice:', err);
    }
    setRefreshKey((k) => k + 1);
  }, []);

  /* ---------- 실시간 구독 ---------- */
  useEffect(() => {
    let receivedSnapshot = false;
    setIngredientsLoaded(false);
    setIngredientsLoadFailed(false);

    const watchdog = window.setTimeout(() => {
      if (receivedSnapshot) return;
      setIngredientsLoaded(true);
      setIngredientsLoadFailed(true);
    }, 8000);

    const unsubscribe = subscribeToIngredients(
      currentUserId,
      (items) => {
        receivedSnapshot = true;
        window.clearTimeout(watchdog);
        setIngredients(items);
        setIngredientsLoaded(true);
        setIngredientsLoadFailed(false);
        setConnectionIssue(false);
        autoRetryUsedRef.current = false;
      },
      (err) => {
        console.warn('Ingredients subscription notice:', err);
        receivedSnapshot = true;
        window.clearTimeout(watchdog);
        setIngredientsLoaded(true);
        setIngredientsLoadFailed(true);
        setConnectionIssue(true);
      }
    );
    return () => {
      window.clearTimeout(watchdog);
      unsubscribe();
    };
  }, [currentUserId, refreshKey]);

  /* 실패 상태에서 화면에 돌아오거나 온라인 복귀 시 1회 자동 재시도 */
  useEffect(() => {
    if (!ingredientsLoadFailed) return;
    const retryOnce = () => {
      if (autoRetryUsedRef.current) return;
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      autoRetryUsedRef.current = true;
      void handleRetryIngredients();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') retryOnce();
    };
    window.addEventListener('online', retryOnce);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', retryOnce);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ingredientsLoadFailed, handleRetryIngredients]);

  useEffect(() => {
    const unsubscribe = subscribeToCartItems(currentUserId, setCartItems, (err) => {
      console.warn('Cart subscription notice:', err);
      setConnectionIssue(true);
    });
    return () => unsubscribe();
  }, [currentUserId]);

  useEffect(() => {
    const unsubscribe = subscribeToFavoriteRecipes(currentUserId, setFavorites, (err) => {
      console.warn('Favorite subscription notice:', err);
      setConnectionIssue(true);
    });
    return () => unsubscribe();
  }, [currentUserId]);

  useEffect(() => {
    fetchNotificationSettings(currentUserId).then(setNotificationSettings);
  }, [currentUserId]);

  /* ---------- 알림 (탭이 열려 있을 때) ---------- */
  useEffect(() => {
    const check = () => {
      if (!notificationSettings.enabled || ingredients.length === 0) return;
      const result = evaluateScheduledAlarm(ingredients, notificationSettings);
      if (result.shouldTrigger && result.urgentItems.length > 0) {
        const names = result.urgentItems.slice(0, 3).map((i) => i.name).join(', ');
        const body = `'${names}' 등 ${result.urgentItems.length}개 재료의 소비기한이 임박했어요. 오늘 한 끼로 구출해볼까요?`;
        sendBrowserPushNotification('🚨 냉장고를 부탁해 · 소비기한 알림', { body });
        setAlarmBanner(body);
        const updated = { ...notificationSettings, lastNotifiedDate: new Date().toISOString().slice(0, 10) };
        setNotificationSettings(updated);
        persistNotificationSettings(updated);
      }
    };
    check();
    const timer = setInterval(check, 30000);
    return () => clearInterval(timer);
  }, [ingredients, notificationSettings]);

  /* ---------- 재료 ---------- */
  const handleSaveDirect = async (item: Omit<ParsedIngredient, 'id'>) => {
    await addIngredientToFirestore(item, currentUserId);
    if (cartPrefill) {
      try {
        await deleteCartItemFromFirestore(cartPrefill.id);
      } catch (e) {
        console.warn('Cart cleanup after fridge move failed:', e);
      }
      setCartPrefill(null);
    }
    showToast(`${item.name} 등록 완료`);
  };

  const handleSaveBatch = async (items: ParsedIngredient[]) => {
    await batchAddIngredientsToFirestore(items, currentUserId);
    showToast(`${items.length}개 재료를 냉장고에 담았어요`);
  };

  const handleAnalyze = async (text: string, imageBase64: string | null) => {
    const inventory = ingredients.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      expiryDate: i.expiryDate,
      itemType: i.itemType || 'ingredient',
      dateManageType: i.dateManageType,
      registeredDate: i.registeredDate,
      status: i.status,
    }));

    try {
      const response = await fetch('/api/analyze-fridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          imageBase64,
          mode: 'extract',
          currentIngredients: inventory.length > 0 ? inventory : undefined,
        }),
      });
      if (!response.ok) throw new Error(`API ${response.status}`);
      const json = await response.json();
      const normalized = normalizeFridgeResponse(json?.data || {});
      if (normalized.parsedIngredients.length > 0) {
        return { items: normalized.parsedIngredients };
      }
      throw new Error('no-items');
    } catch (err: any) {
      if (!text) {
        throw new Error('사진을 읽지 못했어요. 품목을 메모로 적어 다시 시도해 주세요.');
      }
      const local = parseMemoLocally(text);
      if (local.length > 0) {
        return {
          items: local,
          note: 'AI 서버 연결이 원활하지 않아 메모를 직접 읽어 정리했어요. 확인 후 등록해 주세요.',
        };
      }
      throw new Error('재료를 읽지 못했어요. 직접 입력으로 등록해 주세요.');
    }
  };

  const handleAdjustQuantity = async (item: ParsedIngredient, delta: number) => {
    const { quantity, depleted } = changeQuantity(item.quantity, delta);
    if (depleted) {
      setPendingAction({ kind: 'consume', item });
      return;
    }
    await updateIngredientInFirestore(item.id, { quantity });
  };

  /** 카드에서 보관기한(소비기한 / 냉동)을 바로 고칠 때 */
  const handleSaveExpiry = async (item: ParsedIngredient, expiryDate: string) => {
    const updates: Partial<ParsedIngredient> = {
      expiryDate,
      status: calculateDDay(expiryDate).status,
    };
    // 등록일 기준으로 보던 재료를 날짜로 고치면 유통기한 기준으로 전환한다.
    if (item.dateManageType === 'registered') updates.dateManageType = 'expiry';

    await updateIngredientInFirestore(item.id, updates);
    showToast(
      expiryDate.includes('냉동')
        ? `${item.name} 냉동 · 기한 없음으로 바꿨어요`
        : `${item.name} 보관기한을 ${expiryDate}로 바꿨어요`
    );
  };

  const handleAddToCart = async (name: string, reason = '냉장고에서 담음') => {
    const exists = cartItems.some(
      (c) => c.item.replace(/\s+/g, '') === name.replace(/\s+/g, '')
    );
    if (exists) {
      showToast('이미 장바구니에 있어요');
      return;
    }
    await addCartItemToFirestore(name, reason, currentUserId);
    showToast(`${name} 담았어요`);
  };

  const handleAddManyToCart = async (names: string[], reason: string) => {
    let added = 0;
    for (const raw of names) {
      const name = raw.trim();
      if (!name) continue;
      const exists = cartItems.some(
        (c) =>
          c.item.replace(/\s+/g, '').includes(name.replace(/\s+/g, '')) ||
          name.replace(/\s+/g, '').includes(c.item.replace(/\s+/g, ''))
      );
      if (exists) continue;
      await addCartItemToFirestore(name, reason, currentUserId);
      added += 1;
    }
    showToast(added > 0 ? `부족한 재료 ${added}개를 담았어요` : '이미 다 담겨 있어요');
  };

  /* ---------- 장바구니 → 냉장고 일괄 입고 ---------- */
  const handleMoveManyToFridge = async (targets: ShoppingListItem[]) => {
    if (targets.length === 0) return;
    const createdIds: string[] = [];
    const moved: ShoppingListItem[] = [];

    for (const target of targets) {
      const { cleanName, quantity } = extractQuantityFromName(target.item);
      const frozen = /냉동/.test(cleanName);
      const expiry = addDaysToDate(estimateShelfLifeDaysWithDefault(cleanName));
      try {
        const id = await addIngredientToFirestore(
          {
            name: cleanName,
            quantity,
            expiryDate: frozen ? '냉동' : expiry,
            status: frozen ? 'fresh' : calculateDDay(expiry).status,
            itemType: 'ingredient',
            dateManageType: frozen ? 'registered' : 'expiry',
          },
          currentUserId
        );
        createdIds.push(id);
        await deleteCartItemFromFirestore(target.id);
        moved.push(target);
      } catch (e) {
        console.warn('Bulk move to fridge failed:', target.item, e);
      }
    }

    if (moved.length === 0) {
      showToast('냉장고로 옮기지 못했어요');
      return;
    }
    showToast(`${moved.length}개를 냉장고에 넣었어요`, () => {
      void (async () => {
        for (const item of moved) {
          try {
            await addCartItemToFirestore(item.item, item.reason || '장보기', currentUserId);
          } catch (e) {
            console.warn('Undo cart restore failed:', e);
          }
        }
        for (const id of createdIds) {
          try {
            await deleteIngredientFromFirestore(id);
          } catch (e) {
            console.warn('Undo fridge remove failed:', e);
          }
        }
        showToast('되돌렸어요');
      })();
    });
  };

  /* ---------- 레시피 ---------- */
  /** 이번에 보여 준 레시피 제목을 기억해, 다음 '다시 추천'에서 같은 조합을 피한다 */
  const rememberRecipeTitles = React.useCallback((bundle: RecipesBundle) => {
    const titles = [
      bundle.urgentRecipe?.title,
      bundle.alternativeRecipe?.title,
      bundle.mealKitPair?.title,
    ].filter((t): t is string => typeof t === 'string' && t.length > 0);
    if (titles.length === 0) return;
    seenTitlesRef.current = Array.from(new Set([...seenTitlesRef.current, ...titles])).slice(-24);
    try {
      window.localStorage.setItem(
        'cookmaster.recentRecipeTitles',
        JSON.stringify(seenTitlesRef.current)
      );
    } catch {
      /* 저장 공간이 없으면 메모리 기록만 유지한다 */
    }
  }, []);

  /**
   * 계정에 저장된 마지막 추천을 불러와 화면에 올린다.
   * 새로고침·앱 재실행·다른 기기에서 열어도 빈 레시피 화면이 아니라 마지막 추천이 보인다.
   */
  useEffect(() => {
    let cancelled = false;
    setRestoringRecommendation(true);
    const unsubscribe = subscribeToLatestRecommendation(
      currentUserId,
      (saved) => {
        if (cancelled) return;
        setRestoringRecommendation(false);
        if (!saved || !saved.bundle) return;
        // 이 화면에서 방금 뽑은 추천보다 오래된 결과면 무시한다.
        if (saved.generatedAt && saved.generatedAt < recommendationSavedAtRef.current) return;
        recommendationSavedAtRef.current = saved.generatedAt || '';
        setRecipes(saved.bundle);
        setRecommendationSavedAt(saved.generatedAt || null);
        setRecommendationIngredientCount(saved.ingredientCount || 0);
        setDesiredDish(saved.desiredDish || '');
        rememberRecipeTitles(saved.bundle);
      },
      (err) => {
        if (cancelled) return;
        console.warn('Saved recommendation load failed:', err);
        setRestoringRecommendation(false);
      }
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [currentUserId, rememberRecipeTitles]);

  /**
   * 방금 뽑은 추천을 계정 문서에 저장(덮어쓰기)한다.
   * 저장이 늦거나 실패해도 화면에는 이미 추천이 떠 있으므로 조용히 넘어간다.
   */
  const persistRecommendation = (bundle: RecipesBundle, dish: string, ingredientCount: number) => {
    const generatedAt = new Date().toISOString();
    recommendationSavedAtRef.current = generatedAt;
    setRecommendationSavedAt(generatedAt);
    setRecommendationIngredientCount(ingredientCount);
    void saveLatestRecommendation(currentUserId, {
      bundle,
      desiredDish: dish,
      ingredientCount,
      generatedAt,
    }).catch((err) => console.warn('Recommendation save failed:', err));
  };

  /** '먹고 싶은 음식' 입력을 지우면 맞춤 레시피 카드도 함께 내린다 */
  const handleClearDesiredDish = () => {
    setDesiredDish('');
    setRecipes((prev) =>
      prev && prev.dishRecipe ? { ...prev, dishRecipe: null } : prev
    );
  };

  const handleGenerateRecipes = async (dish?: string) => {
    if (ingredients.length === 0) {
      showToast('먼저 냉장고에 재료를 넣어주세요');
      setTab('home');
      return;
    }
    const wantedDish = typeof dish === 'string' ? dish.trim() : '';
    setTab('recipes');
    setDesiredDish(wantedDish);
    setGenerating(true);
    pairingTurnRef.current += 1;
    const pairingOffset = pairingTurnRef.current;
    const variation = variationRef.current;
    variationRef.current += 1;
    const seed = Math.abs(
      sessionSeedRef.current + Math.trunc(Math.random() * 1_000_000)
    );
    try {
      window.localStorage.setItem('cookmaster.recommendTurn', String(variationRef.current));
    } catch {
      /* 저장 공간이 없으면 세션 값만 사용한다 */
    }
    const ingredientText = ingredients
      .map((i) => `${i.name} (${i.quantity || '1개'}, 유통기한: ${i.expiryDate})`)
      .join(', ');

    try {
      const response = await fetch('/api/analyze-fridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: ingredientText,
          desiredDish: wantedDish || undefined,
          pairingOffset,
          variation,
          seed,
          excludeTitles: seenTitlesRef.current.slice(-24),
          currentIngredients: ingredients.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            expiryDate: i.expiryDate,
            itemType: i.itemType || 'ingredient',
            dateManageType: i.dateManageType,
            registeredDate: i.registeredDate,
            status: i.status,
          })),
        }),
      });
      if (!response.ok) throw new Error(`API ${response.status}`);
      const json = await response.json();
      const normalized = normalizeFridgeResponse(json?.data || {});
      if (json?.data?.recipes) {
        setRecipes(normalized.recipes);
        rememberRecipeTitles(normalized.recipes);
        persistRecommendation(normalized.recipes, wantedDish, ingredients.length);
      } else {
        throw new Error('no-recipes');
      }
    } catch (err) {
      console.warn('AI recipe fallback:', err);
      const local = buildLocalRecipes(
        ingredients,
        wantedDish,
        pairingOffset,
        variation,
        seed,
        seenTitlesRef.current
      );
      setRecipes(local);
      rememberRecipeTitles(local);
      persistRecommendation(local, wantedDish, ingredients.length);
      showToast('AI 연결이 원활하지 않아 기본 레시피로 보여드려요');
    } finally {
      setGenerating(false);
    }
  };

  /* ---------- 즐겨찾기 ---------- */
  const handleToggleFavorite = async (
    recipe: Omit<FavoriteRecipe, 'id' | 'userId' | 'createdAt'>
  ) => {
    const existing = favorites.find((r) => r.title === recipe.title);
    try {
      if (existing) {
        await deleteFavoriteRecipeFromFirestore(existing.id);
        showToast('저장을 해제했어요');
      } else {
        await addFavoriteRecipeToFirestore(recipe, currentUserId);
        showToast('레시피를 저장했어요');
      }
    } catch (e) {
      console.warn('Favorite toggle failed:', e);
      showToast('저장에 실패했어요');
    }
  };

  const handleDeleteFavorite = async (id: string) => {
    try {
      await deleteFavoriteRecipeFromFirestore(id);
      showToast('저장한 레시피를 지웠어요');
    } catch (e) {
      console.warn('Favorite delete failed:', e);
    }
  };

  /* ---------- 조리 후 재료 차감 ---------- */
  const buildConsumeCandidates = (recipe: {
    title: string;
    ingredients: string[];
    steps: string[];
  }) => {
    const haystack = [...recipe.ingredients, ...recipe.steps].join(' ').replace(/\s+/g, '');
    return ingredients.filter((item) => {
      const name = item.name.replace(/\s+/g, '');
      if (name.length < 2) return false;
      return haystack.includes(name);
    });
  };

  const handleCookingClose = () => {
    const recipe = cookingRecipe;
    setCookingRecipe(null);
    if (!recipe) return;
    const candidates = buildConsumeCandidates(recipe);
    if (candidates.length > 0) setConsumeDraft({ title: recipe.title, items: candidates });
  };

  const undoConsume = async (snapshot: ParsedIngredient[]) => {
    for (const item of snapshot) {
      const stillThere = ingredients.some((i) => i.id === item.id);
      try {
        if (stillThere) {
          await updateIngredientInFirestore(item.id, { quantity: item.quantity });
        } else {
          const { id: _omitId, ...rest } = item;
          await addIngredientToFirestore(rest, currentUserId);
        }
      } catch (e) {
        console.warn('Undo consume failed:', item.name, e);
      }
    }
    showToast('되돌렸어요');
  };

  const handleConfirmConsume = async (selected: ParsedIngredient[]) => {
    setConsumeDraft(null);
    if (selected.length === 0) return;
    const snapshot = selected.map((item) => ({ ...item }));
    const names: string[] = [];
    for (const item of selected) {
      const { quantity, depleted } = changeQuantity(item.quantity, -1);
      try {
        if (depleted) await deleteIngredientFromFirestore(item.id);
        else await updateIngredientInFirestore(item.id, { quantity });
        names.push(item.name);
      } catch (e) {
        console.warn('Consume after cooking failed:', item.name, e);
      }
    }
    if (names.length === 0) {
      showToast('재료 반영에 실패했어요');
      return;
    }
    const label =
      names.length > 3
        ? `${names.slice(0, 3).join(' · ')} 외 ${names.length - 3}개 ${names.length}개 반영했어요`
        : `${names.join(' · ')} ${names.length}개 반영했어요`;
    showToast(label, () => {
      void undoConsume(snapshot);
    });
  };

  /* ---------- 확인이 필요한 동작 ---------- */
  const confirmPending = async () => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;

    if (action.kind === 'consume') {
      try {
        await deleteIngredientFromFirestore(action.item.id);
        showToast(`${action.item.name} 다 쓰셨네요. 냉장고에서 뺐어요`);
      } catch (e) {
        console.warn('Consume failed:', e);
      }
    } else if (action.kind === 'delete') {
      try {
        await deleteIngredientFromFirestore(action.item.id);
        showToast('삭제했어요');
      } catch (e) {
        console.warn('Delete failed:', e);
      }
    } else if (action.kind === 'clean') {
      for (const item of action.items) {
        try {
          await deleteIngredientFromFirestore(item.id);
        } catch (e) {
          console.warn('Clean failed:', item.name, e);
        }
      }
      showToast(`기한 지난 재료 ${action.items.length}개를 정리했어요`);
    } else if (action.kind === 'logout') {
      setLoggingOut(true);
      logoutSimpleUser();
      setCurrentUser(null);
      setCurrentUserId(getCurrentUserId());
      setLoggingOut(false);
      showToast('로그아웃했어요');
    }
  };

  const pendingDialog = useMemo(() => {
    if (!pendingAction) return { open: false, title: '', description: '', confirmLabel: '확인' };
    if (pendingAction.kind === 'consume') {
      return {
        open: true,
        title: `${pendingAction.item.name}을(를) 다 쓰셨나요?`,
        description: '냉장고 목록에서 빼면 되돌릴 수 있어요.',
        confirmLabel: '빼기',
      };
    }
    if (pendingAction.kind === 'delete') {
      return {
        open: true,
        title: `${pendingAction.item.name}을(를) 지울까요?`,
        description: '삭제하면 냉장고 목록에서 사라져요.',
        confirmLabel: '삭제',
      };
    }
    if (pendingAction.kind === 'clean') {
      return {
        open: true,
        title: `기한 지난 재료 ${pendingAction.items.length}개를 정리할까요?`,
        description: pendingAction.items.map((i) => i.name).join(', '),
        confirmLabel: '정리하기',
      };
    }
    return {
      open: true,
      title: '로그아웃할까요?',
      description: '다시 로그인하면 냉장고가 그대로 불러와져요.',
      confirmLabel: '로그아웃',
    };
  }, [pendingAction]);

  const expiredItems = useMemo(
    () => ingredients.filter((i) => calculateIngredientFreshness(i).status === 'expired'),
    [ingredients]
  );

  const userLabel = displayNameOf(currentUser);

  const urgentItems = useMemo(
    () =>
      ingredients.filter((i) => {
        const status = calculateIngredientFreshness(i).status;
        return status === 'warning' || status === 'expired';
      }),
    [ingredients]
  );

  const navItems: { key: NavTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: 'home', label: '냉장고', icon: <Refrigerator className="h-[18px] w-[18px]" />, badge: urgentItems.length },
    { key: 'recipes', label: '레시피', icon: <ChefHat className="h-[18px] w-[18px]" />, badge: favorites.length },
    {
      key: 'cart',
      label: '장바구니',
      icon: <ShoppingBasket className="h-[18px] w-[18px]" />,
      badge: cartItems.filter((c) => !c.checked).length,
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAF6EF]">
      {/* 상단 바 */}
      <header className="sticky top-0 z-30 border-b border-[#EEE5D8] bg-[#FAF6EF]/92 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[820px] items-center gap-2 px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#1F6F5C] text-white">
            <Refrigerator className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-black leading-tight text-[#2B2622]">냉장고를 부탁해</p>
            <p className="text-[12px] font-bold uppercase tracking-wider text-[#B4AA9D]">CookMaster</p>
          </div>

          {/* 데스크톱 탭 */}
          <nav className="hidden items-center gap-1 sm:flex">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`cm-btn h-8 px-3 text-[12px] ${
                  tab === item.key ? 'bg-[#1F6F5C] text-white' : 'text-[#6B6157] hover:bg-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {currentUser && (
            <button
              type="button"
              onClick={() => setIsNotificationOpen(true)}
              className="relative flex h-9 w-9 items-center justify-center rounded-full text-[#6B6157] hover:bg-white"
              aria-label="알림 설정"
            >
              <Bell className="h-4 w-4" />
              {expiredItems.length > 0 && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#E2603C]" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => (currentUser ? setPendingAction({ kind: 'logout' }) : setIsAuthOpen(true))}
            className="cm-btn h-8 shrink-0 gap-1 px-2.5 text-[12px] font-bold text-[#2B2622] hover:bg-white"
          >
            {currentUser ? (
              <>
                <span className="max-w-[72px] truncate">{userLabel}님</span>
              </>
            ) : (
              <>
                <LogIn className="h-3.5 w-3.5" />
                로그인
              </>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[820px] px-4 pb-28 pt-4 sm:pb-10">
        {ingredientsLoadFailed ? (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-[#F7D3C8] bg-[#FDEDE7] px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0 text-[#B8462A]" />
              <p className="text-[12.5px] font-bold leading-snug text-[#8F341D]">
                냉장고 목록을 불러오지 못했어요
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                autoRetryUsedRef.current = false;
                void handleRetryIngredients();
              }}
              className="shrink-0 rounded-lg bg-[#B8462A] px-2.5 py-1.5 text-[12px] font-extrabold text-white active:scale-95"
            >
              다시 시도
            </button>
          </div>
        ) : connectionIssue ? (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#F4E3BC] bg-[#FDF3DC] px-3 py-2">
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#B67A0C]" />
            <p className="text-[12px] font-bold leading-snug text-[#8A5B04]">
              연결이 잠시 끊겼어요. 잠시 후 다시 시도해 주세요.
            </p>
          </div>
        ) : null}
        {alarmBanner && (
          <div className="mb-3 flex items-start gap-2.5 rounded-2xl border border-[#F4E3BC] bg-[#FDF3DC] px-3.5 py-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B67A0C]" />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-bold leading-snug text-[#8A5B04]">{alarmBanner}</p>
              <button
                type="button"
                onClick={() => {
                  setAlarmBanner(null);
                  setTab('recipes');
                  void handleGenerateRecipes();
                }}
                className="mt-1.5 text-[12px] font-extrabold text-[#B67A0C] underline underline-offset-2"
              >
                지금 레시피 고르기
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAlarmBanner(null)}
              className="shrink-0 rounded-lg p-1 text-[#B67A0C]"
              aria-label="알림 닫기"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {tab === 'home' && (
          <KitchenHome
            ingredients={ingredients}
            cartItems={cartItems}
            loading={!ingredientsLoaded}
            userName={userLabel}
            generatingRecipes={generating}
            onAskRecipes={handleGenerateRecipes}
            onOpenAdd={() => {
              setCartPrefill(null);
              setAddPrefill('');
              setIsAddOpen(true);
            }}
            onAdjustQuantity={handleAdjustQuantity}
            onConsume={(item) => setPendingAction({ kind: 'consume', item })}
            onDelete={(item) => setPendingAction({ kind: 'delete', item })}
            onAddToCart={handleAddToCart}
            onCleanExpired={() => setPendingAction({ kind: 'clean', items: expiredItems })}
            onSaveExpiry={handleSaveExpiry}
          />
        )}

        {tab === 'recipes' && (
          <RecipesView
            ingredients={ingredients}
            ingredientsLoading={!ingredientsLoaded}
            recipes={recipes}
            loading={generating}
            restoring={restoringRecommendation}
            savedAt={recommendationSavedAt}
            savedIngredientCount={recommendationIngredientCount}
            favorites={favorites}
            onGenerate={handleGenerateRecipes}
            activeDish={desiredDish}
            onClearDish={handleClearDesiredDish}
            onToggleFavorite={handleToggleFavorite}
            onDeleteFavorite={handleDeleteFavorite}
            onAddToCart={handleAddManyToCart}
            onStartCooking={setCookingRecipe}
            onOpenAdd={() => {
              setCartPrefill(null);
              setAddPrefill('');
              setIsAddOpen(true);
            }}
          />
        )}

        {tab === 'cart' && (
          <CartView
            items={cartItems}
            onToggle={(item) => updateCartItemInFirestore(item.id, { checked: !item.checked })}
            onDelete={(item) => deleteCartItemFromFirestore(item.id)}
            onAdd={(name, reason) => addCartItemToFirestore(name, reason || '직접 추가', currentUserId)}
            onMoveToFridge={(item) => {
              setCartPrefill(item);
              setAddPrefill(item.item);
              setIsAddOpen(true);
            }}
            onMoveManyToFridge={handleMoveManyToFridge}
          />
        )}
      </main>

      {/* 추가 FAB — 장바구니 탭에서는 숨김 */}
      {tab !== 'cart' && (
        <button
          type="button"
          onClick={() => {
            setCartPrefill(null);
            setAddPrefill('');
            setIsAddOpen(true);
          }}
          className="cm-fab cm-btn rounded-full bg-[#E2603C] text-white shadow-[0_10px_24px_-8px_rgba(226,96,60,0.75)] cm-fab-only-mobile"
          style={{ height: 50, width: 50 }}
          aria-label="재료 추가"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}

      {/* 모바일 하단 탭 */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#EEE5D8] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
        <div className="mx-auto flex max-w-[820px] items-stretch">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[12px] font-bold ${
                tab === item.key ? 'text-[#1F6F5C]' : 'text-[#A79C8E]'
              }`}
            >
              {item.icon}
              {item.label}
              {!!item.badge && item.badge > 0 && (
                <span className="absolute right-[26%] top-1 min-w-[16px] rounded-full bg-[#E2603C] px-1 text-[10px] font-black leading-[16px] text-white">
                  {item.badge > 99 ? '99' : item.badge}
                </span>
              )}
              {tab === item.key && (
                <span className="absolute inset-x-[30%] bottom-0 h-0.5 rounded-full bg-[#1F6F5C]" />
              )}
            </button>
          ))}
        </div>
      </nav>

      <AddIngredientSheet
        open={isAddOpen}
        onClose={() => {
          setIsAddOpen(false);
          setCartPrefill(null);
        }}
        initialName={addPrefill}
        onSaveDirect={handleSaveDirect}
        onAnalyze={handleAnalyze}
        onSaveBatch={handleSaveBatch}
      />

      <AuthPanel
        open={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onSuccess={(user) => {
          setCurrentUser(user);
          setCurrentUserId(user.uid);
          showToast(`${user.displayName}님, 반가워요!`);
        }}
      />

      {currentUser && (
        <NotificationSettingsModal
          isOpen={isNotificationOpen}
          onClose={() => setIsNotificationOpen(false)}
          settings={notificationSettings}
          onUpdateSettings={setNotificationSettings}
          ingredients={ingredients}
        />
      )}

      {cookingRecipe && (
        <CookingGuideModal
          recipe={cookingRecipe}
          onClose={handleCookingClose}
          onComplete={handleCookingClose}
        />
      )}

      <ConsumeConfirmSheet
        open={!!consumeDraft}
        recipeTitle={consumeDraft?.title || ''}
        items={consumeDraft?.items || []}
        onClose={() => setConsumeDraft(null)}
        onConfirm={handleConfirmConsume}
      />

      <ConfirmDialog
        open={pendingDialog.open}
        title={pendingDialog.title}
        description={pendingDialog.description}
        confirmLabel={pendingDialog.confirmLabel}
        danger={pendingAction?.kind !== 'logout'}
        onClose={() => setPendingAction(null)}
        onConfirm={confirmPending}
      />

      <Toast
        message={toast}
        onClose={() => setToast(null)}
        actionLabel={toastAction ? '되돌리기' : undefined}
        onAction={toastAction ? toastAction.run : undefined}
      />
    </div>
  );
}
