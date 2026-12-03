import { useEffect, useState } from 'preact/hooks';
import { focusRemainingMs } from '@islet/core';
import type { FocusSession } from '@islet/core';

/** Only the visible clock repaints. Recalculate against the deadline after a delayed frame. */
export function useFocusRemaining(session: FocusSession, visible: boolean): number {
  const [, refresh] = useState(0);
  const { id, status, runningSince, durationMs, elapsedMs } = session;
  useEffect(() => {
    if (!visible || status !== 'running' || runningSince === undefined) return;
    const deadline = runningSince + durationMs - elapsedMs;
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const now = Date.now();
      refresh(now);
      const remaining = deadline - now;
      if (remaining > 0) timer = window.setTimeout(update, remaining % 1000 || 1000);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [id, status, runningSince, durationMs, elapsedMs, visible]);
  return focusRemainingMs(session, Date.now());
}
