import { useEffect, useState } from 'preact/hooks';

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

/** Reveals text a few characters at a time, finishing in under a second. */
export function useTypewriter(text: string): string {
  const [shown, setShown] = useState(() => (reducedMotion() ? text : ''));
  useEffect(() => {
    if (reducedMotion()) {
      setShown(text);
      return;
    }
    setShown('');
    const perChar = Math.min(22, Math.max(8, 900 / Math.max(text.length, 1)));
    let i = 0;
    const id = window.setInterval(() => {
      i++;
      setShown(text.slice(0, i));
      if (i >= text.length) window.clearInterval(id);
    }, perChar);
    return () => window.clearInterval(id);
  }, [text]);
  return shown;
}

/** A Date that refreshes on an interval, for labels like "due in 2h". */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
