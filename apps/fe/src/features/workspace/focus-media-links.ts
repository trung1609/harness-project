export type FocusMediaProvider = 'youtube' | 'spotify';

export interface ParsedFocusMedia {
  provider: FocusMediaProvider;
  embedUrl: string;
  externalUrl: string;
  defaultTitle: string;
}

export interface SavedFocusMediaItem {
  id: string;
  title: string;
  provider: FocusMediaProvider;
  embedUrl: string;
  externalUrl: string;
  createdAt: number;
}

export type ParseFocusMediaResult =
  | { ok: true; data: ParsedFocusMedia }
  | { ok: false; error: string };

export const FOCUS_MEDIA_FAVORITES_KEY = 'notebook_focus_media_favorites';
export const FOCUS_MEDIA_ACTIVE_KEY = 'notebook_focus_media_active';
export const FOCUS_MEDIA_VISIBLE_KEY = 'notebook_focus_media_visible';
export const FOCUS_MEDIA_VOLUME_KEY = 'notebook_focus_media_volume';
export const DEFAULT_FOCUS_MEDIA_VOLUME = 40;

export const EXTERNAL_MUSIC_SERVICES: Array<{
  id: string;
  label: string;
  provider: FocusMediaProvider;
  url: string;
  hint: string;
}> = [
  {
    id: 'youtube',
    label: 'YouTube',
    provider: 'youtube',
    url: 'https://www.youtube.com',
    hint: 'Mở YouTube ở tab mới',
  },
  {
    id: 'youtube_music',
    label: 'YT Music',
    provider: 'youtube',
    url: 'https://music.youtube.com',
    hint: 'Mở YouTube Music ở tab mới',
  },
  {
    id: 'spotify',
    label: 'Spotify',
    provider: 'spotify',
    url: 'https://open.spotify.com',
    hint: 'Mở Spotify ở tab mới',
  },
];

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const SPOTIFY_HOSTS = new Set(['open.spotify.com']);

const VALID_YT_ID = /^[A-Za-z0-9_-]{6,64}$/;
const VALID_SPOTIFY_KIND = /^(track|album|playlist|episode|show|artist)$/;
const VALID_SPOTIFY_ID = /^[A-Za-z0-9]{10,40}$/;

function normalizeInputUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Parses and allowlist-validates a YouTube or Spotify URL into a safe embed URL.
 */
export function parseFocusMediaUrl(rawInput: string): ParseFocusMediaResult {
  const url = normalizeInputUrl(rawInput);
  if (!url) {
    return {
      ok: false,
      error: 'Vui lòng dán đường dẫn YouTube hoặc Spotify hợp lệ.',
    };
  }

  const host = url.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host)) {
    const segments = url.pathname.split('/').filter(Boolean);
    let videoId: string | null = null;

    if (host === 'youtu.be') {
      if (segments[0] && VALID_YT_ID.test(segments[0])) {
        videoId = segments[0];
      }
    } else if (url.pathname === '/watch') {
      const v = url.searchParams.get('v');
      if (v && VALID_YT_ID.test(v)) videoId = v;
    } else if (
      segments.length >= 2 &&
      (segments[0] === 'embed' || segments[0] === 'live' || segments[0] === 'shorts') &&
      VALID_YT_ID.test(segments[1])
    ) {
      if (segments[1] !== 'videoseries') {
        videoId = segments[1];
      }
    }

    const rawList = url.searchParams.get('list');
    const listId = rawList && VALID_YT_ID.test(rawList) ? rawList : null;

    if (!videoId && !listId) {
      return {
        ok: false,
        error: 'Link YouTube cần trỏ tới một video hoặc playlist cụ thể (ví dụ: watch?v=... hoặc playlist?list=...).',
      };
    }

    const embedUrl = videoId
      ? listId
        ? `https://www.youtube-nocookie.com/embed/${videoId}?list=${encodeURIComponent(listId)}&rel=0&enablejsapi=1`
        : `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&enablejsapi=1`
      : `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(listId as string)}&rel=0&enablejsapi=1`;

    const isYtMusic = host === 'music.youtube.com';
    const defaultTitle = isYtMusic
      ? listId && !videoId
        ? 'Playlist YouTube Music'
        : 'Nhạc YouTube Music'
      : listId && !videoId
        ? 'Playlist YouTube'
        : 'Video YouTube';

    return {
      ok: true,
      data: {
        provider: 'youtube',
        embedUrl,
        externalUrl: `https://${host}${url.pathname}${url.search}`,
        defaultTitle,
      },
    };
  }

  if (SPOTIFY_HOSTS.has(host)) {
    const segments = url.pathname.split('/').filter(Boolean);
    const cleaned =
      segments[0] === 'embed'
        ? segments.slice(1)
        : segments[0]?.startsWith('intl-')
          ? segments.slice(1)
          : segments;

    const kind = cleaned[0] ?? '';
    const id = cleaned[1] ?? '';

    if (!VALID_SPOTIFY_KIND.test(kind) || !VALID_SPOTIFY_ID.test(id)) {
      return {
        ok: false,
        error: 'Link Spotify cần là track, album, playlist, show hoặc episode hợp lệ.',
      };
    }

    const kindLabels: Record<string, string> = {
      playlist: 'Playlist Spotify',
      album: 'Album Spotify',
      track: 'Bài hát Spotify',
      episode: 'Podcast Spotify',
      show: 'Show Spotify',
      artist: 'Nghệ sĩ Spotify',
    };

    return {
      ok: true,
      data: {
        provider: 'spotify',
        embedUrl: `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator`,
        externalUrl: `https://open.spotify.com/${kind}/${id}`,
        defaultTitle: kindLabels[kind] ?? 'Spotify',
      },
    };
  }

  return {
    ok: false,
    error: 'Hiện hỗ trợ nhúng link từ YouTube (youtube.com, youtu.be, music.youtube.com) và Spotify (open.spotify.com).',
  };
}

