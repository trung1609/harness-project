'use client';

import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code2,
  Columns,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Plus,
  Quote,
  Redo2,
  RemoveFormatting,
  Rows,
  Strikethrough,
  Table2,
  Trash2,
  Underline,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface NoteRichEditorProps {
  initialContent: string;
  onChange: (html: string) => void;
  editorContainerRef?: React.RefObject<HTMLDivElement | null>;
}

interface SelectionFormatState {
  block: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  ul: boolean;
  ol: boolean;
  inTable: boolean;
}

const DEFAULT_FORMAT_STATE: SelectionFormatState = {
  block: 'p',
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  ul: false,
  ol: false,
  inTable: false,
};

const TEXT_COLORS = [
  { label: 'Mặc định', value: 'inherit', swatch: 'bg-slate-800 dark:bg-slate-200' },
  { label: 'Xanh cobalt', value: '#2563eb', swatch: 'bg-blue-600' },
  { label: 'Xanh ngọc', value: '#059669', swatch: 'bg-emerald-600' },
  { label: 'Cam nhấn', value: '#d97706', swatch: 'bg-amber-600' },
  { label: 'Đỏ nổi bật', value: '#dc2626', swatch: 'bg-rose-600' },
];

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

function findClosestInEditor(
  editor: HTMLElement,
  node: Node | null,
  selector: string,
): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== editor) {
    if (cur instanceof HTMLElement && cur.matches(selector)) {
      return cur;
    }
    cur = cur.parentNode;
  }
  return null;
}

function normalizeBlockTag(raw: string): string {
  const clean = raw.replace(/[<>]/g, '').trim().toLowerCase();
  if (clean === 'div' || clean === '') return 'p';
  return clean;
}

function readSelectionFormatState(
  editor: HTMLElement | null,
): SelectionFormatState | null {
  if (!editor) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !editor.contains(sel.anchorNode)) {
    return null;
  }
  const blockRaw = document.queryCommandValue('formatBlock') || 'p';
  const cell = findClosestInEditor(editor, sel.anchorNode, 'td, th');
  return {
    block: normalizeBlockTag(blockRaw),
    bold: document.queryCommandState('bold'),
    italic: document.queryCommandState('italic'),
    underline: document.queryCommandState('underline'),
    strike: document.queryCommandState('strikeThrough'),
    ul: document.queryCommandState('insertUnorderedList'),
    ol: document.queryCommandState('insertOrderedList'),
    inTable: cell !== null,
  };
}

/**
 * Rich text editor with paragraph reset, active formatting indicators,
 * interactive table grid builder & row/column controls, blockquote, code, highlight, and links.
 */
