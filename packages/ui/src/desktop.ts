/** What the Electron preload script exposes; absent when running in a plain browser. */
export interface DesktopBridge {
  platform: 'darwin' | 'win32' | 'linux';
  apiBase: string;
  token: string;
  setInteractive(interactive: boolean): void;
  setFocusable(focusable: boolean): void;
  quit(): void;
  /** Shows a desktop notification from the main process. */
  notify(title: string, body: string): void;
  onTogglePanel(listener: () => void): () => void;
}

declare global {
  interface Window {
    islet?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | undefined = typeof window === 'undefined' ? undefined : window.islet;
export const isDesktop = desktop !== undefined;

export function platformName(): 'mac' | 'win' | 'web' {
  if (!desktop) return 'web';
  return desktop.platform === 'darwin' ? 'mac' : 'win';
}
