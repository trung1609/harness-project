import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "../features/ui/ThemeProvider";
import { ToastProvider } from "../features/ui/ToastProvider";
import "./styles.css";

export const metadata: Metadata = {
  title: "Sổ tay cá nhân",
  description: "Ghi chú và công việc cá nhân",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900 dark:bg-slate-950 dark:text-slate-100 dark:selection:bg-blue-900 dark:selection:text-blue-100">
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