export function NoteRichEditor({
  initialContent,
  onChange,
  editorContainerRef,
}: NoteRichEditorProps) {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const editorRef = editorContainerRef ?? internalRef;
  const initializedRef = useRef(false);
  const savedRangeRef = useRef<Range | null>(null);

  const [fmt, setFmt] = useState<SelectionFormatState>(DEFAULT_FORMAT_STATE);
  const [tableMenuOpen, setTableMenuOpen] = useState(false);
  const [hoverGrid, setHoverGrid] = useState<{ rows: number; cols: number }>({
    rows: 3,
    cols: 3,
  });
  const [linkMenuOpen, setLinkMenuOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [colorMenuOpen, setColorMenuOpen] = useState(false);

  function syncFormatState() {
    const next = readSelectionFormatState(editorRef.current);
    if (next) setFmt(next);
  }

  useEffect(() => {
    const el = editorRef.current;
    if (!el || initializedRef.current) return;
    el.innerHTML = toSafeInitialHtml(initialContent);
    initializedRef.current = true;
  }, [initialContent, editorRef]);

  useEffect(() => {
    function onSelectionChange() {
      const next = readSelectionFormatState(editorRef.current);
      if (next) setFmt(next);
    }
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [editorRef]);

  function saveSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    const range = savedRangeRef.current;
    if (!range) return;
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function emitChange() {
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
    syncFormatState();
  }

  function exec(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    emitChange();
  }

  function applyBlock(tag: 'P' | 'H1' | 'H2' | 'H3' | 'BLOCKQUOTE' | 'PRE') {
    editorRef.current?.focus();
    const targetLower = tag.toLowerCase();
    // Clicking the active heading/quote/pre toggles cleanly back to normal paragraph <p>.
    const nextTag = tag !== 'P' && fmt.block === targetLower ? 'P' : tag;
    document.execCommand('formatBlock', false, `<${nextTag}>`);
    emitChange();
  }

  function clearFormatting() {
    editorRef.current?.focus();
    document.execCommand('removeFormat');
    document.execCommand('formatBlock', false, '<P>');
    emitChange();
  }

  function toggleHighlight() {
    editorRef.current?.focus();
    const current = (document.queryCommandValue('hiliteColor') || '').toLowerCase();
    const isHighlighted =
      current.includes('254, 240, 138') ||
      current.includes('#fef08a') ||
      current.includes('219, 234, 254');
    document.execCommand('hiliteColor', false, isHighlighted ? 'transparent' : '#fef08a');
    emitChange();
  }

  function applyTextColor(color: string) {
    editorRef.current?.focus();
    restoreSelection();
    if (color === 'inherit') {
      document.execCommand('removeFormat');
    } else {
      document.execCommand('foreColor', false, color);
    }
    setColorMenuOpen(false);
    emitChange();
  }

  function insertTable(rows: number, cols: number) {
    editorRef.current?.focus();
    restoreSelection();
    const safeRows = Math.max(1, Math.min(12, rows));
    const safeCols = Math.max(1, Math.min(10, cols));
    const headerCells = Array.from(
      { length: safeCols },
      (_, idx) => `<th>Cột ${idx + 1}</th>`,
    ).join('');
    const bodyRows = Array.from({ length: Math.max(1, safeRows - 1) }, () => {
      const tds = Array.from({ length: safeCols }, () => '<td><br></td>').join('');
      return `<tr>${tds}</tr>`;
    }).join('');
    const tableHtml = `<table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table><p><br></p>`;
    document.execCommand('insertHTML', false, tableHtml);
    setTableMenuOpen(false);
    emitChange();
  }

  function mutateTable(action: 'addRow' | 'delRow' | 'addCol' | 'delCol' | 'delTable') {
    const editor = editorRef.current;
    if (!editor) return;
    const sel = window.getSelection();
    const anchor = sel?.anchorNode ?? null;
    const cell = findClosestInEditor(editor, anchor, 'td, th') as HTMLTableCellElement | null;
    const row = findClosestInEditor(editor, anchor, 'tr') as HTMLTableRowElement | null;
    const table = findClosestInEditor(editor, anchor, 'table') as HTMLTableElement | null;
    if (!table) return;

    if (action === 'delTable') {
      table.remove();
      emitChange();
      return;
    }

    if (action === 'addRow' && row) {
      const colCount = Math.max(1, row.cells.length);
      const newRow = document.createElement('tr');
      for (let i = 0; i < colCount; i += 1) {
        const td = document.createElement('td');
        td.innerHTML = '<br>';
        newRow.appendChild(td);
      }
      if (row.parentElement?.tagName === 'THEAD') {
        const tbody = table.tBodies[0] ?? table.createTBody();
        tbody.insertBefore(newRow, tbody.firstChild);
      } else {
        row.parentElement?.insertBefore(newRow, row.nextSibling);
      }
      emitChange();
      return;
    }

    if (action === 'delRow' && row) {
      const totalRows = table.querySelectorAll('tr').length;
      if (totalRows <= 1) {
        table.remove();
      } else {
        row.remove();
      }
      emitChange();
      return;
    }

    if (action === 'addCol' && cell) {
      const colIndex = cell.cellIndex;
      for (const tr of Array.from(table.querySelectorAll('tr'))) {
        const isHeader = tr.parentElement?.tagName === 'THEAD';
        const newCell = document.createElement(isHeader ? 'th' : 'td');
        newCell.innerHTML = isHeader ? 'Cột mới' : '<br>';
        const refCell = tr.cells[colIndex + 1] ?? null;
        tr.insertBefore(newCell, refCell);
      }
      emitChange();
      return;
    }

    if (action === 'delCol' && cell) {
      const colIndex = cell.cellIndex;
      const maxCols = Math.max(...Array.from(table.querySelectorAll('tr')).map((r) => r.cells.length));
      if (maxCols <= 1) {
        table.remove();
      } else {
        for (const tr of Array.from(table.querySelectorAll('tr'))) {
          if (tr.cells[colIndex]) {
            tr.deleteCell(colIndex);
          }
        }
      }
      emitChange();
    }
  }

  function applyLink() {
    const trimmed = linkUrl.trim();
    if (!trimmed) return;
    const safeUrl = /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')
      ? trimmed
      : `https://${trimmed}`;
    editorRef.current?.focus();
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) {
      const a = document.createElement('a');
      a.href = safeUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = trimmed;
      const range = sel.getRangeAt(0);
      range.insertNode(a);
      range.setStartAfter(a);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      document.execCommand('createLink', false, safeUrl);
    }
    setLinkUrl('');
    setLinkMenuOpen(false);
    emitChange();
  }

  const btnBase =
    'rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-[var(--surface-elevated)] hover:text-blue-600 hover:shadow-2xs active:bg-blue-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-400';
  const btnActive =
    'rounded-lg p-1.5 bg-blue-100 text-blue-700 shadow-2xs dark:bg-blue-950/80 dark:text-blue-300';

  return (
    <div className="space-y-4">
      <div
        role="toolbar"
        aria-label="Thanh công cụ định dạng ghi chú"
        className="sticky top-[53px] z-10 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/95 p-1.5 backdrop-blur-sm sm:top-[57px] dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="flex flex-wrap items-center gap-0.5">
          {/* History */}
          <div className="mr-1 flex items-center gap-0.5 border-r border-slate-200 pr-1.5 dark:border-slate-800">
            <button
              type="button"
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('undo');
              }}
              className={btnBase}
            >
              <Undo2 className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('redo');
              }}
              className={btnBase}
            >
              <Redo2 className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          {/* Block Styles (Paragraph + H1-H3 + Quote + Code) */}
          <div className="mr-1 flex items-center gap-0.5 border-r border-slate-200 pr-1.5 dark:border-slate-800">
            <button
              type="button"
              title="Văn bản thường (đưa H1/H2/H3 về chữ thường)"
              aria-label="Văn bản thường"
              onMouseDown={(e) => {
                e.preventDefault();
                applyBlock('P');
              }}
              className={fmt.block === 'p' ? btnActive : btnBase}
            >
              <Pilcrow className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Tiêu đề lớn (H1)"
              aria-label="Tiêu đề lớn (H1)"
              onMouseDown={(e) => {
                e.preventDefault();
                applyBlock('H1');
              }}
              className={fmt.block === 'h1' ? btnActive : btnBase}
            >
              <Heading1 className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Tiêu đề vừa (H2)"
              aria-label="Tiêu đề vừa (H2)"
              onMouseDown={(e) => {
                e.preventDefault();
                applyBlock('H2');
              }}
              className={fmt.block === 'h2' ? btnActive : btnBase}
            >
              <Heading2 className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Tiêu đề nhỏ (H3)"
              aria-label="Tiêu đề nhỏ (H3)"
              onMouseDown={(e) => {
                e.preventDefault();
                applyBlock('H3');
              }}
              className={fmt.block === 'h3' ? btnActive : btnBase}
            >
              <Heading3 className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Trích dẫn"
              aria-label="Trích dẫn"
              onMouseDown={(e) => {
                e.preventDefault();
                applyBlock('BLOCKQUOTE');
              }}
              className={fmt.block === 'blockquote' ? btnActive : btnBase}
            >
              <Quote className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Khối mã (Code)"
              aria-label="Khối mã"
              onMouseDown={(e) => {
                e.preventDefault();
                applyBlock('PRE');
              }}
              className={fmt.block === 'pre' ? btnActive : btnBase}
            >
              <Code2 className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          {/* Inline Marks + Highlight + Color */}
          <div className="relative mr-1 flex items-center gap-0.5 border-r border-slate-200 pr-1.5 dark:border-slate-800">
            <button
              type="button"
              title="In đậm (Ctrl+B)"
              aria-label="In đậm"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('bold');
              }}
              className={fmt.bold ? btnActive : btnBase}
            >
              <Bold className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="In nghiêng (Ctrl+I)"
              aria-label="In nghiêng"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('italic');
              }}
              className={fmt.italic ? btnActive : btnBase}
            >
              <Italic className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Gạch chân (Ctrl+U)"
              aria-label="Gạch chân"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('underline');
              }}
              className={fmt.underline ? btnActive : btnBase}
            >
              <Underline className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Gạch ngang"
              aria-label="Gạch ngang"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('strikeThrough');
              }}
              className={fmt.strike ? btnActive : btnBase}
            >
              <Strikethrough className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Tô sáng chữ"
              aria-label="Tô sáng chữ"
              onMouseDown={(e) => {
                e.preventDefault();
                toggleHighlight();
              }}
              className={btnBase}
            >
              <Highlighter className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Màu chữ"
              aria-label="Màu chữ"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
                setColorMenuOpen((v) => !v);
                setTableMenuOpen(false);
                setLinkMenuOpen(false);
              }}
              className={`${btnBase} flex items-center px-2 text-xs font-bold`}
            >
              <span className="border-b-2 border-blue-600 leading-none">A</span>
            </button>

            {colorMenuOpen && (
              <div className="absolute top-full left-0 z-30 mt-1.5 flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    title={c.label}
                    aria-label={`Màu chữ ${c.label}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyTextColor(c.value);
                    }}
                    className={`h-5 w-5 rounded-full border border-white ring-1 ring-slate-300 transition-transform hover:scale-115 dark:border-slate-900 dark:ring-slate-600 ${c.swatch}`}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Lists & Indent */}
          <div className="mr-1 flex items-center gap-0.5 border-r border-slate-200 pr-1.5 dark:border-slate-800">
            <button
              type="button"
              title="Danh sách chấm"
              aria-label="Danh sách chấm"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('insertUnorderedList');
              }}
              className={fmt.ul ? btnActive : btnBase}
            >
              <List className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Danh sách số"
              aria-label="Danh sách số"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('insertOrderedList');
              }}
              className={fmt.ol ? btnActive : btnBase}
            >
              <ListOrdered className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Thụt lề vào"
              aria-label="Thụt lề vào"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('indent');
              }}
              className={btnBase}
            >
              <IndentIncrease className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Giảm thụt lề"
              aria-label="Giảm thụt lề"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('outdent');
              }}
              className={btnBase}
            >
              <IndentDecrease className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          {/* Alignment */}
          <div className="mr-1 flex items-center gap-0.5 border-r border-slate-200 pr-1.5 dark:border-slate-800">
            <button
              type="button"
              title="Căn trái"
              aria-label="Căn trái"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('justifyLeft');
              }}
              className={btnBase}
            >
              <AlignLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Căn giữa"
              aria-label="Căn giữa"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('justifyCenter');
              }}
              className={btnBase}
            >
              <AlignCenter className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Căn phải"
              aria-label="Căn phải"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('justifyRight');
              }}
              className={btnBase}
            >
              <AlignRight className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title="Căn đều"
              aria-label="Căn đều"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('justifyFull');
              }}
              className={btnBase}
            >
              <AlignJustify className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          {/* Table Grid Picker + Link + HR + Clear */}
          <div className="relative flex items-center gap-0.5">
            <button
              type="button"
              title="Chèn bảng"
              aria-label="Chèn bảng"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
                setTableMenuOpen((v) => !v);
                setLinkMenuOpen(false);
                setColorMenuOpen(false);
              }}
              className={tableMenuOpen || fmt.inTable ? btnActive : btnBase}
            >
              <Table2 className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              title="Chèn liên kết"
              aria-label="Chèn liên kết"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
                setLinkMenuOpen((v) => !v);
                setTableMenuOpen(false);
                setColorMenuOpen(false);
              }}
              className={linkMenuOpen ? btnActive : btnBase}
            >
              <Link2 className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              title="Đường kẻ phân cách"
              aria-label="Đường kẻ phân cách"
              onMouseDown={(e) => {
                e.preventDefault();
                exec('insertHorizontalRule');
              }}
              className={btnBase}
            >
              <Minus className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              title="Xóa toàn bộ định dạng (về chữ thường)"
              aria-label="Xóa định dạng"
              onMouseDown={(e) => {
                e.preventDefault();
                clearFormatting();
              }}
              className={btnBase}
            >
              <RemoveFormatting className="h-4 w-4" strokeWidth={1.75} />
            </button>

            {/* Interactive Table Grid Picker */}
            {tableMenuOpen && (
              <div className="absolute top-full left-0 z-30 mt-1.5 w-48 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-[var(--surface-card)] p-3 shadow-xl sm:left-auto sm:right-0 dark:border-slate-700 dark:bg-slate-900">
                <p className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <span>Tạo bảng</span>
                  <span className="font-mono text-blue-600 dark:text-blue-400">
                    {hoverGrid.rows} × {hoverGrid.cols}
                  </span>
                </p>
                <div className="grid grid-cols-6 gap-1">
                  {Array.from({ length: 6 }, (_, rIdx) =>
                    Array.from({ length: 6 }, (_, cIdx) => {
                      const r = rIdx + 1;
                      const c = cIdx + 1;
                      const active = r <= hoverGrid.rows && c <= hoverGrid.cols;
                      return (
                        <button
                          key={`${r}-${c}`}
                          type="button"
                          aria-label={`Tạo bảng ${r} hàng ${c} cột`}
                          onMouseEnter={() => setHoverGrid({ rows: r, cols: c })}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            insertTable(r, c);
                          }}
                          className={`h-5 w-5 rounded border transition-colors ${
                            active
                              ? 'border-blue-600 bg-blue-500/85'
                              : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
                          }`}
                        />
                      );
                    }),
                  )}
                </div>
                <p className="mt-2 text-[10px] text-slate-400">
                  Rê chuột để chọn số hàng × cột rồi nhấp để chèn.
                </p>
              </div>
            )}

            {/* Link Input Popover */}
            {linkMenuOpen && (
              <div className="absolute top-full left-0 z-30 mt-1.5 flex w-64 max-w-[calc(100vw-2rem)] items-center gap-1.5 rounded-xl border border-slate-200 bg-[var(--surface-card)] p-2 shadow-xl sm:left-auto sm:right-0 dark:border-slate-700 dark:bg-slate-900">
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyLink();
                    } else if (e.key === 'Escape') {
                      setLinkMenuOpen(false);
                    }
                  }}
                  placeholder="https://..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyLink();
                  }}
                  className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Chèn
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Contextual Table Row/Column Actions when cursor is inside a table */}
        {fmt.inTable && (
          <div className="flex flex-wrap items-center gap-1 border-t border-slate-200 pt-1.5 text-[11px] dark:border-slate-800">
            <span className="mr-1 font-semibold text-blue-700 dark:text-blue-300">
              Thao tác bảng:
            </span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                mutateTable('addRow');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[var(--surface-card)] px-2 py-0.5 font-medium text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
              <Rows className="h-3 w-3" strokeWidth={1.75} />
              Thêm hàng
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                mutateTable('addCol');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[var(--surface-card)] px-2 py-0.5 font-medium text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
              <Columns className="h-3 w-3" strokeWidth={1.75} />
              Thêm cột
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                mutateTable('delRow');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[var(--surface-card)] px-2 py-0.5 font-medium text-slate-600 hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              Xóa hàng
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                mutateTable('delCol');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[var(--surface-card)] px-2 py-0.5 font-medium text-slate-600 hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              Xóa cột
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                mutateTable('delTable');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300"
            >
              <Trash2 className="h-3 w-3" strokeWidth={2} />
              Xóa bảng
            </button>
          </div>
        )}
      </div>

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder="Bắt đầu viết ghi chú..."
        onInput={(e) => {
          onChange(e.currentTarget.innerHTML);
          syncFormatState();
        }}
        onKeyUp={syncFormatState}
        onMouseUp={syncFormatState}
        className="min-h-[55vh] w-full min-w-0 break-words text-base leading-relaxed text-slate-800 focus:outline-none sm:min-h-[62vh] dark:text-slate-200 [&_a]:text-blue-600 [&_a]:underline dark:[&_a]:text-blue-400 [&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:border-blue-500 [&_blockquote]:bg-blue-50/50 [&_blockquote]:py-2 [&_blockquote]:pr-3 [&_blockquote]:pl-4 [&_blockquote]:text-slate-700 [&_blockquote]:italic dark:[&_blockquote]:bg-blue-950/30 dark:[&_blockquote]:text-slate-300 [&_h1]:mt-5 [&_h1]:mb-2 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-slate-900 dark:[&_h1]:text-slate-50 [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-slate-900 dark:[&_h2]:text-slate-100 [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-slate-800 dark:[&_h3]:text-slate-200 [&_hr]:my-4 [&_hr]:border-slate-200 dark:[&_hr]:border-slate-800 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1.5 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:border [&_pre]:border-slate-200 [&_pre]:bg-slate-100 [&_pre]:p-3.5 [&_pre]:font-mono [&_pre]:text-sm dark:[&_pre]:border-slate-800 dark:[&_pre]:bg-slate-900 max-md:[&_table]:block max-md:[&_table]:max-w-full max-md:[&_table]:overflow-x-auto [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1.5 [&_td]:align-top sm:[&_td]:px-3 sm:[&_td]:py-2 dark:[&_td]:border-slate-700 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-blue-50/80 [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_th]:text-sm [&_th]:font-semibold [&_th]:text-slate-900 sm:[&_th]:px-3 sm:[&_th]:py-2 dark:[&_th]:border-slate-700 dark:[&_th]:bg-blue-950/50 dark:[&_th]:text-slate-100 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6"
      />
    </div>
  );
}
