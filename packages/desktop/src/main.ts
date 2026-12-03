import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, Notification, Tray, app, dialog, globalShortcut, ipcMain, nativeImage, powerMonitor, screen, session } from 'electron';
import { createService } from '@islet/server';
import type { Service } from '@islet/server';
import { shouldIgnore, sanitizeRects } from './hit-test';
import type { Rect } from './hit-test';
import { trayIconPng } from './icon';

const here = dirname(fileURLToPath(import.meta.url));
const WINDOW_WIDTH = 640;
const WINDOW_HEIGHT = 660;
const SHORTCUT = 'CommandOrControl+Shift+Space';

let service: Service | undefined;

// Whether the window lets clicks through. The page says when it needs the mouse (panel open, pointer over the island,
// a file being dragged) and where it is drawn; the cursor is checked against that every few milliseconds.
let wantsMouse = false;
let regions: Rect[] = [];
let ignoring = true;
const POLL_MS = 40;

function updateMouseGate(): void {
  if (!win || win.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  const next = shouldIgnore({ cursor: { x: cursor.x - bounds.x, y: cursor.y - bounds.y }, rects: regions, wantsMouse });
  if (next === ignoring) return;
  ignoring = next;
  win.setIgnoreMouseEvents(next, { forward: true });
}
let win: BrowserWindow | undefined;
let tray: Tray | undefined;

function uiDir(): string {
  const candidates = [process.env.ISLET_UI_DIR, resolve(here, '../../ui/dist'), join(process.resourcesPath ?? '', 'ui')];
  const found = candidates.find((dir): dir is string => Boolean(dir) && existsSync(join(dir!, 'index.html')));
  if (!found) throw new Error('The interface has not been built. Run "npm run build" first.');
  return found;
}

/** Top centre of the primary display, over the menu bar so it sits where a notch would be. */
function place(): void {
  if (!win) return;
  const { bounds } = screen.getPrimaryDisplay();
  win.setBounds({ x: Math.round(bounds.x + (bounds.width - WINDOW_WIDTH) / 2), y: bounds.y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT });
}

function createWindow(running: Service): BrowserWindow {
  const window = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    // macOS otherwise keeps windows below the menu bar, which is exactly where the notch-style island belongs.
    enableLargerThanScreen: true,
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Chimes play without a click first; the page only ever plays its own short sounds.
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false,
      additionalArguments: [`--islet-api=${running.url}`, `--islet-token=${running.token}`],
    },
  });

  window.setAlwaysOnTop(true, 'screen-saver');
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Everything outside the island is click-through; the page switches this off while the pointer is over it.
  window.setIgnoreMouseEvents(true, { forward: true });

  const origin = new URL(running.url).origin;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  window.once('ready-to-show', () => window.showInactive());
  void window.loadURL(running.url);
  return window;
}

function togglePanel(): void {
  if (!win) return;
  win.showInactive();
  win.webContents.send('islet:toggle-panel');
}

function buildTrayMenu(running: Service): Menu {
  const settings = running.engine.snapshot().state.settings;
  return Menu.buildFromTemplate([
    { label: 'Open Islet', accelerator: SHORTCUT, click: togglePanel },
    { type: 'separator' },
    { label: 'Focus mode', type: 'checkbox', checked: settings.focusMode, click: (item) => running.engine.setSettings({ focusMode: item.checked }) },
    { label: 'Professional mode', type: 'checkbox', checked: settings.professionalMode, click: (item) => running.engine.setSettings({ professionalMode: item.checked }) },
    { type: 'separator' },
    { label: 'Quit Islet', click: () => app.quit() },
  ]);
}

