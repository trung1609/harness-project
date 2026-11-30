'use client';

export function WorkspaceSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang kiểm tra phiên đăng nhập"
      className="min-h-screen bg-slate-50 dark:bg-slate-950"
    >
      <span className="sr-only">Đang kiểm tra phiên đăng nhập...</span>
      <div className="border-b border-slate-200 bg-[var(--surface-card)] px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-screen-2xl items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-xl bg-blue-100 dark:bg-blue-950" />
            <div className="space-y-1.5">
              <div className="h-4 w-40 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-28 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="h-9 w-9 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-screen-2xl space-y-6 px-4 py-7 sm:px-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-xl border border-slate-200 bg-[var(--surface-card)] dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="h-11 w-full max-w-xl animate-pulse rounded-xl bg-[var(--surface-card)] dark:bg-slate-900" />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-[var(--surface-card)] lg:col-span-2 dark:border-slate-800 dark:bg-slate-900" />
          <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-[var(--surface-card)] dark:border-slate-800 dark:bg-slate-900" />
        </div>
      </main>
    </div>
  );
}
