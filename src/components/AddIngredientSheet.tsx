import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Loader2,
  Mic,
  MicOff,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { ParsedIngredient } from '../types/fridge';
import { Sheet } from './Sheet';
import { calculateDDay } from '../utils/recipeLogic';
import { addDaysToDate, QUICK_EXPIRY_CHIPS, recommendShelfLife } from '../utils/shelfLife';

interface AddIngredientSheetProps {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  onSaveDirect: (item: Omit<ParsedIngredient, 'id'>) => Promise<void>;
  onAnalyze: (text: string, imageBase64: string | null) => Promise<{ items: ParsedIngredient[]; note?: string }>;
  onSaveBatch: (items: ParsedIngredient[]) => Promise<void>;
}

const SIDE_DISH_PATTERN = /김치|볶음|조림|무침|장아찌|젓갈|나물|장조림|진미채|멸치볶음/;

async function fileToResizedDataUrl(file: File, maxSize = 1100): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('사진을 읽지 못했어요.'));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(raw);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}

export const AddIngredientSheet: React.FC<AddIngredientSheetProps> = ({
  open,
  onClose,
  initialName,
  onSaveDirect,
  onAnalyze,
  onSaveBatch,
}) => {
  const [mode, setMode] = useState<'direct' | 'ai'>('direct');

  // 직접 입력
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1개');
  const [expiry, setExpiry] = useState(addDaysToDate(7));
  const [frozen, setFrozen] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const nameRef = useRef<HTMLInputElement | null>(null);

  // AI 스캔
  const [memo, setMemo] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [candidates, setCandidates] = useState<ParsedIngredient[]>([]);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const SpeechRecognition: any =
    typeof window !== 'undefined'
      ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      : null;

  useEffect(() => {
    if (!open) return;
    setMode('direct');
    setName(initialName || '');
    setQuantity('1개');
    setExpiry(addDaysToDate(7));
    setFrozen(false);
    setDateTouched(false);
    setError(null);
    setAdded([]);
    setMemo('');
    setImage(null);
    setCandidates([]);
    setAiNote(null);
    setTimeout(() => nameRef.current?.focus(), 120);
  }, [open, initialName]);

  // 품목명에 맞춰 소비기한 자동 추천 (사용자가 날짜를 직접 고치지 않았을 때만)
  useEffect(() => {
    if (dateTouched || frozen) return;
    const rec = recommendShelfLife(name);
    if (rec) setExpiry(addDaysToDate(rec.days));
  }, [name, dateTouched, frozen]);

  const buildItem = (): Omit<ParsedIngredient, 'id'> | null => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('품목명을 입력해주세요.');
      return null;
    }
    const expiryDate = frozen ? '냉동' : expiry || addDaysToDate(7);
    return {
      name: trimmed,
      quantity: quantity.trim() || '1개',
      expiryDate,
      status: calculateDDay(expiryDate).status,
      itemType: SIDE_DISH_PATTERN.test(trimmed) ? 'side_dish' : 'ingredient',
      dateManageType: 'expiry',
    };
  };

  const handleDirectSave = async () => {
    const item = buildItem();
    if (!item) return;
    setSaving(true);
    setError(null);
    try {
      await onSaveDirect(item);
      setAdded((prev) => [item.name, ...prev].slice(0, 6));
      setName('');
      setQuantity('1개');
      setFrozen(false);
      setDateTouched(false);
      setExpiry(addDaysToDate(7));
      setTimeout(() => nameRef.current?.focus(), 60);
    } catch (e: any) {
      setError(e?.message || '등록에 실패했어요. 잠시 후 다시 시도해주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    if ((e.nativeEvent as any).isComposing) return;
    e.preventDefault();
    if (!saving) handleDirectSave();
  };

  const startVoice = () => {
    if (!SpeechRecognition) return;
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'ko-KR';
      recognition.interimResults = true;
      recognition.continuous = false;
      const base = memo;
      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          transcript += event.results[i][0].transcript;
        }
        setMemo(`${base ? `${base} ` : ''}${transcript}`.trim());
      };
      recognition.onend = () => setListening(false);
      recognition.onerror = () => setListening(false);
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const handlePhoto = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      setImage(dataUrl);
      setAiNote(null);
    } catch (e: any) {
      setError(e?.message || '사진을 불러오지 못했어요.');
    }
  };

  const handleAnalyze = async () => {
    if (!memo.trim() && !image) {
      setError('메모를 적거나 사진을 한 장 넣어주세요.');
      return;
    }
    setAnalyzing(true);
    setError(null);
    setAiNote(null);
    try {
      const result = await onAnalyze(memo.trim(), image);
      setCandidates(result.items);
      if (result.note) setAiNote(result.note);
      if (result.items.length === 0) {
        setError('인식된 재료가 없어요. 품목명을 조금 더 자세히 적어주세요.');
      }
    } catch (e: any) {
      setError(e?.message || 'AI 분석에 실패했어요. 직접 입력으로 등록해 주세요.');
    } finally {
      setAnalyzing(false);
    }
  };

  const updateCandidate = (id: string, patch: Partial<ParsedIngredient>) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeCandidate = (id: string) => {
    setCandidates((prev) => prev.filter((c) => c.id !== id));
  };

  const saveCandidates = async () => {
    if (candidates.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const cleaned = candidates.filter((c) => c.name.trim());
      await onSaveBatch(cleaned);
      setCandidates([]);
      setMemo('');
      setImage(null);
      setAdded((prev) => [...cleaned.map((c) => c.name), ...prev].slice(0, 6));
      setAiNote(`${cleaned.length}개 재료를 냉장고에 담았어요.`);
    } catch (e: any) {
      setError(e?.message || '저장에 실패했어요.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="재료 추가"
      subtitle="직접 입력하거나, 사진·메모·말로 한 번에 넣을 수 있어요."
      maxWidth="max-w-lg"
    >
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-[#F6F0E7] p-1">
        <button
          type="button"
          onClick={() => setMode('direct')}
          className={`cm-btn h-9 text-[12.5px] ${
            mode === 'direct' ? 'bg-white text-[#2B2622] shadow-sm' : 'text-[#8B8176]'
          }`}
        >
          <Type className="h-3.5 w-3.5" />
          직접 입력
        </button>
        <button
          type="button"
          onClick={() => setMode('ai')}
          className={`cm-btn h-9 text-[12.5px] ${
            mode === 'ai' ? 'bg-white text-[#2B2622] shadow-sm' : 'text-[#8B8176]'
          }`}
        >
          <ScanLine className="h-3.5 w-3.5" />
          AI 사진·메모
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-xl border border-[#F7D3C8] bg-[#FDEDE7] px-3 py-2 text-[12px] font-semibold text-[#B8462A]">
          {error}
        </div>
      )}

      {mode === 'direct' ? (
        <div className="space-y-3">
          <div>
            <label className="cm-label">품목명</label>
            <input
              ref={nameRef}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              onKeyDown={handleKeyDown}
              placeholder="예: 삼겹살, 대파, 두부"
              className="cm-input text-[14px]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="cm-label">수량</label>
              <input
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="1개, 300g, 한 단"
                className="cm-input text-[13px]"
              />
            </div>
            <div>
              <label className="cm-label">소비기한</label>
              {frozen ? (
                <div className="flex h-[42px] items-center justify-center rounded-xl border border-[#D3E6DD] bg-[#E8F2ED] text-[12.5px] font-bold text-[#1F6F5C]">
                  냉동 · 기한 없음
                </div>
              ) : (
                <input
                  type="date"
                  value={expiry}
                  onChange={(e) => {
                    setExpiry(e.target.value);
                    setDateTouched(true);
                  }}
                  className="cm-input text-[12.5px]"
                />
              )}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_EXPIRY_CHIPS.map((chip) => {
                const target = addDaysToDate(chip.days);
                return (
                  <button
                    key={chip.label}
                    type="button"
                    className="cm-chip"
                    data-active={!frozen && expiry === target}
                    onClick={() => {
                      setFrozen(false);
                      setDateTouched(true);
                      setExpiry(target);
                    }}
                  >
                    {chip.label}
                  </button>
                );
              })}
              <button
                type="button"
                className="cm-chip"
                data-active={frozen}
                onClick={() => {
                  setFrozen((prev) => !prev);
                  setDateTouched(true);
                }}
              >
                ❄ 냉동
              </button>
            </div>
            {name.trim() && !dateTouched && !frozen && (
              <p className="mt-1.5 text-[12px] text-[#8B8176]">
                <Sparkles className="mr-1 inline h-3 w-3 text-[#B67A0C]" />
                {recommendShelfLife(name)?.categoryLabel || '일반 보관'} 기준으로 소비기한을 미리 채웠어요.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleDirectSave}
            disabled={saving || !name.trim()}
            className="cm-btn cm-primary h-11 w-full text-[13.5px]"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            내 냉장고에 등록하기
          </button>
          <p className="text-center text-[12px] text-[#B4AA9D]">
            Enter를 누르면 바로 등록되고, 이어서 다음 재료를 입력할 수 있어요.
          </p>

          {added.length > 0 && (
            <div className="rounded-xl border border-[#D3E6DD] bg-[#F3F9F6] px-3 py-2.5">
              <p className="text-[12px] font-bold text-[#1F6F5C]">방금 담은 재료</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {added.map((n) => (
                  <span
                    key={n}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[12px] font-semibold text-[#1F6F5C]"
                  >
                    <Check className="h-3 w-3" />
                    {n}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative">
            <textarea
              value={memo}
              onChange={(e) => {
                setMemo(e.target.value);
                setError(null);
              }}
              rows={3}
              placeholder={'예: 삼겹살 300g, 대파 한 단, 계란 한 판\n유통기한을 몰라도 품목명만 적으면 AI가 기본 보관기간을 채워드려요.'}
              className="cm-input resize-none text-[13px] leading-relaxed"
            />
            {SpeechRecognition && (
              <button
                type="button"
                onClick={startVoice}
                className={`absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full ${
                  listening ? 'bg-[#E2603C] text-white' : 'bg-[#F6F0E7] text-[#8B8176]'
                }`}
                aria-label="음성으로 입력"
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handlePhoto(e.target.files?.[0] || null)}
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="cm-btn cm-ghost h-9 flex-1 text-[12px]"
            >
              <Camera className="h-3.5 w-3.5" />
              {image ? '사진 다시 고르기' : '영수증·냉장고 사진'}
            </button>
            {image && (
              <div className="relative h-9 w-9 overflow-hidden rounded-lg border border-[#ECE2D4]">
                <img src={image} alt="첨부한 사진" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setImage(null)}
                  className="absolute inset-0 flex items-center justify-center bg-black/40 text-white"
                  aria-label="사진 빼기"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleAnalyze}
            disabled={analyzing}
            className="cm-btn cm-primary h-11 w-full text-[13.5px]"
          >
            {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
            {analyzing ? 'AI가 재료를 읽는 중...' : 'AI로 분석하기'}
          </button>

          {aiNote && (
            <p className="rounded-xl bg-[#F6F0E7] px-3 py-2 text-[12px] text-[#6B6157]">{aiNote}</p>
          )}

          {candidates.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[12px] font-extrabold text-[#2B2622]">
                  확인 후 등록 <span className="text-[#1F6F5C]">{candidates.length}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setCandidates([])}
                  className="text-[12px] font-semibold text-[#B4AA9D]"
                >
                  모두 지우기
                </button>
              </div>
              <div className="space-y-1.5">
                {candidates.map((c) => (
                  <div
                    key={c.id}
                    className="grid grid-cols-[1fr_64px_104px_28px] items-center gap-1.5"
                  >
                    <input
                      value={c.name}
                      onChange={(e) => updateCandidate(c.id, { name: e.target.value })}
                      className="cm-input !py-2 text-[12.5px]"
                    />
                    <input
                      value={c.quantity || ''}
                      onChange={(e) => updateCandidate(c.id, { quantity: e.target.value })}
                      className="cm-input !px-2 !py-2 text-[12px]"
                    />
                    <input
                      type="date"
                      value={/^\d{4}-\d{2}-\d{2}$/.test(c.expiryDate) ? c.expiryDate : ''}
                      onChange={(e) =>
                        updateCandidate(c.id, {
                          expiryDate: e.target.value,
                          status: calculateDDay(e.target.value).status,
                        })
                      }
                      className="cm-input !px-1.5 !py-2 text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={() => removeCandidate(c.id)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-[#C3B8AA] hover:bg-[#FDEDE7] hover:text-[#C24A28]"
                      aria-label="빼기"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={saveCandidates}
                disabled={saving}
                className="cm-btn cm-primary h-11 w-full text-[13.5px]"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                {candidates.length}개 냉장고에 담기
              </button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
};