export function isSpotifyCompactEmbed(embedUrl: string): boolean {
  return /open\.spotify\.com\/embed\/(track|episode)\//.test(embedUrl);
}

function normalizeSavedItem(raw: unknown): SavedFocusMediaItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<SavedFocusMediaItem>;
  if (
    typeof item.id !== 'string' ||
    typeof item.title !== 'string' ||
    (item.provider !== 'youtube' && item.provider !== 'spotify') ||
    typeof item.embedUrl !== 'string' ||
    typeof item.externalUrl !== 'string'
  ) {
    return null;
  }
  const reparsed = parseFocusMediaUrl(item.externalUrl);
  if (!reparsed.ok) return null;
  const legacyYtEmbed = reparsed.data.embedUrl.replace('&enablejsapi=1', '');
  if (item.embedUrl !== reparsed.data.embedUrl && item.embedUrl !== legacyYtEmbed) {
    return null;
  }
  return {
    id: item.id,
    title: item.title,
    provider: item.provider,
    embedUrl: reparsed.data.embedUrl,
    externalUrl: reparsed.data.externalUrl,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
  };
}

export function loadSavedFocusMedia(): SavedFocusMediaItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FOCUS_MEDIA_FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeSavedItem)
      .filter((item): item is SavedFocusMediaItem => item !== null)
      .slice(0, 30);
  } catch {
    return [];
  }
}

export function saveFocusMediaList(items: SavedFocusMediaItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      FOCUS_MEDIA_FAVORITES_KEY,
      JSON.stringify(items.slice(0, 30)),
    );
  } catch {
    // Ignore storage quota issues.
  }
}

export function upsertFocusMediaItem(
  items: SavedFocusMediaItem[],
  media: ParsedFocusMedia,
  customTitle?: string,
  nowMs = Date.now(),
): { next: SavedFocusMediaItem[]; saved: SavedFocusMediaItem } {
  const cleanTitle = (customTitle ?? '').trim().slice(0, 80) || media.defaultTitle;
  const existingIdx = items.findIndex((i) => i.embedUrl === media.embedUrl);
  if (existingIdx >= 0) {
    const updated: SavedFocusMediaItem = {
      ...items[existingIdx],
      title: cleanTitle,
      externalUrl: media.externalUrl,
    };
    const next = [updated, ...items.filter((_, idx) => idx !== existingIdx)];
    return { next, saved: updated };
  }
  const created: SavedFocusMediaItem = {
    id: `${media.provider}-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    provider: media.provider,
    embedUrl: media.embedUrl,
    externalUrl: media.externalUrl,
    createdAt: nowMs,
  };
  return {
    next: [created, ...items].slice(0, 30),
    saved: created,
  };
}

export function loadActiveFocusMedia(): SavedFocusMediaItem | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FOCUS_MEDIA_ACTIVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return normalizeSavedItem(parsed);
  } catch {
    return null;
  }
}

export function clampFocusMediaVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FOCUS_MEDIA_VOLUME;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function loadFocusMediaVolume(): number {
  if (typeof window === 'undefined') return DEFAULT_FOCUS_MEDIA_VOLUME;
  try {
    const raw = window.localStorage.getItem(FOCUS_MEDIA_VOLUME_KEY);
    if (raw === null) return DEFAULT_FOCUS_MEDIA_VOLUME;
    return clampFocusMediaVolume(Number(raw));
  } catch {
    return DEFAULT_FOCUS_MEDIA_VOLUME;
  }
}

export function saveFocusMediaVolume(volume: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      FOCUS_MEDIA_VOLUME_KEY,
      String(clampFocusMediaVolume(volume)),
    );
  } catch {
    // Ignore storage quota issues.
  }
}

export function buildYouTubeCommandPayload(
  func: 'setVolume' | 'mute' | 'unMute',
  args: unknown[] = [],
): string {
  return JSON.stringify({ event: 'command', func, args });
}

export function saveActiveFocusMedia(item: SavedFocusMediaItem | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!item) {
      window.localStorage.removeItem(FOCUS_MEDIA_ACTIVE_KEY);
    } else {
      window.localStorage.setItem(FOCUS_MEDIA_ACTIVE_KEY, JSON.stringify(item));
    }
  } catch {
    // Ignore storage quota issues.
  }
}
