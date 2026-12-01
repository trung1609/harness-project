export type ToastVariant = 'success' | 'error' | 'info';

export function shouldSuppressToast(dndActive: boolean): boolean {
  return dndActive;
}

export function enterDndToastState(): {
  dndActive: boolean;
  suppressedCount: number;
  clearVisible: boolean;
} {
  return {
    dndActive: true,
    suppressedCount: 0,
    clearVisible: true,
  };
}

export function exitDndToastState(): {
  dndActive: boolean;
  suppressedCount: number;
} {
  return {
    dndActive: false,
    suppressedCount: 0,
  };
}
