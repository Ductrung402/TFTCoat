import type { OverlayWindowId } from '@shared/ipc/contract';
import { isWin10Build19041OrHigher } from './capture-guard';
import type { ScreenRect } from './game-area-scaler';

export interface OverlayWindowSpec {
  id: OverlayWindowId;
  bounds: ScreenRect;
  interactive: boolean;
  clipCards?: boolean;
  visibleByDefault?: boolean;
}

export interface ManagedOverlayWindow {
  id: OverlayWindowId;
  isDestroyed(): boolean;
  isVisible(): boolean;
  show(focusable?: boolean): void;
  hide(): void;
  close(): void;
  setBounds(bounds: ScreenRect): void;
  getBounds(): ScreenRect;
  setIgnoreMouseEvents(ignore: boolean): void;
  setContentProtection(enable: boolean): void;
  send(channel: string, payload: unknown): void;
}

export interface ElectronOverlayFactory {
  createWindow(
    spec: OverlayWindowSpec,
    urlQuery: string,
    onMoved?: (id: OverlayWindowId, bounds: ScreenRect) => void,
  ): ManagedOverlayWindow;
}

/**
 * Pure Electron transparent frameless overlay window manager (No Overwolf, No backdrop-filter).
 * Non-interactive overlays enable OS click-through (WS_EX_TRANSPARENT / setIgnoreMouseEvents)
 * and showInactive() so keyboard/mouse focus never leaves the TFT game window.
 */
export class OverlayWindowManager {
  private readonly windows = new Map<OverlayWindowId, ManagedOverlayWindow>();
  private readonly specs = new Map<OverlayWindowId, OverlayWindowSpec>();

  constructor(
    private readonly factory?: ElectronOverlayFactory,
    private readonly onWindowMoved?: (id: OverlayWindowId, bounds: ScreenRect) => void,
  ) {}

  define(spec: OverlayWindowSpec): void {
    this.specs.set(spec.id, spec);
  }

  ensureWindow(id: OverlayWindowId): ManagedOverlayWindow | null {
    const existing = this.windows.get(id);
    if (existing && !existing.isDestroyed()) return existing;
    const spec = this.specs.get(id);
    if (!spec || !this.factory) return null;

    const win = this.factory.createWindow(
      spec,
      `?overlay=${encodeURIComponent(id)}`,
      this.onWindowMoved,
    );
    if (!spec.interactive) {
      win.setIgnoreMouseEvents(true);
    }
    this.windows.set(id, win);
    return win;
  }

  getWindow(id: OverlayWindowId): ManagedOverlayWindow | null {
    const win = this.windows.get(id);
    return win && !win.isDestroyed() ? win : null;
  }

  getAllWindows(): ManagedOverlayWindow[] {
    const list: ManagedOverlayWindow[] = [];
    for (const [id, win] of this.windows.entries()) {
      if (win.isDestroyed()) {
        this.windows.delete(id);
        continue;
      }
      list.push(win);
    }
    return list;
  }

  showWindow(id: OverlayWindowId, focusable = false): boolean {
    const win = this.ensureWindow(id);
    if (!win) return false;
    if (win.isVisible() && !focusable) {
      return true;
    }
    win.show(focusable);
    return true;
  }

  hideWindow(id: OverlayWindowId): void {
    const win = this.getWindow(id);
    if (!win || !win.isVisible()) return;
    win.hide();
  }

  toggleWindow(id: OverlayWindowId, explicit?: boolean): boolean {
    const win = this.getWindow(id);
    const shouldShow = explicit ?? !(win?.isVisible() ?? false);
    if (shouldShow) return this.showWindow(id, false);
    this.hideWindow(id);
    return false;
  }

  releaseWindow(id: OverlayWindowId): void {
    const win = this.getWindow(id);
    if (win) {
      win.close();
      this.windows.delete(id);
    }
  }

  broadcast(channel: string, payload: unknown): void {
    for (const win of this.getAllWindows()) {
      win.send(channel, payload);
    }
  }

  disposeAll(): void {
    for (const id of [...this.windows.keys()]) {
      this.releaseWindow(id);
    }
  }
}

export function createElectronOverlayFactory(
  preloadPath: string,
  rendererHtmlPath: string,
  devServerUrl?: string,
): ElectronOverlayFactory {
  return {
    createWindow(spec, urlQuery, onMoved) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { BrowserWindow } = require('electron') as typeof import('electron');
      const win = new BrowserWindow({
        x: spec.bounds.x,
        y: spec.bounds.y,
        width: spec.bounds.width,
        height: spec.bounds.height,
        transparent: true,
        frame: false,
        backgroundColor: '#00000000',
        roundedCorners: false,
        title: '',
        resizable: false,
        movable: true,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        autoHideMenuBar: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        focusable: spec.interactive,
        show: false,
        hasShadow: false,
        webPreferences: {
          preload: preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
        },
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      if (isWin10Build19041OrHigher()) {
        // Hide overlays from DXGI/mss vision capture permanently while staying visible to the player.
        win.setContentProtection(true);
      }
      if (!spec.interactive) {
        win.setIgnoreMouseEvents(true, { forward: true });
      }
      if (onMoved) {
        win.on('moved', () => {
          if (!win.isDestroyed()) {
            onMoved(spec.id, win.getBounds());
          }
        });
      }
      if (devServerUrl) {
        void win.loadURL(`${devServerUrl}/overlays/index.html${urlQuery}`);
      } else {
        void win.loadFile(rendererHtmlPath, { search: urlQuery.replace(/^\?/, '') });
      }

      return {
        id: spec.id,
        isDestroyed: () => win.isDestroyed(),
        isVisible: () => !win.isDestroyed() && win.isVisible(),
        show: (focusable = false) => {
          if (win.isDestroyed()) return;
          if (focusable) win.show();
          else win.showInactive();
        },
        hide: () => {
          if (!win.isDestroyed()) win.hide();
        },
        close: () => {
          if (!win.isDestroyed()) win.close();
        },
        setBounds: (b) => {
          if (!win.isDestroyed()) win.setBounds(b);
        },
        getBounds: () => (win.isDestroyed() ? spec.bounds : win.getBounds()),
        setIgnoreMouseEvents: (ignore) => {
          if (!win.isDestroyed()) win.setIgnoreMouseEvents(ignore, { forward: true });
        },
        setContentProtection: (enable) => {
          if (!win.isDestroyed()) win.setContentProtection(enable);
        },
        send: (channel, payload) => {
          if (!win.isDestroyed()) win.webContents.send(channel, payload);
        },
      };
    },
  };
}
