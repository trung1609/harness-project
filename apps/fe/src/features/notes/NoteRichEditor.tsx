'use client';

import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Heading1,
  Heading2,
  Heading3,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef } from 'react';

interface NoteRichEditorProps {
  initialContent: string;
  onChange: (html: string) => void;
  editorContainerRef?: React.RefObject<HTMLDivElement | null>;
}

function toSafeInitialHtml(raw: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const cleaned = trimmed
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  if (/<[a-z][\s\S]*>/i.test(cleaned)) {
    return cleaned;
  }
  return cleaned
    .split('\n')
    .map((line) => (line ? `<p>${line}</p>` : '<p><br></p>'))
    .join('');
}

/**
 * Rich text editor with H1–H3 headings, lists, indentation, alignment, and dark-mode styling.
 */
export function NoteRichEditor({
  initialContent,
  onChange,
  editorContainerRef,
}: NoteRichEditorProps) {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const editorRef = editorContainerRef ?? internalRef;
  const initializedRef = useRef(false);

  useEffect(() => {
    const el = editorRef.current;
    if (!el || initializedRef.current) return;
    el.innerHTML = toSafeInitialHtml(initialContent);
    initializedRef.current = true;
  }, [initialContent, editorRef]);

  function exec(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
  }

  const toolbarGroups = [
    [
      { icon: Undo2, label: 'Hoàn tác', cmd: 'undo' },
      { icon: Redo2, label: 'Làm lại', cmd: 'redo' },
    ],
    [
      { icon: Heading1, label: 'Tiêu đề lớn (H1)', cmd: 'formatBlock', val: 'H1' },
      { icon: Heading2, label: 'Tiêu đề vừa (H2)', cmd: 'formatBlock', val: 'H2' },
      { icon: Heading3, label: 'Tiêu đề nhỏ (H3)', cmd: 'formatBlock', val: 'H3' },
      { icon: Bold, label: 'In đậm', cmd: 'bold' },
      { icon: Italic, label: 'In nghiêng', cmd: 'italic' },
      { icon: Underline, label: 'Gạch chân', cmd: 'underline' },
      { icon: Strikethrough, label: 'Gạch ngang', cmd: 'strikeThrough' },
    ],
    [
      { icon: List, label: 'Danh sách chấm', cmd: 'insertUnorderedList' },
      { icon: ListOrdered, label: 'Danh sách số', cmd: 'insertOrderedList' },
      { icon: IndentIncrease, label: 'Thụt lề vào', cmd: 'indent' },
      { icon: IndentDecrease, label: 'Giảm thụt lề', cmd: 'outdent' },
    ],
    [
      { icon: AlignLeft, label: 'Căn trái', cmd: 'justifyLeft' },
      { icon: AlignCenter, label: 'Căn giữa', cmd: 'justifyCenter' },
      { icon: AlignRight, label: 'Căn phải', cmd: 'justifyRight' },
      { icon: AlignJustify, label: 'Căn đều', cmd: 'justifyFull' },
    ],
    [{ icon: RemoveFormatting, label: 'Xóa định dạng', cmd: 'removeFormat' }],
  ];

  return (
    <div className="space-y-4">
      <div
        role="toolbar"
        aria-label="Thanh công cụ định dạng ghi chú"
        className="sticky top-[53px] z-10 flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50/95 p-1.5 backdrop-blur-sm sm:top-[57px] dark:border-slate-800 dark:bg-slate-900/95"
      >
        {toolbarGroups.map((group, groupIdx) => (
          <div
            key={groupIdx}
            className={`flex items-center gap-0.5 ${
              groupIdx < toolbarGroups.length - 1
                ? 'mr-1 border-r border-slate-200 pr-1.5 dark:border-slate-800'
                : ''
            }`}
          >
            {group.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    exec(item.cmd, item.val);
                  }}
                  className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-[var(--surface-elevated)] hover:text-blue-600 hover:shadow-2xs active:bg-blue-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder="Bắt đầu viết ghi chú..."
        onInput={(e) => onChange(e.currentTarget.innerHTML)}
        className="min-h-[55vh] w-full min-w-0 break-words text-base leading-relaxed text-slate-800 focus:outline-none sm:min-h-[62vh] dark:text-slate-200 [&_h1]:mt-5 [&_h1]:mb-2 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-slate-900 dark:[&_h1]:text-slate-50 [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-slate-900 dark:[&_h2]:text-slate-100 [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-slate-800 dark:[&_h3]:text-slate-200 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6"
      />
    </div>
  );
}
