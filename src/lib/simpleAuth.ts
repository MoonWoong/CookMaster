import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';

export interface SimpleUser {
  uid: string;
  id: string;
  nickname: string;
  displayName: string;
}

interface StoredAccount {
  id: string;
  passwordHash: string;
  nickname: string;
  createdAt: string;
}

const STORAGE_KEY_USERS = 'fridge_accounts_store';
const STORAGE_KEY_ACTIVE = 'fridge_active_user';

/** 예전 문서 ID 규칙(한글 -> _). 기존 계정/데이터 호환용으로만 사용한다. */
export function sanitizeUsername(id: string): string {
  return id.trim().toLowerCase().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function normalizeInputId(id: string): string {
  return id.trim().toLowerCase();
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 안전한 계정 문서 ID.
 * 한글·공백·특수문자 아이디도 서로 겹치지 않는 고정 길이 ID로 만든다.
 * (예: '희원' -> 'u3f8c...' 형태)
 */
export async function accountDocId(id: string): Promise<string> {
  const digest = await sha256Hex(`cookmaster:account:${normalizeInputId(id)}`);
  return `u${digest.slice(0, 24)}`;
}

async function hashPassword(pass: string, salt: string): Promise<string> {
  return `sha256$${salt}$${await sha256Hex(`${salt}:${pass}`)}`;
}

/** 새 방식(SHA-256 + salt)과 예전 방식(btoa) 모두 검증한다. */
async function verifyPassword(pass: string, stored: string): Promise<boolean> {
  if (!stored) return false;
  if (stored.startsWith('sha256$')) {
    const [, salt, digest] = stored.split('$');
    if (!salt || !digest) return false;
    return (await sha256Hex(`${salt}:${pass}`)) === digest;
  }
  try {
    return btoa(pass) === stored;
  } catch {
    return false;
  }
}

function getLocalAccounts(): Record<string, StoredAccount> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_USERS);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalAccounts(accounts: Record<string, StoredAccount>) {
  try {
    localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(accounts));
  } catch (e) {
    console.warn('Failed to save accounts to local storage:', e);
  }
}

function saveActiveUser(user: SimpleUser) {
  try {
    localStorage.setItem(STORAGE_KEY_ACTIVE, JSON.stringify(user));
  } catch (e) {
    console.warn('Failed to save active user:', e);
  }
}

export function getActiveSimpleUser(): SimpleUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ACTIVE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * 회원가입: 안전한 문서 ID + SHA-256(salt) 해시로 계정을 만든다.
 */
export async function registerSimpleUser(
  id: string,
  pass: string,
  nickname?: string
): Promise<{ success: boolean; user?: SimpleUser; error?: string }> {
  const typedId = id.trim();
  const displayName = (nickname || '').trim() || typedId;

  if (!typedId) return { success: false, error: '아이디를 입력해주세요.' };
  if (typedId.length > 20) return { success: false, error: '아이디는 20자 이내로 입력해주세요.' };
  if (/[\s]/.test(typedId)) return { success: false, error: '아이디에는 띄어쓰기를 쓸 수 없어요.' };
  if (!pass || pass.length < 4) {
    return { success: false, error: '비밀번호는 최소 4자리 이상이어야 합니다.' };
  }

  const secureId = await accountDocId(typedId);
  const passwordHash = await hashPassword(pass, randomSalt());
  const newAccount: StoredAccount = {
    id: secureId,
    passwordHash,
    nickname: displayName,
    createdAt: new Date().toISOString(),
  };

  const activeUser: SimpleUser = {
    uid: `user_${secureId}`,
    id: typedId,
    nickname: displayName,
    displayName,
  };

  try {
    const userDocRef = doc(db, 'users', secureId);
    const snap = await getDoc(userDocRef);
    if (snap.exists()) {
      return { success: false, error: '이미 사용 중인 아이디입니다. 다른 아이디를 입력해주세요.' };
    }
    await setDoc(userDocRef, newAccount);
  } catch (err: any) {
    console.error('Firestore user registration error:', err);
    // 네트워크 문제 시에만 이 기기 로컬 캐시로 가입을 이어간다.
    const local = getLocalAccounts();
    if (local[secureId]) {
      return { success: false, error: '이미 사용 중인 아이디입니다.' };
    }
  }

  const local = getLocalAccounts();
  local[secureId] = newAccount;
  saveLocalAccounts(local);
  saveActiveUser(activeUser);
  return { success: true, user: activeUser };
}

/**
 * 로그인.
 * 1) 새 방식 계정(해시 ID)을 먼저 확인
 * 2) 없으면 예전 방식 계정(희원 -> '__' 등)을 확인해 그대로 이어 쓴다.
 *    이때 기존 데이터(user___ ...)를 그대로 보존하고, 표시 이름만 입력한 아이디로 보여준다.
 */
