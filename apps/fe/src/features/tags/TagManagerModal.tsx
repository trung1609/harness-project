'use client';

import {
  Check,
  FileText,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createNotesApiClient, type NoteItem } from '../notes/notes-api';
import { stripHtmlPreview } from '../tasks/workspace-helpers';
import { TAG_COLOR_CLASSES, TAG_DOT_CLASSES } from './TagBadge';
import type { TagColor, TagItem } from './tags-api';

const notesApi = createNotesApiClient();

const COLORS: Array<{ value: TagColor; label: string }> = [
  { value: 'blue', label: 'Xanh dương' },
  { value: 'emerald', label: 'Xanh lá' },
  { value: 'amber', label: 'Vàng hổ phách' },
  { value: 'rose', label: 'Đỏ hồng' },
  { value: 'slate', label: 'Xám' },
];

interface TagManagerModalProps {
  open: boolean;
  tags: TagItem[];
  initialTagId?: string;
  onClose: () => void;
  onCreateTag: (name: string, color: TagColor) => Promise<TagItem | null>;
  onDeleteTag: (tagId: string) => Promise<void>;
  onAttachNoteTag?: (noteId: string, tagId: string) => Promise<void>;
  onDetachNoteTag?: (noteId: string, tagId: string) => Promise<void>;
}

export function TagManagerModal(props: TagManagerModalProps) {
  if (!props.open) return null;
  return (
    <TagManagerModalContent
      key={props.initialTagId || 'tag-manager'}
      {...props}
    />
  );
}

