export type TimerMode = 'focus' | 'break';

export interface TimerSlotState {
  running: boolean;
  hasStarted: boolean;
  remainingSeconds: number;
  endTimeMs: number | null;
  accumulatedSeconds: number;
  activeSegmentStartMs: number | null;
  sessionId: string | null;
  sessionStartLabel: string | null;
}

export interface TimerRuntimeState {
  viewMode: TimerMode;
  activeTaskId: string;
  focus: TimerSlotState;
  break: TimerSlotState;
}

function makeSlot(minutes: number): TimerSlotState {
  return {
    running: false,
    hasStarted: false,
    remainingSeconds: minutes * 60,
    endTimeMs: null,
    accumulatedSeconds: 0,
    activeSegmentStartMs: null,
    sessionId: null,
    sessionStartLabel: null,
  };
}

export function createInitialRuntimeState(prefs: {
  focusMinutes: number;
  breakMinutes: number;
}): TimerRuntimeState {
  return {
    viewMode: 'focus',
    activeTaskId: '',
    focus: makeSlot(prefs.focusMinutes),
    break: makeSlot(prefs.breakMinutes),
  };
}

export function computeSlotElapsedSeconds(slot: TimerSlotState, nowMs: number): number {
  const seg =
    slot.activeSegmentStartMs !== null
      ? Math.max(0, Math.floor((nowMs - slot.activeSegmentStartMs) / 1000))
      : 0;
  return slot.accumulatedSeconds + seg;
}

export function switchTimerTab(state: TimerRuntimeState, nextMode: TimerMode): TimerRuntimeState {
  if (state.viewMode === nextMode) return state;
  return { ...state, viewMode: nextMode };
}

export function startTimerMode(
  state: TimerRuntimeState,
  mode: TimerMode,
  nowMs: number,
  taskId?: string,
  fallbackMinutes?: number,
): TimerRuntimeState {
  const current = state[mode];
  if (current.running) return state;
  const fallbackSecs = (fallbackMinutes ?? (mode === 'focus' ? 25 : 5)) * 60;
  const startSeconds = current.remainingSeconds > 0 ? current.remainingSeconds : fallbackSecs;
  const d = new Date(nowMs);
  const defaultLabel = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  const updatedSlot: TimerSlotState = {
    ...current,
    running: true,
    hasStarted: true,
    remainingSeconds: startSeconds,
    endTimeMs: nowMs + startSeconds * 1000,
    activeSegmentStartMs: mode === 'focus' ? nowMs : null,
    sessionStartLabel:
      mode === 'focus' ? (current.sessionStartLabel ?? defaultLabel) : current.sessionStartLabel,
  };

  return {
    ...state,
    activeTaskId: taskId !== undefined ? taskId : state.activeTaskId,
    [mode]: updatedSlot,
  };
}

export function pauseTimerMode(
  state: TimerRuntimeState,
  mode: TimerMode,
  nowMs: number,
): TimerRuntimeState {
  const current = state[mode];
  if (!current.running) return state;
  const remaining =
    current.endTimeMs !== null
      ? Math.max(0, Math.ceil((current.endTimeMs - nowMs) / 1000))
      : current.remainingSeconds;
  const extraElapsed =
    mode === 'focus' && current.activeSegmentStartMs !== null
      ? Math.max(0, Math.floor((nowMs - current.activeSegmentStartMs) / 1000))
      : 0;

  return {
    ...state,
    [mode]: {
      ...current,
      running: false,
      remainingSeconds: remaining,
      endTimeMs: null,
      accumulatedSeconds: current.accumulatedSeconds + extraElapsed,
      activeSegmentStartMs: null,
    },
  };
}

export function resetTimerMode(
  state: TimerRuntimeState,
  mode: TimerMode,
  targetMinutes: number,
): TimerRuntimeState {
  return {
    ...state,
    [mode]: makeSlot(targetMinutes),
  };
}

export function setSlotTargetMinutes(
  state: TimerRuntimeState,
  mode: TimerMode,
  targetMinutes: number,
): TimerRuntimeState {
  const current = state[mode];
  if (current.running || current.hasStarted) return state;
  const safeMinutes = Math.max(1, Math.round(targetMinutes));
  return {
    ...state,
    [mode]: {
      ...current,
      remainingSeconds: safeMinutes * 60,
    },
  };
}

export function tickTimerState(
  state: TimerRuntimeState,
  nowMs: number,
): {
  next: TimerRuntimeState;
  completedModes: TimerMode[];
  expiredFocusSnapshot: { sessionId: string | null; elapsedSeconds: number; taskId: string } | null;
} {
  let changed = false;
  const completedModes: TimerMode[] = [];
  let expiredFocusSnapshot: { sessionId: string | null; elapsedSeconds: number; taskId: string } | null = null;
  let nextFocus = state.focus;
  let nextBreak = state.break;

  for (const mode of ['focus', 'break'] as const) {
    const slot = state[mode];
    if (!slot.running || slot.endTimeMs === null) continue;
    const remaining = Math.max(0, Math.ceil((slot.endTimeMs - nowMs) / 1000));
    if (remaining <= 0) {
      changed = true;
      completedModes.push(mode);
      const endAt = Math.min(nowMs, slot.endTimeMs);
      const elapsedSeconds =
        mode === 'focus'
          ? slot.accumulatedSeconds +
            (slot.activeSegmentStartMs !== null
              ? Math.max(0, Math.floor((endAt - slot.activeSegmentStartMs) / 1000))
              : 0)
          : 0;
      if (mode === 'focus') {
        expiredFocusSnapshot = {
          sessionId: slot.sessionId,
          elapsedSeconds,
          taskId: state.activeTaskId,
        };
      }
      const cleared: TimerSlotState = {
        ...slot,
        running: false,
        hasStarted: false,
        remainingSeconds: 0,
        endTimeMs: null,
        accumulatedSeconds: 0,
        activeSegmentStartMs: null,
        sessionId: null,
        sessionStartLabel: null,
      };
      if (mode === 'focus') nextFocus = cleared;
      else nextBreak = cleared;
    } else if (remaining !== slot.remainingSeconds) {
      changed = true;
      const updated = { ...slot, remainingSeconds: remaining };
      if (mode === 'focus') nextFocus = updated;
      else nextBreak = updated;
    }
  }

  return {
    next: changed ? { ...state, focus: nextFocus, break: nextBreak } : state,
    completedModes,
    expiredFocusSnapshot,
  };
}

