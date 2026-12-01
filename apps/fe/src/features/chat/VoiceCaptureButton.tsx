'use client';

import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface VoiceCaptureButtonProps {
  disabled?: boolean;
  onRecorded: (file: File) => void;
  onError?: (msg: string) => void;
}

const MAX_RECORD_SECONDS = 120;

export function VoiceCaptureButton({
  disabled = false,
  onRecorded,
  onError,
}: VoiceCaptureButtonProps) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  function cleanupStream() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
  }

  useEffect(() => {
    return () => {
      cleanupStream();
    };
  }, []);

  async function startRecording() {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onError?.('Trình duyệt hiện tại chưa hỗ trợ ghi âm trực tiếp.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const mimeType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        const finalMime = (recorder.mimeType || mimeType || 'audio/webm')
          .split(';', 1)[0]
          .trim();
        const ext = finalMime.includes('mp4')
          ? 'm4a'
          : finalMime.includes('ogg')
            ? 'ogg'
            : 'webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        cleanupStream();
        setRecording(false);
        setElapsedSec(0);
        if (blob.size > 0) {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          onRecorded(new File([blob], `voice-${stamp}.${ext}`, { type: finalMime }));
        }
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setElapsedSec(0);

      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS && recorderRef.current?.state === 'recording') {
            recorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch {
      cleanupStream();
      setRecording(false);
      onError?.('Không thể truy cập micro. Hãy cấp quyền micro cho trình duyệt.');
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    } else {
      cleanupStream();
      setRecording(false);
      setElapsedSec(0);
    }
  }

  if (recording) {
    const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const secs = String(elapsedSec % 60).padStart(2, '0');
    return (
      <button
        type="button"
        onClick={stopRecording}
        aria-label="Dừng ghi âm và đính kèm"
        title="Nhấn để dừng ghi âm"
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700"
      >
        <Square className="size-3.5 fill-current" strokeWidth={2} />
        <span className="font-mono">{mins}:{secs}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void startRecording()}
      aria-label="Ghi âm giọng nói thành công việc hoặc ghi chú"
      title="Ghi âm nhanh (tối đa 120 giây)"
      className="flex size-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-45 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-blue-400"
    >
      <Mic aria-hidden="true" className="size-4" strokeWidth={1.75} />
    </button>
  );
}
