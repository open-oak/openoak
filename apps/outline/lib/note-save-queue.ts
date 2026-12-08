import type { NoteWriteFailure } from "./types";

export type TimerHandle = ReturnType<typeof setTimeout>;
export type Timers = {
  set: (callback: () => void, delayMs: number) => TimerHandle;
  clear: (handle: TimerHandle) => void;
};

const realTimers: Timers = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => clearTimeout(handle),
};

export type NoteSaveStatus =
  | { kind: "saving" }
  | { kind: "failed"; reason: NoteWriteFailure };

export function createSaveQueue<Patch extends object>({
  delayMs,
  save,
  onChange,
  canSend = () => true,
  timers = realTimers,
}: {
  delayMs: number;
  save: (id: string, patch: Patch) => void | NoteWriteFailure | Promise<void | NoteWriteFailure>;
  onChange?: (id: string, status: NoteSaveStatus | undefined) => void;
  canSend?: () => boolean;
  timers?: Timers;
}) {
  const pending = new Map<string, Patch>();
  const handles = new Map<string, TimerHandle>();
  const inFlight = new Map<string, Promise<void>>();
  const paused = new Set<string>();
  const failures = new Map<string, { patch: Patch; reason: NoteWriteFailure; reconnect: boolean }>();

  function notify(id: string) {
    const failure = failures.get(id);
    const status = failure ? { kind: "failed", reason: failure.reason } as const
      : pending.has(id) || inFlight.has(id) || paused.has(id) ? { kind: "saving" } as const
      : undefined;
    onChange?.(id, status);
  }

  function clearTimer(id: string) {
    const handle = handles.get(id);
    if (handle === undefined) return;
    timers.clear(handle);
    handles.delete(id);
  }

  function block(id: string, patch: Patch, reason: NoteWriteFailure, reconnect = false) {
    clearTimer(id);
    failures.set(id, { patch: { ...failures.get(id)?.patch, ...patch, ...pending.get(id) }, reason, reconnect });
    pending.delete(id);
    notify(id);
  }

  function send(id: string) {
    clearTimer(id);
    const patch = pending.get(id);
    if (!patch || !canSend() || inFlight.has(id) || paused.has(id) || failures.has(id)) return;
    pending.delete(id);

    async function settle(sent: Patch, result: ReturnType<typeof save>) {
      try {
        const failure = await result;
        if (failure) block(id, sent, failure);
      } catch {
        block(id, sent, { ok: false, error: "Could not save note. Check your connection and try again." }, true);
      } finally {
        inFlight.delete(id);
        if (!handles.has(id)) send(id);
        notify(id);
      }
    }

    try {
      inFlight.set(id, settle(patch, save(id, patch)));
    } catch (error) {
      inFlight.set(id, settle(patch, Promise.reject(error)));
    }
  }

  function cancel(id: string) {
    clearTimer(id);
    const failed = failures.delete(id);
    const waiting = pending.delete(id);
    notify(id);
    return failed || waiting;
  }

  function retry(id: string, patch?: Patch) {
    const failure = failures.get(id);
    if (!failure) return;
    failures.delete(id);
    pending.set(id, { ...failure.patch, ...patch });
    send(id);
    notify(id);
  }

  return {
    queue(id: string, patch: Patch) {
      const failure = failures.get(id);
      if (failure) {
        failure.patch = { ...failure.patch, ...patch };
      } else {
        pending.set(id, { ...pending.get(id), ...patch });
        clearTimer(id);
        handles.set(id, timers.set(() => send(id), delayMs));
      }
      notify(id);
    },
    flush: send,
    flushAll() {
      for (const id of pending.keys()) send(id);
    },
    cancel,
    cancelAll() {
      for (const id of new Set([...pending.keys(), ...failures.keys()])) cancel(id);
    },
    isPending: (id: string) => pending.has(id),
    pendingIds: () => [...pending.keys()],
    isBusy: () => pending.size > 0 || inFlight.size > 0 || failures.size > 0 || paused.size > 0,
    failure: (id: string) => failures.get(id),
    block,
    retry,
    reconnect() {
      for (const [id, failure] of failures) {
        if (failure.reconnect) retry(id);
      }
      for (const id of pending.keys()) send(id);
    },
    // Trash waits for the current save and takes the remaining draft with it.
    pause(id: string) {
      paused.add(id);
      return inFlight.get(id);
    },
    resume(id: string) {
      paused.delete(id);
      send(id);
      notify(id);
    },
  };
}
