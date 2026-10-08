import { contextBridge, ipcRenderer } from 'electron';

function argument(name: string): string {
  const prefix = `--islet-${name}=`;
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
}

// The page only gets these few verbs; it never sees Node, the file system or the raw IPC channel.
contextBridge.exposeInMainWorld('islet', {
  platform: process.platform,
  apiBase: argument('api'),
  token: argument('token'),
  setInteractive: (interactive: boolean) => ipcRenderer.send('islet:interactive', Boolean(interactive)),
  setFocusable: (focusable: boolean) => ipcRenderer.send('islet:focusable', Boolean(focusable)),
  quit: () => ipcRenderer.send('islet:quit'),
  setRegions: (rects: unknown) => ipcRenderer.send('islet:regions', rects),
  notify: (title: string, body: string) => ipcRenderer.send('islet:notify', String(title), String(body)),
  onTogglePanel: (listener: () => void) => {
    const handler = () => listener();
    ipcRenderer.on('islet:toggle-panel', handler);
    return () => {
      ipcRenderer.removeListener('islet:toggle-panel', handler);
    };
  },
});
