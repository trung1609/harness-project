'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

export type PaginationPageSize = 10 | 20 | 30 | 40 | 50;

const PAGE_SIZE_OPTIONS: PaginationPageSize[] = [10, 20, 30, 40, 50];

interface PaginationControlsProps {
  page: number;
  pageSize: PaginationPageSize;
  totalItems: number;
  pageSizeAriaLabel: string;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextPageSize: PaginationPageSize) => void;
  variant?: 'inline' | 'card';
  className?: string;
}

export function PaginationControls({
  page,
  pageSize,
  totalItems,
  pageSizeAriaLabel,
  onPageChange,
  onPageSizeChange,
  variant = 'inline',
  className = '',
}: PaginationControlsProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const from = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(totalItems, page * pageSize);

  const surfaceClass =
    variant === 'card'
      ? 'rounded-2xl border border-slate-200 bg-[var(--surface-card)] px-5 py-3 dark:border-slate-800 dark:bg-slate-900'
      : 'border-t border-slate-100 pt-3.5 dark:border-slate-800';

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 text-xs ${surfaceClass} ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-slate-500 dark:text-slate-400">
          {totalItems === 0
            ? 'Chưa có mục nào'
            : `Hiển thị ${from}–${to} / ${totalItems}`}
        </span>
        <select
          aria-label={pageSizeAriaLabel}
          value={pageSize}
          onChange={(e) => {
            onPageSizeChange(Number(e.target.value) as PaginationPageSize);
          }}
          className="h-8 rounded-lg border border-slate-200 bg-[var(--surface-card)] px-2.5 text-xs font-medium text-slate-700 transition-colors focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          {PAGE_SIZE_OPTIONS.map((size) => (
            <option key={size} value={size}>
              {size} / trang
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-[var(--surface-card)] px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-800 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
        >
          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} />
          <span>Trước</span>
        </button>

        <span className="rounded-lg bg-[var(--surface-subtle)] px-2.5 py-1.5 font-medium text-slate-600 dark:bg-slate-800/80 dark:text-slate-300">
          Trang {page} / {totalPages}
        </span>

        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-[var(--surface-card)] px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-800 dark:hover:bg-blue-950/60 dark:hover:text-blue-300"
        >
          <span>Sau</span>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
