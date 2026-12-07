import React, { useEffect, useState } from 'react';
import { Loader2, Lock, LogIn, UserPlus, User } from 'lucide-react';
import { Sheet } from './Sheet';
import { loginSimpleUser, registerSimpleUser, SimpleUser } from '../lib/simpleAuth';

interface AuthPanelProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (user: SimpleUser) => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({ open, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode('login');
    setUsername('');
    setPassword('');
    setError(null);
    setLoading(false);
  }, [open]);

  const submit = async () => {
    setError(null);
    if (!username.trim()) {
      setError('아이디를 입력해주세요.');
      return;
    }
    if (password.length < 4) {
      setError('비밀번호는 4자리 이상이에요.');
      return;
    }
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await loginSimpleUser(username, password)
          : await registerSimpleUser(username, password);
      if (res.success && res.user) {
        onSuccess(res.user);
        onClose();
      } else {
        setError(res.error || '로그인에 실패했어요.');
      }
    } catch (e: any) {
      setError(e?.message || '잠시 후 다시 시도해주세요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={mode === 'login' ? '로그인' : '회원가입'}
      subtitle="냉장고·장바구니·레시피가 계정에 저장돼 어느 기기에서나 이어집니다."
      maxWidth="max-w-sm"
    >
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-[#F6F0E7] p-1">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
          }}
          className={`cm-btn h-9 text-[12.5px] ${
            mode === 'login' ? 'bg-white text-[#2B2622] shadow-sm' : 'text-[#8B8176]'
          }`}
        >
          로그인
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setError(null);
          }}
          className={`cm-btn h-9 text-[12.5px] ${
            mode === 'signup' ? 'bg-white text-[#2B2622] shadow-sm' : 'text-[#8B8176]'
          }`}
        >
          회원가입
        </button>
      </div>

      <div className="space-y-3">
        <div>
          <label className="cm-label">아이디</label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#B4AA9D]" />
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="한글도 괜찮아요 (예: 희원)"
              autoCapitalize="none"
              className="cm-input !pl-9 text-[14px]"
            />
          </div>
        </div>

        <div>
          <label className="cm-label">비밀번호</label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#B4AA9D]" />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !(e.nativeEvent as any).isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="4자리 이상"
              className="cm-input !pl-9 text-[14px]"
            />
          </div>
        </div>

        {error && (
          <p className="rounded-xl border border-[#F7D3C8] bg-[#FDEDE7] px-3 py-2 text-[11.5px] font-semibold text-[#B8462A]">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={submit}
          disabled={loading}
          className="cm-btn cm-primary h-11 w-full text-[13.5px]"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : mode === 'login' ? (
            <LogIn className="h-4 w-4" />
          ) : (
            <UserPlus className="h-4 w-4" />
          )}
          {mode === 'login' ? '로그인' : '가입하고 시작하기'}
        </button>

        <p className="text-center text-[10.5px] leading-relaxed text-[#B4AA9D]">
          아이디와 비밀번호는 암호화(해시)해 보관하고,
          <br />
          냉장고 데이터는 계정별로 분리돼요.
        </p>
      </div>
    </Sheet>
  );
};
