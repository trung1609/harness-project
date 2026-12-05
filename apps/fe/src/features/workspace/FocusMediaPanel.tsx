'use client';

import {
  Bookmark,
  ClipboardPaste,
  ExternalLink,
  Maximize2,
  Minimize2,
  Music,
  PanelRightClose,
  Play,
  Radio,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  buildYouTubeCommandPayload,
  clampFocusMediaVolume,
  EXTERNAL_MUSIC_SERVICES,
  isSpotifyCompactEmbed,
  loadActiveFocusMedia,
  loadFocusMediaVolume,
  loadSavedFocusMedia,
  parseFocusMediaUrl,
  saveActiveFocusMedia,
  saveFocusMediaList,
  saveFocusMediaVolume,
  upsertFocusMediaItem,
  type SavedFocusMediaItem,
} from './focus-media-links';

interface FocusMediaPanelProps {
  hidden?: boolean;
  onHide?: () => void;
  onActiveMediaChange?: (media: SavedFocusMediaItem | null) => void;
}

const YOUTUBE_VOLUME_PRESETS = [15, 35, 60, 100] as const;

function buildEmbedIframeSrc(media: SavedFocusMediaItem): string {
  if (media.provider !== 'youtube' || typeof window === 'undefined') {
    return media.embedUrl;
  }
  try {
    const url = new URL(media.embedUrl);
    if (!url.searchParams.has('enablejsapi')) {
      url.searchParams.set('enablejsapi', '1');
    }
    url.searchParams.set('origin', window.location.origin);
    return url.toString();
  } catch {
    return media.embedUrl;
  }
}

