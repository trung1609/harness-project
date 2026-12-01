'use client';

import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  enterDndToastState,
  shouldSuppressToast,
  type ToastVariant,
} from './toast-dnd';

interface ToastItem {
  id: number;
  variant: ToastVariant;
  message: string;
}

interface ToastContextValue {
  toast: {
    success: (message: string) => void;
    error: (message: string) => void;
    info: (message: string) => void;
  };
  dndActive: boolean;
  suppressedCount: number;
  setDndActive: (active: boolean) => void;
  clearSuppressedCount: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let nextToastId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [dndActive, setDndActiveState] = useState(false);
  const [suppressedCount, setSuppressedCount] = useState(0);
  const dndRef = useRef(false);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const setDndActive = useCallback((active: boolean) => {
    dndRef.current = active;
    setDndActiveState(active);
    if (active) {
      const next = enterDndToastState();
      if (next.clearVisible) {
        setItems([]);
      }
      setSuppressedCount(next.suppressedCount);
    }
  }, []);

  const clearSuppressedCount = useCallback(() => {
    setSuppressedCount(0);
  }, []);

  const push = useCallback(
    (variant: ToastVariant, message: string) => {
      if (shouldSuppressToast(dndRef.current)) {
        setSuppressedCount((prev) => prev + 1);
        return;
      }
      const id = nextToastId++;
      setItems((prev) => [...prev.slice(-4), { id, variant, message }]);
      window.setTimeout(() => {
        dismiss(id);
      }, 4200);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      toast: {
        success: (msg) => push('success', msg),
        error: (msg) => push('error', msg),
        info: (msg) => push('info', msg),
      },
      dndActive,
      suppressedCount,
      setDndActive,
      clearSuppressedCount,
    }),
    [clearSuppressedCount, dndActive, push, setDndActive, suppressedCount],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 top-4 z-[100] mx-auto flex max-w-sm flex-col gap-2.5 sm:inset-x-auto sm:right-4 sm:w-full"
      >
        {items.map((item) => {
          const style =
            item.variant === 'error'
              ? 'border-rose-200 bg-[var(--surface-card)] text-rose-900 dark:border-rose-900/60 dark:text-rose-200'
              : item.variant === 'success'
                ? 'border-emerald-200 bg-[var(--surface-card)] text-emerald-900 dark:border-emerald-900/60 dark:text-emerald-200'
                : 'border-blue-200 bg-[var(--surface-card)] text-slate-900 dark:border-blue-900/60 dark:text-slate-100';

          const Icon =
            item.variant === 'error'
              ? AlertCircle
              : item.variant === 'success'
                ? CheckCircle2
                : Info;

          const iconColor =
            item.variant === 'error'
              ? 'text-rose-600 dark:text-rose-400'
              : item.variant === 'success'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-blue-600 dark:text-blue-400';

          return (
            <div
              key={item.id}
              role="alert"
              className={`animate-modal-in pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-lg ${style}`}
            >
              <Icon className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${iconColor}`} strokeWidth={2} />
              <p className="flex-1 text-sm font-medium leading-snug">
                {item.message}
              </p>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => dismiss(item.id)}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx.toast;
}

export function useToastDnd() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToastDnd must be used within ToastProvider');
  }
  return {
    dndActive: ctx.dndActive,
    suppressedCount: ctx.suppressedCount,
    setDndActive: ctx.setDndActive,
    clearSuppressedCount: ctx.clearSuppressedCount,
  };
}
