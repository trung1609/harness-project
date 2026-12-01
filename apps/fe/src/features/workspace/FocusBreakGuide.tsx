'use client';

import { Eye, Pause, Play, RotateCcw, Wind } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getBreathing478Step } from './focus-timer-state';

export function FocusBreakGuide() {
  const [guideTab, setGuideTab] = useState<'breath' | 'eyes'>('breath');
  const [breathRunning, setBreathRunning] = useState(false);
  const [breathSeconds, setBreathSeconds] = useState(0);
  const [eyeRunning, setEyeRunning] = useState(false);
  const [eyeLeft, setEyeLeft] = useState(20);

  useEffect(() => {
    if (!breathRunning) return;
    const id = window.setInterval(() => {
      setBreathSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [breathRunning]);

  const effectiveEyeRunning = eyeRunning && eyeLeft > 0;

  useEffect(() => {
    if (!effectiveEyeRunning) return;
    const id = window.setInterval(() => {
      setEyeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [effectiveEyeRunning]);

  const step = getBreathing478Step(breathSeconds);

  return (
    <div className="mb-5 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/35">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
          Thư giãn trong giờ nghỉ
        </span>
        <div className="inline-flex rounded-lg border border-emerald-200 bg-white p-0.5 dark:border-emerald-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setGuideTab('breath')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              guideTab === 'breath'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <Wind className="h-3 w-3" strokeWidth={2} />
            Thở 4-7-8
          </button>
          <button
            type="button"
            onClick={() => setGuideTab('eyes')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              guideTab === 'eyes'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <Eye className="h-3 w-3" strokeWidth={2} />
            Giãn mắt 20-20-20
          </button>
        </div>
      </div>

      {guideTab === 'breath' ? (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/50">
              <div
                style={{ transform: `scale(${breathRunning ? step.scale : 1})` }}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-600 font-mono text-sm font-bold text-white transition-transform duration-700"
              >
                {breathRunning ? `${step.secondsLeftInPhase}s` : '4·7·8'}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-emerald-950 dark:text-emerald-100">
                {breathRunning ? step.label : 'Nhịp thở 4s hít – 7s giữ – 8s thở ra'}
              </p>
              <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80">
                Giúp hạ nhịp tim và giảm căng thẳng sau phiên làm việc sâu
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBreathRunning((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              {breathRunning ? (
                <>
                  <Pause className="h-3.5 w-3.5" strokeWidth={2} />
                  Dừng
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" strokeWidth={2} />
                  Tập thở
                </>
              )}
            </button>
            {breathSeconds > 0 && (
              <button
                type="button"
                aria-label="Đặt lại nhịp thở"
                onClick={() => {
                  setBreathRunning(false);
                  setBreathSeconds(0);
                }}
                className="rounded-xl border border-emerald-200 bg-white p-1.5 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold text-emerald-950 dark:text-emerald-100">
              Quy tắc 20-20-20 bảo vệ thị lực
            </p>
            <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80">
              {eyeLeft === 0
                ? 'Tuyệt vời! Mắt bạn vừa được thư giãn xong.'
                : 'Nhìn vào một điểm cách ít nhất 6 mét (20 feet) trong 20 giây.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="min-w-[44px] text-center font-mono text-base font-bold text-emerald-700 dark:text-emerald-300">
              {eyeLeft}s
            </span>
            <button
              type="button"
              onClick={() => {
                if (eyeLeft === 0) {
                  setEyeLeft(20);
                  setEyeRunning(true);
                } else {
                  setEyeRunning(!effectiveEyeRunning);
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              {effectiveEyeRunning ? 'Tạm dừng' : eyeLeft === 0 ? 'Làm lại 20s' : 'Đếm 20s'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
