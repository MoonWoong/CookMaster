import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  Award,
  Clock,
  Sparkles,
} from 'lucide-react';
import { extractMinutesFromStep, formatTimer } from '../utils/recipeLogic';

interface CookingGuideModalProps {
  recipe: {
    title: string;
    steps: string[];
    ingredients: string[];
  } | null;
  onClose: () => void;
  /** 마지막 단계까지 끝냈을 때(=요리를 마쳤을 때) 호출된다 */
  onComplete?: () => void;
}

export const CookingGuideModal: React.FC<CookingGuideModalProps> = ({
  recipe,
  onClose,
  onComplete,
}) => {
  if (!recipe) return null;

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerActive, setTimerActive] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const currentStep = recipe.steps[currentStepIndex] || '';
  const totalSteps = Math.max(1, recipe.steps.length);

  // Auto-detect minutes when step changes
  useEffect(() => {
    const detectedMinutes = extractMinutesFromStep(currentStep);
    if (detectedMinutes) {
      setTimerSeconds(detectedMinutes * 60);
      setTimerActive(false);
    } else {
      setTimerSeconds(0);
      setTimerActive(false);
    }
    stopSpeaking();
  }, [currentStepIndex, currentStep]);

  // Timer interval
  useEffect(() => {
    let interval: any = null;
    if (timerActive && timerSeconds > 0) {
      interval = setInterval(() => {
        setTimerSeconds((prev) => {
          if (prev <= 1) {
            playChime();
            setTimerActive(false);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [timerActive, timerSeconds]);

  // Audio chime using Web Audio API
  const playChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15); // A5

      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.8);
    } catch (e) {
      console.warn('Audio chime error:', e);
    }
  };

  const stopSpeaking = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const handleSpeakCurrentStep = async () => {
    if (isSpeaking) {
      stopSpeaking();
      return;
    }

    setIsSpeaking(true);

    try {
      // First attempt: Gemini TTS API
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `${currentStepIndex + 1}단계: ${currentStep}`,
          voiceName: 'Kore',
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.audioBase64) {
          const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
          audioRef.current = audio;
          audio.onended = () => setIsSpeaking(false);
          audio.onerror = () => fallbackWebSpeech();
          await audio.play();
          return;
        }
      }
    } catch (e) {
      console.warn('Backend TTS unavailable, falling back to browser speech:', e);
    }

    fallbackWebSpeech();
  };

  const fallbackWebSpeech = () => {
    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(currentStep);
      utterance.lang = 'ko-KR';
      utterance.rate = 0.95;
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    } else {
      setIsSpeaking(false);
    }
  };

  const handleNext = () => {
    if (currentStepIndex < totalSteps - 1) {
      setCurrentStepIndex((prev) => prev + 1);
    } else {
      setIsFinished(true);
      playChime();
    }
  };

  const handlePrev = () => {
    if (isFinished) {
      setIsFinished(false);
      return;
    }
    if (currentStepIndex > 0) {
      setCurrentStepIndex((prev) => prev - 1);
    }
  };

  const closeWithFinish = () => {
    stopSpeaking();
    if (isFinished && onComplete) onComplete();
    else onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B2622]/60 p-3 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-[#E4DCCF] bg-[#FAF6EF] shadow-2xl">
        {/* 헤더 — 앱 본체와 같은 크림/에메랄드 톤 */}
        <div className="flex items-start justify-between gap-2 bg-[#1F6F5C] px-4 py-3.5 text-white">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <Sparkles className="h-4.5 w-4.5 text-white" />
            </div>
            <div className="min-w-0">
              <span className="block text-[12px] font-bold tracking-wide text-white/70">
                스마트 주방 쿡 어시스턴트
              </span>
              <h3 className="mt-0.5 line-clamp-2 text-[15px] font-black leading-snug">
                {recipe.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            aria-label="닫기"
            onClick={closeWithFinish}
            className="shrink-0 rounded-xl bg-white/10 p-2 text-white/90 transition-all hover:bg-white/20"
            title="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 진행 바 */}
        <div className="h-1.5 w-full bg-[#EFE7DA]">
          <div
            className="h-1.5 bg-[#E2603C] transition-all duration-300"
            style={{
              width: isFinished ? '100%' : `${((currentStepIndex + 1) / totalSteps) * 100}%`,
            }}
          />
        </div>

        {/* 본문 */}
        <div className="flex-1 overflow-y-auto px-4 py-5">
          {!isFinished ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-[#E8F2ED] px-3 py-1 text-[12px] font-black text-[#1F6F5C]">
                  STEP {currentStepIndex + 1} / {totalSteps}
                </span>

                <button
                  type="button"
                  onClick={handleSpeakCurrentStep}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[12px] font-bold transition-all ${
                    isSpeaking
                      ? 'border border-[#F4E3BC] bg-[#FDF3DC] text-[#B67A0C] animate-pulse'
                      : 'bg-white text-[#5A5249] hover:bg-[#F2EBE0]'
                  }`}
                >
                  {isSpeaking ? (
                    <>
                      <VolumeX className="h-4 w-4" />
                      <span>음성 중지</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-4 w-4 text-[#1F6F5C]" />
                      <span>음성으로 읽기</span>
                    </>
                  )}
                </button>
              </div>

              <div className="rounded-2xl border border-[#ECE2D4] bg-white p-5">
                <p className="text-[17px] font-bold leading-relaxed text-[#2B2622] sm:text-[19px]">
                  {currentStep}
                </p>
              </div>

              {/* 키친 타이머 — 버튼 4개가 한 줄에 */}
              <div className="rounded-2xl border border-[#D3E6DD] bg-[#E8F2ED]/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D3E6DD] bg-white text-[#1F6F5C]">
                      <Clock className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="block text-[12px] font-bold text-[#7C8B85]">키친 타이머</span>
                      <span className="block font-mono text-[22px] font-black leading-tight tracking-wider text-[#2B2622]">
                        {formatTimer(timerSeconds)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setTimerActive(false);
                      setTimerSeconds(0);
                    }}
                    className="rounded-xl border border-[#D3E6DD] bg-white p-2 text-[#7C8B85] hover:bg-[#F7FBF9]"
                    title="타이머 리셋"
                    aria-label="타이머 리셋"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTimerActive(!timerActive)}
                    className={`flex h-9 items-center justify-center gap-1 whitespace-nowrap rounded-xl text-[12px] font-black text-white transition-all ${
                      timerActive ? 'bg-[#E2603C]' : 'bg-[#1F6F5C]'
                    }`}
                  >
                    {timerActive ? (
                      <>
                        <Pause className="h-3.5 w-3.5" /> 일시정지
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-white" /> 시작
                      </>
                    )}
                  </button>

                  {[1, 3, 5].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTimerSeconds((prev) => prev + m * 60)}
                      className="flex h-9 items-center justify-center whitespace-nowrap rounded-xl border border-[#D3E6DD] bg-white text-[12px] font-bold text-[#1F6F5C] hover:bg-[#F7FBF9]"
                    >
                      +{m}분
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* 완료 화면 */
            <div className="space-y-3 py-8 text-center">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl border border-[#D3E6DD] bg-[#E8F2ED] text-[#1F6F5C] shadow-sm">
                <Award className="h-10 w-10" />
              </div>
              <h4 className="text-[19px] font-black text-[#2B2622]">요리 완성! 🎉</h4>
              <p className="mx-auto max-w-md text-[13px] leading-relaxed text-[#6B6157]">
                맛있게 드세요. 쓴 재료가 있으면 다음 화면에서 한 번에 정리할 수 있어요.
              </p>
            </div>
          )}
        </div>

        {/* 하단 내비게이션 */}
        <div className="flex items-center justify-between gap-2 border-t border-[#EEE5D8] bg-white px-4 py-3">
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentStepIndex === 0 && !isFinished}
            className={`cm-btn flex h-10 items-center gap-1 whitespace-nowrap rounded-xl px-3.5 text-[12px] font-bold ${
              currentStepIndex === 0 && !isFinished
                ? 'cursor-not-allowed text-[#C3B8AA]'
                : 'border border-[#ECE2D4] bg-white text-[#5A5249] hover:bg-[#FAF6EF]'
            }`}
          >
            <ChevronLeft className="h-4 w-4" />
            <span>이전</span>
          </button>

          {!isFinished ? (
            <button
              type="button"
              onClick={handleNext}
              className="cm-btn flex h-10 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-[#1F6F5C] px-4 text-[12.5px] font-black text-white hover:bg-[#1A5E4E]"
            >
              <span>{currentStepIndex === totalSteps - 1 ? '요리 완성하기 🍽️' : '다음 단계'}</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={closeWithFinish}
              className="cm-btn flex h-10 flex-1 items-center justify-center whitespace-nowrap rounded-xl bg-[#1F6F5C] px-4 text-[12.5px] font-black text-white hover:bg-[#1A5E4E]"
            >
              쓴 재료 정리하기
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