export function computeBreakDurationMinutes(
  completedCycles: number,
  shortBreakMinutes: number,
  longBreakMinutes = 15,
): { minutes: number; isLongBreak: boolean } {
  const safeCycles = Math.max(0, Math.floor(completedCycles));
  if (safeCycles > 0 && safeCycles % 4 === 0) {
    return {
      minutes: Math.max(1, Math.min(60, Math.round(longBreakMinutes))),
      isLongBreak: true,
    };
  }
  return {
    minutes: Math.max(1, Math.min(60, Math.round(shortBreakMinutes))),
    isLongBreak: false,
  };
}

export function getBreathing478Step(elapsedSeconds: number): {
  phase: 'inhale' | 'hold' | 'exhale';
  label: string;
  secondsLeftInPhase: number;
  scale: number;
} {
  const safe = Math.max(0, Math.floor(elapsedSeconds)) % 19;
  if (safe < 4) {
    return {
      phase: 'inhale',
      label: 'Hít vào nhẹ bằng mũi',
      secondsLeftInPhase: 4 - safe,
      scale: 1.0 + ((safe + 1) / 4) * 0.35,
    };
  }
  if (safe < 11) {
    return {
      phase: 'hold',
      label: 'Nín thở thư giãn',
      secondsLeftInPhase: 11 - safe,
      scale: 1.35,
    };
  }
  const exhaleStep = safe - 11;
  return {
    phase: 'exhale',
    label: 'Thở ra chậm qua miệng',
    secondsLeftInPhase: 19 - safe,
    scale: 1.35 - ((exhaleStep + 1) / 8) * 0.35,
  };
}

export function serializeTimerState(state: TimerRuntimeState): string {
  return JSON.stringify(state);
}

function sanitizeSlot(raw: unknown, fallbackMinutes: number): TimerSlotState {
  if (!raw || typeof raw !== 'object') return makeSlot(fallbackMinutes);
  const r = raw as Partial<TimerSlotState>;
  const hasStarted = r.hasStarted === true;
  const running = r.running === true && typeof r.endTimeMs === 'number' && Number.isFinite(r.endTimeMs);
  return {
    running,
    hasStarted: hasStarted || running,
    remainingSeconds:
      typeof r.remainingSeconds === 'number' && Number.isFinite(r.remainingSeconds) && r.remainingSeconds >= 0
        ? Math.round(r.remainingSeconds)
        : fallbackMinutes * 60,
    endTimeMs: running ? (r.endTimeMs as number) : null,
    accumulatedSeconds:
      typeof r.accumulatedSeconds === 'number' && Number.isFinite(r.accumulatedSeconds) && r.accumulatedSeconds >= 0
        ? Math.floor(r.accumulatedSeconds)
        : 0,
    activeSegmentStartMs:
      running && typeof r.activeSegmentStartMs === 'number' && Number.isFinite(r.activeSegmentStartMs)
        ? r.activeSegmentStartMs
        : null,
    sessionId: typeof r.sessionId === 'string' ? r.sessionId : null,
    sessionStartLabel: typeof r.sessionStartLabel === 'string' ? r.sessionStartLabel : null,
  };
}

export function rehydrateTimerState(
  rawJson: string | null | undefined,
  prefs: { focusMinutes: number; breakMinutes: number },
  nowMs: number,
): {
  state: TimerRuntimeState;
  completedOnReload: TimerMode[];
  expiredFocusSnapshot: { sessionId: string | null; elapsedSeconds: number; taskId: string } | null;
} {
  const initial = createInitialRuntimeState(prefs);
  if (!rawJson) {
    return { state: initial, completedOnReload: [], expiredFocusSnapshot: null };
  }
  try {
    const parsed = JSON.parse(rawJson) as Partial<TimerRuntimeState>;
    const hydrated: TimerRuntimeState = {
      viewMode: parsed.viewMode === 'break' ? 'break' : 'focus',
      activeTaskId: typeof parsed.activeTaskId === 'string' ? parsed.activeTaskId : '',
      focus: sanitizeSlot(parsed.focus, prefs.focusMinutes),
      break: sanitizeSlot(parsed.break, prefs.breakMinutes),
    };
    const ticked = tickTimerState(hydrated, nowMs);
    return {
      state: ticked.next,
      completedOnReload: ticked.completedModes,
      expiredFocusSnapshot: ticked.expiredFocusSnapshot,
    };
  } catch {
    return { state: initial, completedOnReload: [], expiredFocusSnapshot: null };
  }
}