export async function loginSimpleUser(
  id: string,
  pass: string
): Promise<{ success: boolean; user?: SimpleUser; error?: string }> {
  const typedId = id.trim();
  if (!typedId) return { success: false, error: '아이디를 입력해주세요.' };

  const secureId = await accountDocId(typedId);
  const legacyId = sanitizeUsername(typedId);

  const finishLogin = (docId: string, data: { nickname?: string }, legacy: boolean) => {
    const displayName = typedId;
    const activeUser: SimpleUser = {
      uid: `user_${docId}`,
      id: typedId,
      nickname: displayName,
      displayName,
    };
    const local = getLocalAccounts();
    local[docId] = {
      id: docId,
      passwordHash: (data as any).passwordHash || '',
      nickname: displayName,
      createdAt: (data as any).createdAt || new Date().toISOString(),
    };
    saveLocalAccounts(local);
    saveActiveUser(activeUser);
    return { success: true, user: activeUser, legacy };
  };

  // 1) 새 방식 계정
  try {
    const snap = await getDoc(doc(db, 'users', secureId));
    if (snap.exists()) {
      const data = snap.data() as StoredAccount;
      if (!(await verifyPassword(pass, data.passwordHash))) {
        return { success: false, error: '비밀번호가 일치하지 않습니다.' };
      }
      return finishLogin(secureId, data, false);
    }
  } catch (err) {
    console.warn('Firestore login (secure id) notice:', err);
  }

  // 2) 예전 방식 계정 (데이터 보존)
  if (legacyId && legacyId !== secureId) {
    try {
      const snap = await getDoc(doc(db, 'users', legacyId));
      if (snap.exists()) {
        const data = snap.data() as StoredAccount;
        if (!(await verifyPassword(pass, data.passwordHash))) {
          return { success: false, error: '비밀번호가 일치하지 않습니다.' };
        }
        // 표시 이름은 항상 지금 입력한 아이디로 맞춘다.
        const activeUser: SimpleUser = {
          uid: `user_${legacyId}`,
          id: typedId,
          nickname: typedId,
          displayName: typedId,
        };
        const local = getLocalAccounts();
        local[legacyId] = { ...data, nickname: typedId };
        saveLocalAccounts(local);
        saveActiveUser(activeUser);
        try {
          await setDoc(doc(db, 'users', legacyId), { ...data, nickname: typedId }, { merge: true });
        } catch (e) {
          console.warn('Legacy nickname sync skipped:', e);
        }
        return { success: true, user: activeUser };
      }
    } catch (err) {
      console.warn('Firestore login (legacy id) notice:', err);
    }
  }

  // 3) 이 기기 로컬 캐시 (오프라인 대비)
  const local = getLocalAccounts();
  const cached = local[secureId] || local[legacyId];
  if (cached) {
    if (!(await verifyPassword(pass, cached.passwordHash))) {
      return { success: false, error: '비밀번호가 일치하지 않습니다.' };
    }
    const docId = local[secureId] ? secureId : legacyId;
    const activeUser: SimpleUser = {
      uid: `user_${docId}`,
      id: typedId,
      nickname: typedId,
      displayName: typedId,
    };
    saveActiveUser(activeUser);
    return { success: true, user: activeUser };
  }

  return {
    success: false,
    error: '등록되지 않은 아이디입니다. 처음이라면 회원가입해 주세요.',
  };
}

export function logoutSimpleUser() {
  try {
    localStorage.removeItem(STORAGE_KEY_ACTIVE);
  } catch (e) {
    console.warn('Failed to clear active user:', e);
  }
}

/** 로그인한 사용자의 표시 이름 (항상 입력한 아이디 기준) */
export function displayNameOf(user: SimpleUser | null): string {
  if (!user) return '게스트';
  return (user.displayName || user.id || '회원').trim();
}

/**
 * 예전 버전에서 저장된 세션은 id가 '__' 처럼 정규화된 값이고 표시 이름도 옛 닉네임이다.
 * 이럴 때 계정 문서의 닉네임(=마지막으로 입력한 아이디)을 읽어 표시 이름을 맞춘다.
 */
export async function hydrateStoredUser(user: SimpleUser): Promise<SimpleUser> {
  if (!/^_+$/.test(user.id || '')) return user;
  try {
    const snap = await getDoc(doc(db, 'users', user.id));
    if (!snap.exists()) return user;
    const nickname = String((snap.data() as any)?.nickname || '').trim();
    if (!nickname || nickname === user.displayName) return user;
    const fixed: SimpleUser = { ...user, displayName: nickname, nickname };
    saveActiveUser(fixed);
    return fixed;
  } catch (e) {
    console.warn('Stored user name refresh skipped:', e);
    return user;
  }
}