function TagManagerModalContent({
  tags,
  initialTagId,
  onClose,
  onCreateTag,
  onDeleteTag,
  onAttachNoteTag,
  onDetachNoteTag,
}: TagManagerModalProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<TagColor>('blue');
  const [saving, setSaving] = useState(false);

  const [selectedTagId, setSelectedTagId] = useState(
    () => initialTagId || tags[0]?.id || '',
  );
  const [allNotes, setAllNotes] = useState<NoteItem[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(true);
  const [noteQuery, setNoteQuery] = useState('');
  const [busyNoteId, setBusyNoteId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void notesApi
      .listNotes(1, 50)
      .then((res) => {
        if (!active) return;
        setAllNotes(res.items);
        setLoadingNotes(false);
      })
      .catch(() => {
        if (active) setLoadingNotes(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeTag = useMemo(
    () => tags.find((t) => t.id === selectedTagId) ?? tags[0] ?? null,
    [tags, selectedTagId],
  );

  const noteCountByTag = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of allNotes) {
      for (const tag of note.tags ?? []) {
        counts.set(tag.id, (counts.get(tag.id) ?? 0) + 1);
      }
    }
    return counts;
  }, [allNotes]);

  const filteredNotes = useMemo(() => {
    const q = noteQuery.trim().toLowerCase();
    const list = q
      ? allNotes.filter(
          (n) =>
            n.title.toLowerCase().includes(q) ||
            stripHtmlPreview(n.body, 160).toLowerCase().includes(q),
        )
      : allNotes;

    if (!activeTag) return list;
    return [...list].sort((a, b) => {
      const aHas = (a.tags ?? []).some((t) => t.id === activeTag.id) ? 0 : 1;
      const bHas = (b.tags ?? []).some((t) => t.id === activeTag.id) ? 0 : 1;
      return aHas - bHas;
    });
  }, [allNotes, noteQuery, activeTag]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const created = await onCreateTag(name.trim(), color);
      setName('');
      if (created) {
        setSelectedTagId(created.id);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleNoteTag(note: NoteItem, isAttached: boolean) {
    if (!activeTag) return;
    setBusyNoteId(note.id);
    try {
      if (isAttached) {
        if (onDetachNoteTag) {
          await onDetachNoteTag(note.id, activeTag.id);
        }
        setAllNotes((prev) =>
          prev.map((n) =>
            n.id === note.id
              ? {
                  ...n,
                  tags: (n.tags ?? []).filter((t) => t.id !== activeTag.id),
                }
              : n,
          ),
        );
      } else {
        if (onAttachNoteTag) {
          await onAttachNoteTag(note.id, activeTag.id);
        }
        setAllNotes((prev) =>
          prev.map((n) =>
            n.id === note.id
              ? {
                  ...n,
                  tags: [...(n.tags ?? []).filter((t) => t.id !== activeTag.id), activeTag],
                }
              : n,
          ),
        );
      }
    } finally {
      setBusyNoteId(null);
    }
  }

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Quản lý thẻ phân loại"
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-4 shadow-xl sm:p-6 md:overflow-hidden dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              <Tag className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
              Quản lý thẻ &amp; gắn ghi chú
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Tạo thẻ mới hoặc chọn một thẻ để thêm các ghi chú có sẵn vào thẻ đó.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng quản lý thẻ"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mb-4 space-y-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <input
              type="text"
              maxLength={32}
              required
              placeholder="Tên thẻ mới (VD: Học tập)..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-[var(--surface-input)] px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 sm:px-3.5 sm:text-sm"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              Tạo thẻ
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-label={c.label}
                onClick={() => setColor(c.value)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                  color === c.value
                    ? `${TAG_COLOR_CLASSES[c.value]} ring-2 ring-blue-500/40`
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${TAG_DOT_CLASSES[c.value]}`} />
                {c.label}
              </button>
            ))}
          </div>
        </form>

        <div className="grid min-h-0 min-w-0 flex-1 gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
          {/* Left pane: Tags list */}
          <div className="flex min-h-0 min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="mb-2 px-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Danh sách thẻ ({tags.length})
            </p>
            <div className="max-h-64 flex-1 overflow-y-auto md:max-h-80">
              {tags.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Chưa có thẻ nào. Tạo thẻ ở trên.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {tags.map((t) => {
                    const isSelected = activeTag?.id === t.id;
                    const count = noteCountByTag.get(t.id) ?? 0;
                    return (
                      <li
                        key={t.id}
                        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 transition-colors ${
                          isSelected
                            ? 'border-blue-400 bg-blue-50/70 ring-1 ring-blue-500/30 dark:border-blue-700 dark:bg-blue-950/50'
                            : 'border-slate-200 bg-[var(--surface-elevated)] hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTagId(t.id)}
                          className="flex min-w-0 flex-1 items-center justify-between gap-1.5 text-left"
                        >
                          <span
                            className={`inline-flex max-w-[125px] items-center gap-1.5 truncate rounded-full border px-2 py-0.5 text-xs font-medium ${TAG_COLOR_CLASSES[t.color]}`}
                          >
                            <span className={`h-2 w-2 shrink-0 rounded-full ${TAG_DOT_CLASSES[t.color]}`} />
                            <span className="truncate">{t.name}</span>
                          </span>
                          <span className="shrink-0 text-[11px] text-slate-400">
                            {count}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Xóa thẻ ${t.name}`}
                          onClick={() => void onDeleteTag(t.id)}
                          className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Right pane: Attach existing notes to activeTag */}
          <div className="flex min-h-0 min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
            {activeTag ? (
              <>
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" strokeWidth={2} />
                    <span>Gắn ghi chú vào thẻ:</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${TAG_COLOR_CLASSES[activeTag.color]}`}
                    >
                      {activeTag.name}
                    </span>
                  </div>
                </div>

                <div className="relative mb-2.5">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    strokeWidth={1.75}
                  />
                  <input
                    type="search"
                    value={noteQuery}
                    onChange={(e) => setNoteQuery(e.target.value)}
                    placeholder="Tìm ghi chú có sẵn để thêm vào thẻ..."
                    className="w-full rounded-lg border border-slate-200 bg-[var(--surface-input)] py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div className="max-h-64 flex-1 overflow-y-auto md:max-h-72">
                  {loadingNotes ? (
                    <div className="space-y-2 py-2">
                      <div className="h-11 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
                      <div className="h-11 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
                    </div>
                  ) : filteredNotes.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      {allNotes.length === 0
                        ? 'Bạn chưa có ghi chú nào.'
                        : 'Không tìm thấy ghi chú phù hợp.'}
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {filteredNotes.map((note) => {
                        const isAttached = (note.tags ?? []).some(
                          (t) => t.id === activeTag.id,
                        );
                        const busy = busyNoteId === note.id;
                        const snippet = stripHtmlPreview(note.body, 72);
                        return (
                          <li
                            key={note.id}
                            className={`flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2 transition-colors ${
                              isAttached
                                ? 'border-blue-200 bg-blue-50/40 dark:border-blue-900/60 dark:bg-blue-950/30'
                                : 'border-slate-200 bg-[var(--surface-elevated)] dark:border-slate-800 dark:bg-slate-900'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {note.title}
                              </p>
                              {snippet && (
                                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                  {snippet}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleToggleNoteTag(note, isAttached)
                              }
                              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                isAttached
                                  ? 'border-blue-300 bg-blue-600 text-white hover:bg-rose-600 hover:border-rose-600 dark:border-blue-700'
                                  : 'border-slate-200 bg-[var(--surface-card)] text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/50 dark:hover:text-blue-300'
                              }`}
                            >
                              {isAttached ? (
                                <>
                                  <Check className="h-3 w-3" strokeWidth={2.25} />
                                  Đã gắn
                                </>
                              ) : (
                                <>
                                  <Plus className="h-3 w-3" strokeWidth={2.25} />
                                  Thêm vào thẻ
                                </>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Tạo hoặc chọn một thẻ ở bên trái để gắn các ghi chú có sẵn.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