export function FocusMediaPanel({
  hidden = false,
  onHide,
  onActiveMediaChange,
}: FocusMediaPanelProps) {
  const [favorites, setFavorites] = useState<SavedFocusMediaItem[]>(loadSavedFocusMedia);
  const [activeMedia, setActiveMedia] = useState<SavedFocusMediaItem | null>(
    loadActiveFocusMedia,
  );
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [volume, setVolume] = useState<number>(loadFocusMediaVolume);
  const [muted, setMuted] = useState(false);
  const [expandedPlayer, setExpandedPlayer] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const loadRetryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    volumeRef.current = volume;
    mutedRef.current = muted;
  }, [muted, volume]);

  useEffect(() => {
    onActiveMediaChange?.(activeMedia);
  }, [activeMedia, onActiveMediaChange]);

  useEffect(() => {
    return () => {
      if (loadRetryTimerRef.current !== null) {
        window.clearTimeout(loadRetryTimerRef.current);
      }
    };
  }, []);

  function syncYouTubeAudio(
    media: SavedFocusMediaItem | null,
    nextVol: number,
    nextMuted: boolean,
  ) {
    if (!media || media.provider !== 'youtube') return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      const targetOrigin = new URL(media.embedUrl).origin;
      win.postMessage(JSON.stringify({ event: 'listening' }), targetOrigin);
      win.postMessage(buildYouTubeCommandPayload('setVolume', [nextVol]), targetOrigin);
      win.postMessage(
        buildYouTubeCommandPayload(nextMuted || nextVol === 0 ? 'mute' : 'unMute'),
        targetOrigin,
      );
    } catch {
      // Ignore cross-origin frame timing issues.
    }
  }

  function handleVolumeChange(rawVol: number) {
    const clamped = clampFocusMediaVolume(rawVol);
    const nextMuted = clamped === 0;
    setVolume(clamped);
    setMuted(nextMuted);
    saveFocusMediaVolume(clamped);
    syncYouTubeAudio(activeMedia, clamped, nextMuted);
  }

  function handleToggleMute() {
    const nextMuted = !muted;
    const restoredVol = !nextMuted && volume === 0 ? 40 : volume;
    if (restoredVol !== volume) {
      setVolume(restoredVol);
      saveFocusMediaVolume(restoredVol);
    }
    setMuted(nextMuted);
    syncYouTubeAudio(activeMedia, restoredVol, nextMuted);
  }

  function selectActiveMedia(item: SavedFocusMediaItem | null) {
    setActiveMedia(item);
    saveActiveFocusMedia(item);
    if (!item) {
      setExpandedPlayer(false);
    }
  }

  async function handlePasteFromClipboard() {
    setErrorMsg(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.readText !== 'function'
    ) {
      setErrorMsg('Trình duyệt không hỗ trợ đọc clipboard tự động — hãy bấm Ctrl+V vào ô nhập.');
      urlInputRef.current?.focus();
      return;
    }
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setErrorMsg('Clipboard đang trống. Hãy copy link YouTube hoặc Spotify trước.');
        urlInputRef.current?.focus();
        return;
      }
      setUrlInput(text);
      urlInputRef.current?.focus();
    } catch {
      setErrorMsg('Trình duyệt chưa cấp quyền clipboard — hãy bấm Ctrl+V trực tiếp vào ô nhập.');
      urlInputRef.current?.focus();
    }
  }

  function applyMediaAction(saveToFavorites: boolean) {
    const parsed = parseFocusMediaUrl(urlInput);
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }
    setErrorMsg(null);

    if (saveToFavorites) {
      const { next, saved } = upsertFocusMediaItem(
        favorites,
        parsed.data,
        titleInput,
      );
      setFavorites(next);
      saveFocusMediaList(next);
      selectActiveMedia(saved);
    } else {
      const existing = favorites.find(
        (f) => f.embedUrl === parsed.data.embedUrl,
      );
      if (existing) {
        selectActiveMedia(existing);
      } else {
        const cleanTitle =
          titleInput.trim().slice(0, 80) || parsed.data.defaultTitle;
        selectActiveMedia({
          id: `temp-${Date.now()}`,
          title: cleanTitle,
          provider: parsed.data.provider,
          embedUrl: parsed.data.embedUrl,
          externalUrl: parsed.data.externalUrl,
          createdAt: Date.now(),
        });
      }
    }

    setUrlInput('');
    setTitleInput('');
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    applyMediaAction(false);
  }

  function handleSaveCurrentToFavorites() {
    if (!activeMedia) return;
    const { next, saved } = upsertFocusMediaItem(
      favorites,
      {
        provider: activeMedia.provider,
        embedUrl: activeMedia.embedUrl,
        externalUrl: activeMedia.externalUrl,
        defaultTitle: activeMedia.title,
      },
      activeMedia.title,
    );
    setFavorites(next);
    saveFocusMediaList(next);
    selectActiveMedia(saved);
  }

  function handleRemoveFavorite(id: string) {
    const next = favorites.filter((item) => item.id !== id);
    setFavorites(next);
    saveFocusMediaList(next);
    setConfirmDeleteId(null);
    if (activeMedia?.id === id) {
      selectActiveMedia(null);
    }
  }

  const isCurrentSaved = Boolean(
    activeMedia && favorites.some((f) => f.embedUrl === activeMedia.embedUrl),
  );
  const displayedVolume = muted ? 0 : volume;
  const isExpandedVisible = expandedPlayer && !hidden;

  const playerContent = activeMedia ? (
    <div
      className={
        isExpandedVisible
          ? 'w-full max-w-3xl space-y-3 rounded-3xl border border-slate-200 bg-[var(--surface-card)] p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900'
          : 'space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Radio className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" strokeWidth={2} />
          <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
            {activeMedia.title}
          </span>
          <span className="shrink-0 rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {activeMedia.provider === 'youtube' ? 'YouTube' : 'Spotify'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!isCurrentSaved && (
            <button
              type="button"
              onClick={handleSaveCurrentToFavorites}
              title="Lưu vào danh sách yêu thích"
              aria-label="Lưu vào danh sách yêu thích"
              className="rounded-lg p-1 text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60"
            >
              <Bookmark className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpandedPlayer((v) => !v)}
            title={isExpandedVisible ? 'Thu gọn về cột bên' : 'Phóng rộng trình phát'}
            aria-label={isExpandedVisible ? 'Thu gọn về cột bên' : 'Phóng rộng trình phát'}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            {isExpandedVisible ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={2} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={2} />
            )}
          </button>
          <a
            href={activeMedia.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Mở trang gốc ở tab mới"
            aria-label="Mở trang gốc ở tab mới"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
          </a>
          <button
            type="button"
            onClick={() => selectActiveMedia(null)}
            title="Đóng trình phát"
            aria-label="Đóng trình phát"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>
      </div>

      <iframe
        ref={iframeRef}
        key={activeMedia.embedUrl}
        src={buildEmbedIframeSrc(activeMedia)}
        onLoad={() => {
          syncYouTubeAudio(activeMedia, volumeRef.current, mutedRef.current);
          if (loadRetryTimerRef.current !== null) {
            window.clearTimeout(loadRetryTimerRef.current);
          }
          loadRetryTimerRef.current = window.setTimeout(() => {
            syncYouTubeAudio(activeMedia, volumeRef.current, mutedRef.current);
          }, 450);
        }}
        title={`Trình phát ${activeMedia.title}`}
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        className={
          activeMedia.provider === 'youtube'
            ? 'aspect-video w-full rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-800'
            : isSpotifyCompactEmbed(activeMedia.embedUrl)
              ? 'h-[152px] w-full rounded-xl border border-slate-200 dark:border-slate-800'
              : 'h-[352px] w-full rounded-xl border border-slate-200 dark:border-slate-800'
        }
      />

      {activeMedia.provider === 'youtube' ? (
        <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleToggleMute}
              title={muted || volume === 0 ? 'Bật lại tiếng YouTube' : 'Tắt tiếng YouTube'}
              aria-label={muted || volume === 0 ? 'Bật lại tiếng YouTube' : 'Tắt tiếng YouTube'}
              className="rounded-lg p-1 text-slate-600 transition-colors hover:bg-slate-100 hover:text-blue-600 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4 text-slate-400" strokeWidth={2} />
              ) : (
                <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
              )}
            </button>
            <input
              type="range"
              aria-label="Âm lượng nhạc YouTube"
              min={0}
              max={100}
              value={displayedVolume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-blue-600"
            />
            <span className="w-9 text-right font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
              {displayedVolume}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400 dark:text-slate-500">
              Mức âm nhanh:
            </span>
            <div className="flex items-center gap-1">
              {YOUTUBE_VOLUME_PRESETS.map((preset) => {
                const active = !muted && volume === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleVolumeChange(preset)}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {preset}%
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <p className="text-[10px] text-slate-500 dark:text-slate-400">
          Mẹo: Nếu trình duyệt chưa đăng nhập Spotify, trình nhúng phát nghe thử 30 giây. Bấm biểu tượng mở trang gốc để nghe đầy đủ.
        </p>
      )}
    </div>
  ) : null;

  return (
    <section
      aria-label="Khung nhạc và liên kết ngoài"
      aria-hidden={hidden || undefined}
      className={
        hidden
          ? 'pointer-events-none fixed -left-[9999px] top-0 h-[240px] w-[360px] overflow-hidden opacity-0'
          : 'flex flex-col gap-4 rounded-3xl border border-slate-200 bg-[var(--surface-card)] p-5 shadow-sm sm:p-6 lg:col-span-2 xl:col-span-1 dark:border-slate-800 dark:bg-slate-900'
      }
    >
      {/* Header + Quick External Links */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Music className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={2} />
            Nhạc &amp; Liên kết ngoài
          </h3>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Ẩn khung vẫn giữ nhạc chạy ngầm · Dán link YouTube / Spotify để nghe ngay
          </p>
        </div>
        {onHide && (
          <button
            type="button"
            onClick={onHide}
            title="Ẩn khung nhạc (nhạc vẫn chạy ngầm)"
            aria-label="Ẩn khung nhạc (nhạc vẫn chạy ngầm)"
            className="rounded-xl p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <PanelRightClose className="h-4 w-4" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Quick Open External Interfaces */}
      <div className="grid grid-cols-3 gap-2">
        {EXTERNAL_MUSIC_SERVICES.map((svc) => (
          <a
            key={svc.id}
            href={svc.url}
            target="_blank"
            rel="noopener noreferrer"
            title={svc.hint}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
          >
            <span className="truncate">{svc.label}</span>
            <ExternalLink className="h-3 w-3 shrink-0 opacity-70" strokeWidth={2} />
          </a>
        ))}
      </div>

      {/* Link Input & Save Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
      >
        <label htmlFor="focus-media-url-input" className="sr-only">
          Đường dẫn YouTube hoặc Spotify
        </label>
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <input
              ref={urlInputRef}
              id="focus-media-url-input"
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Dán link YouTube hoặc Spotify (video, playlist, track)..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-8 pl-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            {urlInput && (
              <button
                type="button"
                onClick={() => {
                  setUrlInput('');
                  setErrorMsg(null);
                  urlInputRef.current?.focus();
                }}
                aria-label="Xóa đường dẫn đang nhập"
                title="Xóa"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handlePasteFromClipboard()}
            aria-label="Dán link từ clipboard"
            title="Dán link từ clipboard"
            className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-700"
          >
            <ClipboardPaste className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <label htmlFor="focus-media-title-input" className="sr-only">
          Tên gợi nhớ cho liên kết nhạc
        </label>
        <input
          id="focus-media-title-input"
          type="text"
          maxLength={80}
          value={titleInput}
          onChange={(e) => setTitleInput(e.target.value)}
          placeholder="Tên gợi nhớ (tuỳ chọn, vd: Lofi học bài)..."
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />

        {errorMsg && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {errorMsg}
          </p>
        )}

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="submit"
            disabled={!urlInput.trim()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" strokeWidth={2} />
            Phát ngay
          </button>
          <button
            type="button"
            disabled={!urlInput.trim()}
            onClick={() => applyMediaAction(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-45 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
          >
            <Bookmark className="h-3.5 w-3.5" strokeWidth={2} />
            Lưu &amp; phát
          </button>
        </div>
      </form>

      {/* Embedded Player (stable wrapper preserves iframe playback across expand/collapse) */}
      {activeMedia ? (
        <>
          {isExpandedVisible ? (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-blue-200 bg-blue-50/70 px-3.5 py-3 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
              <span className="truncate font-medium">
                Đang mở lớn: {activeMedia.title}
              </span>
              <button
                type="button"
                onClick={() => setExpandedPlayer(false)}
                className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                Thu gọn
              </button>
            </div>
          ) : null}
          <div
            className={
              isExpandedVisible
                ? 'fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs'
                : ''
            }
            onClick={(e) => {
              if (isExpandedVisible && e.target === e.currentTarget) {
                setExpandedPlayer(false);
              }
            }}
          >
            {playerContent}
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
          Dán link video/playlist YouTube hoặc Spotify ở trên để phát trực tiếp trong không gian tập trung, không cần chuyển tab.
        </div>
      )}

      {/* Saved Favorites List */}
      <div className="flex flex-1 flex-col rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Bookmark className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
            Link nhạc yêu thích ({favorites.length})
          </p>
        </div>

        {favorites.length > 0 ? (
          <ul className="space-y-1.5 overflow-y-auto">
            {favorites.map((item) => {
              const isPlaying = activeMedia?.embedUrl === item.embedUrl;
              const isConfirmingDelete = confirmDeleteId === item.id;
              return (
                <li
                  key={item.id}
                  className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 transition-colors ${
                    isPlaying
                      ? 'border-blue-600 bg-blue-50/90 dark:border-blue-500 dark:bg-blue-950/50'
                      : 'border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectActiveMedia(item)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <Play
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isPlaying
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-400'
                      }`}
                      strokeWidth={2}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      <span className="block text-[10px] uppercase tracking-wide text-slate-400">
                        {item.provider === 'youtube' ? 'YouTube' : 'Spotify'}
                      </span>
                    </span>
                  </button>

                  {isConfirmingDelete ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleRemoveFavorite(item.id)}
                        aria-label={`Xác nhận xóa ${item.title}`}
                        className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                      >
                        Xóa
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        aria-label={`Hủy xóa ${item.title}`}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <>
                      <a
                        href={item.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Mở trang gốc"
                        aria-label={`Mở ${item.title} ở tab mới`}
                        className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </a>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        title="Xóa khỏi yêu thích"
                        aria-label={`Xóa ${item.title} khỏi yêu thích`}
                        className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">
            Chưa có link nhạc nào được lưu. Dán link ở trên rồi bấm &quot;Lưu &amp; phát&quot; để dùng lại cho các phiên sau.
          </p>
        )}
      </div>
    </section>
  );
}
