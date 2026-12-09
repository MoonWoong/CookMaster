import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firebaseErrors';
import type { RecipesBundle } from '../components/RecipesView';

/**
 * 마지막으로 뽑은 추천 레시피(`오늘 뭐 먹지?`)를 계정별로 저장하는 컬렉션.
 * - 사용자 아이디에서 만든 고정 문서 ID(`rec_<userId>`)에 덮어쓰기만 하므로,
 *   '다시 추천'을 누르면 이전 추천이 새 추천으로 교체된다.
 * - Firestore에 두기 때문에 폰·PC·다른 브라우저 어디서 열어도 같은 추천이 보인다.
 */
export const RECOMMENDATION_COLLECTION = 'recipe_recommendations';

export interface StoredRecommendation {
  userId: string;
  bundle: RecipesBundle;
  /** 추천을 뽑을 때 '먹고 싶은 음식'에 입력돼 있던 값 */
  desiredDish: string;
  /** 추천을 뽑은 시점의 냉장고 재료 수 */
  ingredientCount: number;
  /** 추천을 만든 시각 (ISO 8601, KST 기준 표시용) */
  generatedAt: string;
  updatedAt?: string;
}

/** 계정(사용자)별 고정 문서 ID — 같은 계정이면 항상 같은 문서를 덮어쓴다 */
export function recommendationDocId(userId: string): string {
  const safe = String(userId || 'guest')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 100);
  return `rec_${safe}`;
}

/** Firestore는 undefined 필드를 저장하지 못하므로 재귀적으로 걷어낸다 */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([key, item]) => {
      if (item === undefined) return;
      out[key] = stripUndefined(item);
    });
    return out as T;
  }
  return value;
}

function toStoredRecommendation(id: string, data: any): StoredRecommendation | null {
  if (!data || !data.bundle) return null;
  return {
    userId: data.userId || id,
    bundle: data.bundle as RecipesBundle,
    desiredDish: typeof data.desiredDish === 'string' ? data.desiredDish : '',
    ingredientCount: typeof data.ingredientCount === 'number' ? data.ingredientCount : 0,
    generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

/**
 * 마지막 추천 결과를 계정 문서에 덮어쓴다.
 * 저장에 실패해도 화면에는 이미 추천이 떠 있으므로 호출부에서 조용히 넘어간다.
 */
export async function saveLatestRecommendation(
  userId: string,
  payload: Omit<StoredRecommendation, 'userId' | 'updatedAt'>
): Promise<void> {
  const id = recommendationDocId(userId);
  const path = `${RECOMMENDATION_COLLECTION}/${id}`;
  try {
    const data = stripUndefined({
      id,
      userId: userId || 'guest',
      bundle: payload.bundle,
      desiredDish: payload.desiredDish || '',
      ingredientCount: payload.ingredientCount || 0,
      generatedAt: payload.generatedAt,
      updatedAt: new Date().toISOString(),
    });
    await setDoc(doc(db, RECOMMENDATION_COLLECTION, id), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

/**
 * 계정에 저장된 마지막 추천을 실시간으로 구독한다.
 * (다른 기기·서버 루틴이 새 추천을 저장하면 이 화면도 따라 바뀐다.)
 */
export function subscribeToLatestRecommendation(
  userId: string,
  onData: (saved: StoredRecommendation | null) => void,
  onError?: (err: any) => void
): () => void {
  const id = recommendationDocId(userId);
  return onSnapshot(
    doc(db, RECOMMENDATION_COLLECTION, id),
    (snapshot) => {
      onData(snapshot.exists() ? toStoredRecommendation(id, snapshot.data()) : null);
    },
    (error) => {
      if (typeof onError === 'function') onError(error);
      handleFirestoreError(error, OperationType.GET, `${RECOMMENDATION_COLLECTION}/${id}`);
    }
  );
}
