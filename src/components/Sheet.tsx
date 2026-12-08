import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: string;
}

/** 모바일에서는 아래에서 올라오는 시트, 데스크톱에서는 가운데 카드 */
export const Sheet: React.FC<SheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2622]/45 cm-fade" onClick={onClose} aria-hidden />
      <div
        className={`relative w-full ${maxWidth} cm-sheet cm-pop sm:mx-4`}
        role="dialog"
        aria-modal="true"
      >
        <div className="sticky top-0 z-10 flex items-start gap-3 px-5 pt-4 pb-3 bg-white/95 backdrop-blur rounded-t-[22px] border-b border-[#F3ECE2]">
          <div className="flex-1 min-w-0">
            {title ? (
              <h2 className="text-[17px] font-extrabold leading-tight text-[#2B2622]">{title}</h2>
            ) : null}
            {subtitle ? (
              <p className="mt-1 text-[12px] text-[#8B8176] leading-snug">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cm-btn cm-ghost h-8 w-8 shrink-0 !rounded-full"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-4 pb-[max(20px,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
};

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = '확인',
  cancelLabel = '취소',
  danger = false,
  onConfirm,
  onClose,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-6">
      <div className="absolute inset-0 bg-[#2B2622]/45 cm-fade" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-sm rounded-2xl bg-white p-5 cm-pop shadow-xl">
        <h3 className="text-[15px] font-extrabold text-[#2B2622]">{title}</h3>
        {description ? (
          <p className="mt-2 text-[12.5px] leading-relaxed text-[#8B8176] whitespace-pre-line">
            {description}
          </p>
        ) : null}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} className="cm-btn cm-ghost flex-1 h-11 text-[13px]">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`cm-btn flex-1 h-11 text-[13px] text-white ${
              danger ? 'bg-[#E2603C] hover:bg-[#CC5330]' : 'cm-primary'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ToastProps {
  message: string | null;
  onClose: () => void;
  /** 되돌리기 같은 짧은 동작 버튼 */
  actionLabel?: string;
  onAction?: () => void;
}

export const Toast: React.FC<ToastProps> = ({ message, onClose, actionLabel, onAction }) => {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onClose, actionLabel ? 5200 : 2400);
    return () => clearTimeout(timer);
  }, [message, onClose, actionLabel]);

  if (!message) return null;
  return (
    <div className="fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[70] flex justify-center px-4 sm:bottom-8">
      <div className="cm-pop flex items-center gap-2 rounded-full bg-[#2B2622] px-4 py-2.5 text-[12.5px] font-semibold text-white shadow-lg">
        <span>{message}</span>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={() => {
              onAction();
              onClose();
            }}
            className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-2.5 py-1 text-[12px] font-extrabold text-white hover:bg-white/25"
          >
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