function createTray(running: Service): Tray {
  const mac = process.platform === 'darwin';
  const icon = nativeImage.createFromBuffer(trayIconPng(mac ? 36 : 32, mac ? [0, 0, 0] : [52, 211, 153]), { scaleFactor: mac ? 2 : 1 });
  if (mac) icon.setTemplateImage(true);
  const item = new Tray(icon);
  item.setToolTip('Islet');
  item.setContextMenu(buildTrayMenu(running));
  item.on('click', togglePanel);
  let last = '';
  running.engine.subscribe((event) => {
    if (event.type !== 'snapshot') return;
    const { focusMode, professionalMode } = event.snapshot.state.settings;
    const key = `${focusMode}|${professionalMode}`;
    if (key === last) return;
    last = key;
    item.setContextMenu(buildTrayMenu(running));
  });
  return item;
}

function lockDownSession(origin: string): void {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    const allowed = url.origin === origin || url.protocol === 'devtools:' || url.protocol === 'data:' || url.protocol === 'blob:';
    callback({ cancel: !allowed });
  });
}

async function start(): Promise<void> {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on('second-instance', togglePanel);
  app.on('window-all-closed', () => {});
  await app.whenReady();
  if (process.platform === 'darwin') app.dock?.hide();

  service = await createService({
    dataDir: join(app.getPath('userData'), 'data'),
    uiDir: uiDir(),
    port: 0,
    dev: process.env.ISLET_DEV === '1',
    log: (message) => console.error(`[islet] ${message}`),
  });
  lockDownSession(new URL(service.url).origin);

  const owner = (sender: Electron.WebContents) => win !== undefined && sender === win.webContents;
  ipcMain.on('islet:interactive', (event, interactive: unknown) => {
    if (!owner(event.sender)) return;
    wantsMouse = interactive === true;
    updateMouseGate();
  });
  ipcMain.on('islet:regions', (event, rects: unknown) => {
    if (!owner(event.sender)) return;
    regions = sanitizeRects(rects, { width: WINDOW_WIDTH, height: WINDOW_HEIGHT });
    updateMouseGate();
  });
  ipcMain.on('islet:focusable', (event, focusable: unknown) => {
    if (!owner(event.sender)) return;
    win!.setFocusable(focusable === true);
    if (focusable === true) win!.focus();
  });
  ipcMain.on('islet:notify', (event, title: unknown, body: unknown) => {
    if (!owner(event.sender) || typeof title !== 'string' || typeof body !== 'string' || !Notification.isSupported()) return;
    // The island plays its own chime, so the system one stays silent. Clicking the banner opens the panel.
    const banner = new Notification({ title: title.slice(0, 80), body: body.slice(0, 240), silent: true });
    banner.on('click', togglePanel);
    banner.show();
  });
  ipcMain.on('islet:quit', (event) => {
    if (owner(event.sender)) app.quit();
  });

  win = createWindow(service);
  place();
  setInterval(updateMouseGate, POLL_MS).unref();
  screen.on('display-metrics-changed', place);
  screen.on('display-added', place);
  screen.on('display-removed', place);
  tray = createTray(service);
  powerMonitor.on('suspend', () => service?.engine.pauseFocus());
  if (!globalShortcut.register(SHORTCUT, togglePanel)) console.error(`[islet] Could not register ${SHORTCUT}; it is probably taken by another app.`);

  app.on('will-quit', () => globalShortcut.unregisterAll());
  let quitting = false;
  app.on('before-quit', (event) => {
    if (!service) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    const closing = service;
    void (async () => {
      closing.engine.pauseFocus();
      await closing.engine.flush();
      if (closing.engine.snapshot().runtime.saveFailed) await closing.engine.retrySave();
      if (closing.engine.snapshot().runtime.saveFailed) {
        const choice = dialog.showMessageBoxSync({
          type: 'warning', title: 'Islet has unsaved changes',
          message: 'Islet couldn’t save your latest changes.',
          detail: 'Keep Islet open and retry saving, or quit and lose the unsaved changes.',
          buttons: ['Keep Islet open', 'Quit without saving'], defaultId: 0, cancelId: 0,
        });
        if (choice === 0) {
          quitting = false;
          return;
        }
      }
      tray?.destroy();
      try {
        await closing.stop();
      } finally {
        service = undefined;
        app.quit();
      }
    })();
  });
}

start().catch((error) => {
  console.error(error);
  app.exit(1);
});
