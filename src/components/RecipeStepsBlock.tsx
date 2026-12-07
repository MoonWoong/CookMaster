import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';

export type StepsAccent = 'green' | 'amber' | 'rose';

interface AccentStyle {
  strong: string;
  currentRow: string;
  softChip: string;
  doneDot: string;
  numberChip: string;
  numberChipDone: string;
  badge: string;
  activeTab: string;
}

const ACCENTS: Record<StepsAccent, AccentStyle> = {
  green: {
    strong: 'text-[#1F6F5C]',
    currentRow: 'bg-[#F1F7F4] ring-1 ring-[#CFE4DA]',
    softChip: 'bg-[#E8F2ED] text-[#1F6F5C]',
    doneDot: 'bg-[#9CC7B8]',
    numberChip: 'bg-[#E8F2ED] text-[#1F6F5C]',
    numberChipDone: 'bg-[#1F6F5C] text-white',
    badge: 'bg-[#1F6F5C]/10 text-[#1F6F5C]',
    activeTab: 'bg-white text-[#1F6F5C] shadow-sm',
  },
  amber: {
    strong: 'text-[#B67A0C]',
    currentRow: 'bg-[#FDF7EC] ring-1 ring-[#EAD9B5]',
    softChip: 'bg-[#FDF3DC] text-[#B67A0C]',
    doneDot: 'bg-[#E3C98F]',
    numberChip: 'bg-[#FDF3DC] text-[#B67A0C]',
    numberChipDone: 'bg-[#B67A0C] text-white',
    badge: 'bg-[#B67A0C]/10 text-[#B67A0C]',
    activeTab: 'bg-white text-[#B67A0C] shadow-sm',
  },
  rose: {
    strong: 'text-[#B8462A]',
    currentRow: 'bg-[#FDF1EC] ring-1 ring-[#F0D3C9]',
    softChip: 'bg-[#FDEDE7] text-[#B8462A]',
    doneDot: 'bg-[#E3A997]',
    numberChip: 'bg-[#FDEDE7] text-[#B8462A]',
    numberChipDone: 'bg-[#B8462A] text-white',
    badge: 'bg-[#B8462A]/10 text-[#B8462A]',
    activeTab: 'bg-white text-[#B8462A] shadow-sm',
  },
};

interface RecipeStepsBlockProps {
  steps: string[];
  /** 카드별 포인트 색 (기본 green) */
  accent?: StepsAccent;
  label?: string;
  /** 모든 단계를 마쳤을 때 보여줄 문구 */
  allDoneText?: string;
  className?: string;
}

/**
 * 모든 레시피 카드가 함께 쓰는 조리 순서 블록.
 * `전체 보기 / 한 단계씩` 전환, 단계 완료 체크, 진행 중 배지를 한 곳에서 관리한다.
 */
export const RecipeStepsBlock: React.FC<RecipeStepsBlockProps> = ({
  steps,
  accent = 'green',
  label = '조리 순서',
  allDoneText = '모든 단계 완료 — 맛있게 드세요!',
  className,
}) => {
  const [mode, setMode] = useState<'all' | 'one'>('all');
  const [active, setActive] = useState(0);
  const [done, setDone] = useState<number[]>([]);

  const stepKey = steps.join('§');
  useEffect(() => {
    setMode('all');
    setActive(0);
    setDone([]);
  }, [stepKey]);

  if (!steps || steps.length === 0) return null;

  const style = ACCENTS[accent];
  const total = steps.length;
  const firstUndone = steps.findIndex((_, i) => !done.includes(i));
  const safeActive = Math.min(Math.max(active, 0), Math.max(0, total - 1));
  const allDone = done.length === total;

  const toggleDone = (index: number) =>
    setDone((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));

  return (
    <div className={className ? className : 'mt-3'}>
      <div className="flex items-center justify-between gap-2">
        <p className="cm-label !mb-0">
          {label}
          <span className="ml-1.5 text-[11px] font-bold text-[#B4AA9D]">
            {done.length > 0 ? `${done.length}/${total} 완료` : `${total}단계`}
          </span>
        </p>
        {total > 1 && (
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
                mode === 'all' ? style.activeTab : 'text-[#8B8176]'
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
                mode === 'one' ? style.activeTab : 'text-[#8B8176]'
              }`}
            >
              한 단계씩
            </button>
          </div>
        )}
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
                  isCurrent ? style.currentRow : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleDone(idx)}
                  aria-pressed={isDone}
                  aria-label={`${idx + 1}단계 ${isDone ? '완료 취소' : '완료 표시'}`}
                  className={`mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-black transition ${
                    isDone ? style.numberChipDone : style.numberChip
                  }`}
                >
                  {isDone ? <Check className="h-3 w-3" strokeWidth={3} /> : idx + 1}
                </button>
                <p
                  className={`flex-1 text-[12.5px] leading-relaxed ${
                    isDone ? 'text-[#A79C8F] line-through decoration-[#D9CCBC]' : 'text-[#4A443C]'
                  }`}
                >
                  {step}
                </p>
                {isCurrent && (
                  <span
                    className={`mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold ${style.badge}`}
                  >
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
            <span
              className={`rounded-full px-2.5 py-1 text-[10.5px] font-black ${style.softChip}`}
            >
              STEP {safeActive + 1} / {total}
            </span>
            <div className="flex items-center gap-1">
              {steps.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActive(idx)}
                  aria-label={`${idx + 1}단계로 이동`}
                  aria-current={idx === safeActive ? 'step' : undefined}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeActive
                      ? `w-5 ${accent === 'green' ? 'bg-[#1F6F5C]' : accent === 'amber' ? 'bg-[#B67A0C]' : 'bg-[#B8462A]'}`
                      : done.includes(idx)
                      ? `w-1.5 ${style.doneDot}`
                      : 'w-1.5 bg-[#DCD2C4]'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#F0E7DB]">
            <div
              className={`h-1 rounded-full transition-all ${
                accent === 'green' ? 'bg-[#1F6F5C]' : accent === 'amber' ? 'bg-[#B67A0C]' : 'bg-[#B8462A]'
              }`}
              style={{ width: `${((safeActive + 1) / total) * 100}%` }}
            />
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

      {allDone && (
        <div className="mt-2 flex items-center justify-center gap-1.5 rounded-xl bg-[#E8F2ED] px-3 py-2 text-[11.5px] font-extrabold text-[#1F6F5C]">
          <CheckCircle2 className="h-4 w-4" />
          {allDoneText}
        </div>
      )}
    </div>
  );
};

/**
 * 확장 레시피는 한 줄 요약(briefSteps)만 받기 때문에,
 * 마침표·줄바꿈 단위로 나눠 단계 목록으로 쓴다. (나뉘는 게 없으면 한 단계)
 */
export function splitBriefSteps(briefSteps?: string): string[] {
  if (!briefSteps) return [];
  const normalized = briefSteps.replace(/\s*\n+\s*/g, '\n');
  const pieces: string[] = [];
  normalized.split('\n').forEach((line) => {
    const trimmed = line.replace(/^\s*(?:[0-9]+[.)]|[-•·])\s*/, '').trim();
    if (!trimmed) return;
    // 마침표/물음표/느낌표 뒤에서 끊되, "1.5" 같은 소수점은 건드리지 않는다
    const sentences = trimmed.match(/[^.!?]+[.!?]?/g) || [trimmed];
    sentences.forEach((sentence) => {
      const clean = sentence.trim();
      if (clean) pieces.push(clean);
    });
  });
  return pieces.length > 0 ? pieces : [briefSteps.trim()];
}
