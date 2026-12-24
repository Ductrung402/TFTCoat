import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { SEED_COMPS } from '@core/index';
import type { OverlayWindowId } from '@shared/ipc/contract';
import {
  applyWorkAreaCap,
  CaptureGuard,
  clampOverlayStyle,
  COMP_ECHO_GUARD_MS,
  CompEchoGuard,
  computePinnedPanelDefaultPosition,
  GameAreaScaler,
  GlobalHotkeyManager,
  HUD_ZONES,
  IdleReleaseManager,
  IN_MATCH_HIDDEN_RELEASE_MS,
  isWin10Build19041OrHigher,
  OUT_OF_MATCH_RELEASE_MS,
  OverlayStyleManager,
  OverlayWindowManager,
  rectsIntersect,
  SecondScreenManager,
  type ElectronOverlayFactory,
  type ManagedOverlayWindow,
} from '@overlay-runtime/index';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tftcoat-m5-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Module M5 overlay-runtime (Standard Electron, Zero Overwolf)', () => {
  it('scales 16:9 game area inside 21:9/16:10 displays and positions Pinned Panel outside 5 HUD zones', () => {
    const scaler = new GameAreaScaler();
    scaler.setBounds({ x: 0, y: 0, width: 3440, height: 1440 }, 1.25);
    const bounds = scaler.getBounds();
    expect(bounds.width).toBe(2560);
    expect(bounds.x).toBe(440);

    const defPos = computePinnedPanelDefaultPosition(bounds, { width: 440, height: 500 });
    const panelRect = { x: defPos.x, y: defPos.y, width: 440, height: 500 };
    for (const hudNorm of Object.values(HUD_ZONES)) {
      expect(rectsIntersect(panelRect, scaler.fromNormalized(hudNorm))).toBe(false);
    }
  });

  it('validates hotkeys, rejects duplicates, supports suspend/resume, and clamps styles', () => {
    const dir = makeTempDir();
    const registered = new Map<string, () => void>();
    const hk = new GlobalHotkeyManager(dir, {
      register: (acc, cb) => {
        registered.set(acc, cb);
        return true;
      },
      unregister: (acc) => {
        registered.delete(acc);
      },
    });

    hk.bind('panel', () => undefined);
    expect(hk.setHotkey('tray', 'Alt+Q').ok).toBe(false); // duplicate Alt+Q
    expect(hk.setHotkey('tray', 'Alt+T').ok).toBe(true);
    hk.suspend();
    expect(registered.size).toBe(0);
    hk.resume();
    expect(registered.has('Alt+Q')).toBe(true);

    const styleMgr = new OverlayStyleManager(dir);
    expect(clampOverlayStyle({ bgAlpha: 2, opacity: 0.1, size: 5 })).toEqual({ bgAlpha: 1, opacity: 0.3, size: 1.5 });
    expect(styleMgr.set({ opacity: 0.85 }).opacity).toBe(0.85);
  });

  it('manages SecondScreenManager (96% workArea / single-display minimize) and CompEchoGuard 3s', () => {
    const ssm = new SecondScreenManager();
    let currentBounds = { x: 100, y: 100, width: 1200, height: 800 };
    let minimized = false;
    const mockWin = {
      isDestroyed: () => false,
      getBounds: () => currentBounds,
      setBounds: (r: typeof currentBounds) => {
        currentBounds = r;
      },
      minimize: () => {
        minimized = true;
      },
      restore: () => {
        minimized = false;
      },
      show: () => undefined,
      isMinimized: () => minimized,
    };

    const displays = [
      { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
      { id: 2, workArea: { x: 1920, y: 0, width: 1920, height: 1040 } },
    ];
    expect(applyWorkAreaCap(displays[1].workArea, 0.96).width).toBe(Math.round(1920 * 0.96));

    ssm.onMatchStateChange(true, true, mockWin, displays, 1);
    expect(currentBounds.x).toBeGreaterThanOrEqual(1920);
    ssm.onMatchStateChange(false, true, mockWin, displays, 1);
    expect(currentBounds.x).toBe(100);

    const echo = new CompEchoGuard();
    echo.noteUnpin(SEED_COMPS[0], 10_000);
    expect(echo.shouldDropSync(SEED_COMPS[0], 10_000 + 1500)).toBe(true);
    expect(echo.shouldDropSync(SEED_COMPS[0], 10_000 + COMP_ECHO_GUARD_MS + 100)).toBe(false);
  });

  it('enforces Electron click-through, non-focus show, CaptureGuard, and IdleRelease (120s/30s)', () => {
    const created: Array<{
      id: OverlayWindowId;
      focusHistory: boolean[];
      ignoreMouse: boolean;
      protectedContent: boolean;
      visible: boolean;
      closed: boolean;
      bounds: { x: number; y: number; width: number; height: number };
    }> = [];

    const mockFactory: ElectronOverlayFactory = {
      createWindow(spec) {
        const rec = {
          id: spec.id,
          focusHistory: [] as boolean[],
          ignoreMouse: false,
          protectedContent: false,
          visible: false,
          closed: false,
          bounds: spec.bounds,
        };
        created.push(rec);
        const win: ManagedOverlayWindow = {
          id: spec.id,
          isDestroyed: () => rec.closed,
          isVisible: () => rec.visible && !rec.closed,
          show: (f = false) => {
            rec.visible = true;
            rec.focusHistory.push(f);
          },
          hide: () => {
            rec.visible = false;
          },
          close: () => {
            rec.closed = true;
          },
          setBounds: (b) => {
            rec.bounds = b;
          },
          getBounds: () => rec.bounds,
          setIgnoreMouseEvents: (ignore) => {
            rec.ignoreMouse = ignore;
          },
          setContentProtection: (enable) => {
            rec.protectedContent = enable;
          },
          send: () => undefined,
        };
        return win;
      },
    };

    const mgr = new OverlayWindowManager(mockFactory);
    mgr.define({ id: 'shop', bounds: { x: 400, y: 900, width: 800, height: 120 }, interactive: false });
    mgr.define({ id: 'pinned-panel', bounds: { x: 700, y: 300, width: 440, height: 500 }, interactive: true });

    mgr.showWindow('shop', false);
    mgr.showWindow('pinned-panel', false);
    // Repeated showWindow calls while already visible must be idempotent (prevents flicker)
    mgr.showWindow('shop', false);
    mgr.showWindow('pinned-panel', false);
    const shopRec = created.find((c) => c.id === 'shop')!;
    const panelRec = created.find((c) => c.id === 'pinned-panel')!;
    expect(shopRec.ignoreMouse).toBe(true); // click-through enabled for non-interactive overlay
    expect(shopRec.focusHistory).toEqual([false]); // showInactive called once (no flicker, never steals focus)
    expect(panelRec.focusHistory).toEqual([false]);
    expect(panelRec.ignoreMouse).toBe(false);

    // CaptureGuard only protects overlays intersecting augment zone
    expect(isWin10Build19041OrHigher('10.0.22631', 'win32')).toBe(true);
    expect(isWin10Build19041OrHigher('10.0.18362', 'win32')).toBe(false);
    const cg = new CaptureGuard(
      () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      () => true,
    );
    cg.setPicking(true, mgr.getAllWindows());
    expect(panelRec.protectedContent).toBe(true);
    expect(shopRec.protectedContent).toBe(false);
    cg.setPicking(false, mgr.getAllWindows());
    expect(panelRec.protectedContent).toBe(false);

    // IdleRelease 30s hidden in-match and 120s out-of-match
    mgr.hideWindow('shop');
    const idle = new IdleReleaseManager();
    idle.configure([
      {
        name: 'shop',
        isVisible: () => mgr.getWindow('shop')?.isVisible() ?? false,
        release: () => mgr.releaseWindow('shop'),
      },
    ]);
    expect(idle.tick(true, 1000)).toEqual([]);
    expect(idle.tick(true, 1000 + IN_MATCH_HIDDEN_RELEASE_MS + 100)).toEqual(['shop']);
    expect(shopRec.closed).toBe(true);

    // Out of match 120s
    mgr.showWindow('shop', false);
    mgr.hideWindow('shop');
    expect(idle.tick(false, 50_000)).toEqual([]);
    expect(idle.tick(false, 50_000 + OUT_OF_MATCH_RELEASE_MS + 100)).toEqual(['shop']);
  });
});
