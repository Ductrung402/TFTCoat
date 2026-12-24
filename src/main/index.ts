import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, screen } from 'electron';
import { existsSync, readFileSync } from 'fs';
import { isAbsolute, join } from 'path';
import {
  AugmentSchema,
  autoPositionUnits,
  compFromTeamPlannerCode,
  CompTemplateSchema,
  CompositeMetaProvider,
  ConfigStore,
  decodeTeamPlannerCode,
  DEFAULT_META_FEED_URL,
  encodeTeamPlannerCode,
  StaticCatalog,
} from '@core/index';
import type { Augment, CompTemplate, LiveMatchState } from '@core/schemas';
import {
  checkVcRedistX64,
  GameBridgeAggregator,
  getGameConfigStatus,
  setGameBorderless,
} from '@bridge/index';
import {
  evaluateAllStrategies,
  evaluateFlexComps,
  solveSmeechUnlock,
  solveTraitFlexBoard,
  type SetMechanicsOptions,
} from '@strategy/index';
import {
  CaptureGuard,
  CompEchoGuard,
  computePinnedPanelDefaultPosition,
  createElectronOverlayFactory,
  GameAreaScaler,
  GlobalHotkeyManager,
  IdleReleaseManager,
  OverlayStyleManager,
  OverlayWindowManager,
  SecondScreenManager,
} from '@overlay-runtime/index';
import { PanelEditsStore } from '@overlays/panel-edits-store';
import {
  HealthLogger,
  installReplayProtocol,
  MatchHistoryStore,
  MatchReviewClient,
  Mp4VideoRecorder,
  registerReplayScheme,
  TimelineRecorder,
} from '@analytics/index';
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  IpcSchemas,
  SimulatorActionSchema,
  type OverlayWindowId,
  type SystemStatus,
} from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { AiChatStore, AiStreamClient } from './ai/ai-stream-client';
import { buildVerifiedAiContext, GeminiAdvisorCoordinator } from './ai/gemini-advisor';
import { CustomCompsStore } from './system/custom-comps-store';
import { exportDiagnosticsBundle } from './system/diagnostics';
import { DiscordPresenceManager } from './system/discord-presence';
import { setLoginItemEnabled } from './system/login-item';
import { checkAppUpdate } from './system/updater';

registerReplayScheme();

let mainWindow: BrowserWindow | null = null;

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    backgroundColor: '#0b1020',
    title: 'TFTCoat — No-Overwolf Edition',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.once('ready-to-show', () => win.show());
  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/renderer/index.html`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/renderer/index.html'));
  }
  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  const userDataDir = app.getPath('userData');
  const configStore = new ConfigStore(userDataDir);
  const customComps = new CustomCompsStore(userDataDir);
  const panelEdits = new PanelEditsStore(userDataDir);
  const metaProvider = new CompositeMetaProvider();
  const bundledSeedFile = join(process.cwd(), 'resources', 'data', 'meta-seed.json');
  const enrichCatalogWithModelAugments = (
    baseCatalog: StaticCatalog,
    modelsDir: string,
  ): StaticCatalog => {
    const resolvedModelsDir = isAbsolute(modelsDir) ? modelsDir : join(process.cwd(), modelsDir);
    const candidates = [
      join(resolvedModelsDir, 'augment_names_vi.json'),
      join(process.cwd(), 'models', 'augment_names_vi.json'),
    ];
    const namesFile = candidates.find((p) => existsSync(p));
    if (!namesFile) return baseCatalog;
    try {
      const rawMap = JSON.parse(readFileSync(namesFile, 'utf8')) as Record<string, string>;
      const augList: Augment[] = structuredClone(baseCatalog.augments);
      const inferRarity = (id: string): Augment['rarity'] => {
        if (/Prismatic|III\b|Diamond|Crown/i.test(id)) return 'prismatic';
        if (/_Gold\b|II\b/i.test(id)) return 'gold';
        if (/_Silver\b|I\b/i.test(id)) return 'silver';
        return 'gold';
      };

      for (const [rawId, viName] of Object.entries(rawMap)) {
        if (!rawId || !viName) continue;
        const stripped = rawId.replace(/^DA_(?:\d+_)?|^TFT\d*_Augment_/, '');
        const existing =
          baseCatalog.resolveAugment(rawId) ??
          baseCatalog.resolveAugment(`TFT_Augment_${stripped}`) ??
          baseCatalog.resolveAugment(viName);
        if (existing) {
          const target = augList.find((a) => a.id === existing.id);
          if (target) {
            if (!target.aliases.includes(rawId)) target.aliases.push(rawId);
            if (!target.aliases.includes(viName)) target.aliases.push(viName);
          }
        } else {
          const enName = stripped.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
          const parsed = AugmentSchema.safeParse({
            id: rawId,
            aliases: [rawId, viName],
            name: { vi: viName, en: enName || rawId },
            rarity: inferRarity(rawId),
            globalTier: 'B',
            compTiers: {},
          });
          if (parsed.success) augList.push(parsed.data);
        }
      }
      return new StaticCatalog({ ...baseCatalog.toSnapshot(), augments: augList });
    } catch {
      return baseCatalog;
    }
  };
  let catalog = enrichCatalogWithModelAugments(new StaticCatalog(), configStore.get().modelsDir);

  const scaler = new GameAreaScaler();
  const primaryDisplay = screen.getPrimaryDisplay();
  scaler.setBounds(primaryDisplay.bounds, primaryDisplay.scaleFactor);

  const overlayFactory = createElectronOverlayFactory(
    join(__dirname, '../preload/index.js'),
    join(__dirname, '../renderer/overlays/index.html'),
    process.env.ELECTRON_RENDERER_URL,
  );
  const overlayMgr = new OverlayWindowManager(overlayFactory, (id, movedBounds) => {
    const g = scaler.getBounds();
    const normX = Number(Math.max(0, Math.min(0.95, (movedBounds.x - g.x) / Math.max(1, g.width))).toFixed(4));
    const normY = Number(Math.max(0, Math.min(0.95, (movedBounds.y - g.y) / Math.max(1, g.height))).toFixed(4));
    configStore.update({ windowPositions: { [id]: { x: normX, y: normY } } });
  });
  const secondScreen = new SecondScreenManager();
  const styleMgr = new OverlayStyleManager(userDataDir);
  const hotkeys = new GlobalHotkeyManager(userDataDir, {
    register: (acc, cb) => globalShortcut.register(acc, cb),
    unregister: (acc) => globalShortcut.unregister(acc),
  });
  const captureGuard = new CaptureGuard(() => scaler.getBounds());
  const idleRelease = new IdleReleaseManager();
  const echoGuard = new CompEchoGuard();

  const timelineRecorder = new TimelineRecorder(userDataDir);
  const cfgInit = configStore.get();
  let videoRecorder: Mp4VideoRecorder | null = null;
  let replayProtocolInstalled = false;
  const ensureVideoRecorder = (): Mp4VideoRecorder => {
    const cfgNow = configStore.get();
    if (!replayProtocolInstalled) {
      replayProtocolInstalled = true;
      installReplayProtocol((matchId) => videoRecorder?.resolveVideoPath(matchId) ?? null);
    }
    if (!videoRecorder) {
      videoRecorder = new Mp4VideoRecorder(
        userDataDir,
        cfgNow.recorder.outputDir || undefined,
        cfgNow.recorder.fps,
        cfgNow.recorder.maxStorageGb,
      );
    }
    return videoRecorder;
  };
  if (cfgInit.features.videoRecorder || cfgInit.recorder.autoRecord) {
    ensureVideoRecorder();
  }
  const historyStore = new MatchHistoryStore(userDataDir);
  const aiChatStore = new AiChatStore(userDataDir);
  const aiStreamClient = new AiStreamClient();
  const geminiCoordinator = new GeminiAdvisorCoordinator();
  const matchReviewClient = new MatchReviewClient(userDataDir);
  const discordRpc = new DiscordPresenceManager();
  discordRpc.setEnabled(cfgInit.discordRpcEnabled);

  let pinnedCompId: string | null = catalog.comps[0]?.id ?? null;
  let lastWasInMatch = false;
  let tacticalState: SetMechanicsOptions = {
    smeechMode: 'optimal_swap',
    smeechTargetActive: false,
    collabRoster: [],
    collabTargetLevel: 8,
  };

  const bridge = new GameBridgeAggregator({
    userDataDir,
    config: cfgInit,
    spawnSidecar: cfgInit.vision.enabled,
    onCapturePrepare: (zone) => {
      if (zone === 'augment_cards') {
        captureGuard.setPicking(true, overlayMgr.getAllWindows());
      }
    },
    onCaptureDone: () => {
      // Keep permanent WDA_EXCLUDEFROMCAPTURE protection intact on Win10 2004+ overlays.
    },
  });

  const healthLogger = new HealthLogger(userDataDir, app.getVersion(), () => bridge.getStatus().inMatch);
  const ungracefulLastExit = healthLogger.start();

  const getAllComps = (): CompTemplate[] => [...customComps.list(), ...catalog.comps];
  const getPinnedComp = (): CompTemplate | null => {
    if (!pinnedCompId) return null;
    const edited = panelEdits.get(pinnedCompId);
    if (edited) return edited;
    return getAllComps().find((c) => c.id === pinnedCompId) ?? null;
  };

  const defineAllOverlays = () => {
    const g = scaler.getBounds();
    const saved = configStore.get().windowPositions;
    const withSavedPos = (
      id: OverlayWindowId,
      fallback: { x: number; y: number; width: number; height: number },
    ) => {
      const pos = saved[id];
      if (!pos) return fallback;
      const px = Math.max(
        g.x,
        Math.min(g.x + g.width - fallback.width, g.x + Math.round(pos.x * g.width)),
      );
      const py = Math.max(
        g.y,
        Math.min(g.y + g.height - fallback.height, g.y + Math.round(pos.y * g.height)),
      );
      return { ...fallback, x: px, y: py };
    };
    const panelPos = computePinnedPanelDefaultPosition(g, { width: 440, height: 500 });
    overlayMgr.define({ id: 'static-overlay', bounds: { x: g.x, y: g.y, width: g.width, height: g.height }, interactive: false });
    overlayMgr.define({ id: 'pinned-panel', bounds: withSavedPos('pinned-panel', { ...panelPos, width: 440, height: 500 }), interactive: true, clipCards: true });
    overlayMgr.define({ id: 'smeech-flex-panel', bounds: withSavedPos('smeech-flex-panel', scaler.fromReference1080({ x: 30, y: 120, width: 430, height: 540 })), interactive: true, clipCards: true });
    overlayMgr.define({ id: 'item-tray', bounds: withSavedPos('item-tray', scaler.fromReference1080({ x: 290, y: 110, width: 290, height: 340 })), interactive: true });
    overlayMgr.define({ id: 'carousel', bounds: withSavedPos('carousel', scaler.fromNormalized({ x: 0.34, y: 0.12, width: 0.32, height: 0.25 })), interactive: true });
    overlayMgr.define({ id: 'balance', bounds: withSavedPos('balance', scaler.fromNormalized({ x: 0.38, y: 0.79, width: 0.24, height: 0.06 })), interactive: true });
    overlayMgr.define({ id: 'set-mechanics', bounds: withSavedPos('set-mechanics', scaler.fromReference1080({ x: 600, y: 380, width: 320, height: 320 })), interactive: true });
    overlayMgr.define({ id: 'ai-chat', bounds: withSavedPos('ai-chat', scaler.fromReference1080({ x: 40, y: 180, width: 340, height: 400 })), interactive: true });
    overlayMgr.define({ id: 'flex-banner', bounds: withSavedPos('flex-banner', scaler.fromNormalized({ x: 0.34, y: 0.1, width: 0.32, height: 0.08 })), interactive: true });
  };
  defineAllOverlays();

  const buildSnapshot = (): LiveSnapshotPayload => {
    const live = bridge.getState();
    const pinned = getPinnedComp();
    const cfg = configStore.get();
    const strategy = live
      ? evaluateAllStrategies(live, pinned, catalog, cfg, undefined, tacticalState)
      : null;
    return {
      liveState: live,
      strategy,
      pinnedComp: pinned,
      catalog: { ...catalog.toSnapshot(), comps: getAllComps() },
      simulator: bridge.simulator.getSimulatorStatus(),
    };
  };

  const broadcastEvent = (channel: string, payload: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
    overlayMgr.broadcast(channel, payload);
  };

  const pushSnapshot = () => {
    broadcastEvent(IPC_EVENTS.LIVE_SNAPSHOT, buildSnapshot());
  };

  const TEMPORARILY_DISABLED_OVERLAYS = new Set<OverlayWindowId>([
    'carousel',
    'item-tray',
    'balance',
    'ai-chat',
    'set-mechanics',
    'smeech-flex-panel',
  ]);
  const userHiddenOverlays = new Set<OverlayWindowId>();
  const userPinnedVisibleOverlays = new Set<OverlayWindowId>();
  const recordOverlayToggle = (id: OverlayWindowId, visible: boolean) => {
    if (visible) {
      userHiddenOverlays.delete(id);
    } else {
      userHiddenOverlays.add(id);
      userPinnedVisibleOverlays.delete(id);
    }
  };

  const syncOverlayVisibility = (state: LiveMatchState | null) => {
    const cfg = configStore.get();
    const inMatch = Boolean(state?.inMatch);
    const gameFocused = state?.visionMeta?.gameForeground !== false;
    if (state?.phase === 'augment_pick' && gameFocused) {
      captureGuard.setPicking(true, overlayMgr.getAllWindows());
    }

    // Temporarily disabled overlays stay hidden regardless of saved config.json flags.
    for (const disabledId of TEMPORARILY_DISABLED_OVERLAYS) {
      overlayMgr.hideWindow(disabledId);
    }

    if (!inMatch) {
      for (const id of [
        'static-overlay',
        'pinned-panel',
        'smeech-flex-panel',
        'flex-banner',
      ] as OverlayWindowId[]) {
        if (!userPinnedVisibleOverlays.has(id)) {
          overlayMgr.hideWindow(id);
        }
      }
      return;
    }

    // Alt+Tab / unfocused game: temporarily hide all live overlays without terminating the match
    if (!gameFocused) {
      for (const id of [
        'static-overlay',
        'pinned-panel',
        'smeech-flex-panel',
        'flex-banner',
      ] as OverlayWindowId[]) {
        overlayMgr.hideWindow(id);
      }
      return;
    }

    const anyStaticLayerEnabled = Boolean(
      cfg.features.shopSuggest ||
        cfg.features.augmentSuggest ||
        cfg.features.itemSelectSuggest ||
        cfg.features.streakAlert ||
        cfg.features.hotkeyReminder,
    );
    if (anyStaticLayerEnabled && !userHiddenOverlays.has('static-overlay')) {
      overlayMgr.showWindow('static-overlay', false);
    } else {
      overlayMgr.hideWindow('static-overlay');
    }

    if (cfg.features.pinnedPanel && !userHiddenOverlays.has('pinned-panel')) {
      overlayMgr.showWindow('pinned-panel', false);
    } else {
      overlayMgr.hideWindow('pinned-panel');
    }

    if (userPinnedVisibleOverlays.has('smeech-flex-panel') && !userHiddenOverlays.has('smeech-flex-panel')) {
      overlayMgr.showWindow('smeech-flex-panel', false);
    }
  };

  bridge.onStateChange((state) => {
    const cfg = configStore.get();
    if (state.inMatch && !lastWasInMatch) {
      lastWasInMatch = true;
      userHiddenOverlays.clear();
      userPinnedVisibleOverlays.clear();
      secondScreen.onMatchStateChange(true, cfg.hideMainInGame, mainWindow, screen.getAllDisplays(), screen.getPrimaryDisplay().id);
      if (cfg.features.pinnedPanel) overlayMgr.showWindow('pinned-panel', false);
      if (cfg.features.hotkeyReminder) overlayMgr.showWindow('static-overlay', false);
      if (cfg.features.videoRecorder && cfg.recorder.autoRecord) {
        ensureVideoRecorder().startRecording(state.matchId);
      }
    }

    if (state.inMatch) {
      timelineRecorder.recordState(state, videoRecorder?.getActiveStartedAt() ?? null);
      const pinned = getPinnedComp();
      const cfgNow = configStore.get();
      const snapStrategy = evaluateAllStrategies(state, pinned, catalog, cfgNow, undefined, tacticalState);
      timelineRecorder.recordFeatureSnapshot(state, snapStrategy.features, snapStrategy.localGameplan);
      discordRpc.updateActivity({ inMatch: true, stage: state.stage, compName: pinned?.name });
    }

    if (state.phase === 'ended' && lastWasInMatch) {
      lastWasInMatch = false;
      tacticalState = {
        smeechMode: 'optimal_swap',
        smeechTargetActive: false,
        collabRoster: [],
        collabTargetLevel: 8,
      };
      secondScreen.onMatchStateChange(false, cfg.hideMainInGame, mainWindow, screen.getAllDisplays(), screen.getPrimaryDisplay().id);
      let videoPath: string | null = null;
      if (videoRecorder?.getStatus().recording) {
        const recStatus = videoRecorder.stopRecording();
        videoPath = recStatus.recordings[0]?.filePath ?? null;
      }
      const record = timelineRecorder.finalizeMatch(state, getPinnedComp(), catalog, videoPath);
      historyStore.recordCompletedMatch(record);
      discordRpc.updateActivity({ inMatch: false });
      broadcastEvent(IPC_EVENTS.HISTORY_UPDATED, { latestMatchId: record.matchId });
    }

    syncOverlayVisibility(state);
    pushSnapshot();
  });

  bridge.onStatusChange((status) => {
    broadcastEvent(IPC_EVENTS.BRIDGE_STATUS, status);
  });

  hotkeys.bind('main', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else mainWindow.show();
  });
  hotkeys.bind('panel', () => recordOverlayToggle('pinned-panel', overlayMgr.toggleWindow('pinned-panel')));
  hotkeys.bind('tray', () => {
    broadcastEvent(IPC_EVENTS.HOTKEY_NOTICE, {
      text: 'Khay đồ / Đi chợ / Thanh cân bằng đang tạm đóng',
      kind: 'info',
    });
  });
  hotkeys.bind('chat', () => {
    broadcastEvent(IPC_EVENTS.HOTKEY_NOTICE, {
      text: 'Chức năng Chat / Icon đang tạm đóng',
      kind: 'info',
    });
  });
  hotkeys.bind('icons', () => {
    broadcastEvent(IPC_EVENTS.HOTKEY_NOTICE, {
      text: 'Chức năng Chat / Icon đang tạm đóng',
      kind: 'info',
    });
  });
  globalShortcut.register('Alt+S', () => {
    broadcastEvent(IPC_EVENTS.HOTKEY_NOTICE, {
      text: 'Chức năng quét màn hình đang tạm đóng',
      kind: 'info',
    });
  });

  idleRelease.configure(
    (['static-overlay', 'carousel', 'balance', 'flex-banner'] as OverlayWindowId[]).map((id) => ({
      name: id,
      isVisible: () => overlayMgr.getWindow(id)?.isVisible() ?? false,
      release: () => overlayMgr.releaseWindow(id),
    })),
  );
  idleRelease.startPolling(() => bridge.getStatus().inMatch);

  // IPC Handlers
  ipcMain.handle(IPC_CHANNELS.CONFIG_GET, () => configStore.get());
  ipcMain.handle(IPC_CHANNELS.CONFIG_UPDATE, (_e, patch) => {
    const updated = configStore.update((patch ?? {}) as Record<string, unknown>);
    bridge.pushSidecarConfig(updated);
    discordRpc.setEnabled(updated.discordRpcEnabled);
    broadcastEvent(IPC_EVENTS.CONFIG_CHANGED, updated);
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.HOTKEYS_LIST, () => hotkeys.list());
  ipcMain.handle(IPC_CHANNELS.HOTKEYS_SET, (_e, raw) => {
    const { id, key } = IpcSchemas.HotkeysSetReq.parse(raw);
    return hotkeys.setHotkey(id, key);
  });
  ipcMain.handle(IPC_CHANNELS.HOTKEYS_RESET, () => hotkeys.resetAll());

  ipcMain.handle(IPC_CHANNELS.OVERLAY_STYLE_SET, (_e, raw) => {
    const patch = IpcSchemas.OverlayStylePatchReq.parse(raw);
    const next = styleMgr.set(patch);
    configStore.update({ overlayStyle: next });
    broadcastEvent(IPC_EVENTS.OVERLAY_STYLE, next);
    return next;
  });

  const buildSystemStatus = async (): Promise<SystemStatus> => {
    const gameConfig = await getGameConfigStatus();
    const vc = checkVcRedistX64();
    return {
      appVersion: app.getVersion(),
      isElevated: false,
      vcRedistOk: vc.ok,
      vcRedistMessage: vc.message,
      ungracefulLastExit,
      gameConfig,
      bridge: bridge.getStatus(),
    };
  };

  ipcMain.handle(IPC_CHANNELS.SYSTEM_STATUS, () => buildSystemStatus());
  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_BORDERLESS, () => setGameBorderless());
  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_LOGIN_ITEM, (_e, raw) => {
    const { enabled } = IpcSchemas.BooleanToggleReq.parse(raw);
    const actual = setLoginItemEnabled(enabled);
    configStore.update({ launchAtLogin: actual });
    return { enabled: actual };
  });
  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_DISCORD_RPC, (_e, raw) => {
    const { enabled } = IpcSchemas.BooleanToggleReq.parse(raw);
    discordRpc.setEnabled(enabled);
    configStore.update({ discordRpcEnabled: enabled });
    return { enabled };
  });
  ipcMain.handle(IPC_CHANNELS.SYSTEM_EXPORT_DIAGNOSTICS, async () => {
    const status = await buildSystemStatus();
    return exportDiagnosticsBundle(userDataDir, status, configStore.get(), healthLogger.getSummary());
  });
  ipcMain.handle(IPC_CHANNELS.SYSTEM_CHECK_UPDATE, () => checkAppUpdate(app.getVersion()));

  const performMetaSync = async (force: boolean) => {
    const cfg = configStore.get();
    const cacheDir = join(userDataDir, 'meta-cache');
    const preSyncedStatic = join(process.cwd(), 'resources', 'meta-cache', 'static-catalog.json');
    const seedSource = existsSync(preSyncedStatic) ? preSyncedStatic : bundledSeedFile;
    const t0 = performance.now();
    const synced = await metaProvider.sync({
      cacheDir,
      bundledSeedFile: seedSource,
      metaFeedUrl: cfg.metaFeedUrl.trim() || DEFAULT_META_FEED_URL,
      force,
    });
    healthLogger.recordLatency(performance.now() - t0);
    catalog = enrichCatalogWithModelAugments(synced.catalog, cfg.modelsDir);
    if (!pinnedCompId || !getAllComps().some((c) => c.id === pinnedCompId)) {
      pinnedCompId = catalog.comps[0]?.id ?? null;
    }
    pushSnapshot();
    return synced.result;
  };

  ipcMain.handle(IPC_CHANNELS.CATALOG_GET, () => ({ ...catalog.toSnapshot(), comps: getAllComps() }));
  ipcMain.handle(IPC_CHANNELS.META_SYNC, async (_e, raw) => {
    const { force } = IpcSchemas.MetaSyncReq.parse(raw ?? {});
    return performMetaSync(force ?? true);
  });

  ipcMain.handle(IPC_CHANNELS.COMPS_LIST, () => getAllComps());
  ipcMain.handle(IPC_CHANNELS.COMPS_SAVE_CUSTOM, (_e, raw) => {
    const comp = CompTemplateSchema.parse(raw);
    const list = customComps.saveComp(comp);
    pushSnapshot();
    return [...list, ...catalog.comps];
  });
  ipcMain.handle(IPC_CHANNELS.COMPS_DELETE_CUSTOM, (_e, raw) => {
    const { id } = IpcSchemas.IdReq.parse(raw);
    const list = customComps.deleteComp(id);
    if (pinnedCompId === id) pinnedCompId = catalog.comps[0]?.id ?? null;
    pushSnapshot();
    return [...list, ...catalog.comps];
  });
  ipcMain.handle(IPC_CHANNELS.COMPS_IMPORT_CODE, (_e, raw) => {
    const { code } = IpcSchemas.ImportCodeReq.parse(raw);
    const decoded = decodeTeamPlannerCode(code, catalog);
    if (!decoded) {
      return { ok: false, error: 'Mã Team Planner không đúng định dạng (02...TFTSet19)' };
    }
    if (decoded.championIds.length === 0) {
      return {
        ok: false,
        error: `Không khớp tướng Set 19 nào trong mã (${decoded.setTag})${decoded.unknownCodes.length ? `: ${decoded.unknownCodes.slice(0, 4).join(', ')}` : ''}`,
      };
    }
    const comp = compFromTeamPlannerCode(code, catalog);
    if (!comp) return { ok: false, error: 'Không thể tạo đội hình từ mã Team Planner' };
    customComps.saveComp(comp);
    pinnedCompId = comp.id;
    pushSnapshot();
    return { ok: true, comp };
  });
  ipcMain.handle(IPC_CHANNELS.COMPS_DECODE_CODE, (_e, raw) => {
    const { code } = IpcSchemas.ImportCodeReq.parse(raw);
    const decoded = decodeTeamPlannerCode(code, catalog);
    if (!decoded) {
      return {
        ok: false,
        championIds: [],
        unknownCodes: [],
        error: 'Mã Team Planner không đúng định dạng (02...TFTSet19)',
      };
    }
    if (decoded.championIds.length === 0) {
      return {
        ok: false,
        championIds: [],
        setTag: decoded.setTag,
        unknownCodes: decoded.unknownCodes,
        error: `Không khớp tướng Set 19 nào trong mã (${decoded.setTag})`,
      };
    }
    return {
      ok: true,
      championIds: decoded.championIds,
      setTag: decoded.setTag,
      unknownCodes: decoded.unknownCodes,
    };
  });
  ipcMain.handle(IPC_CHANNELS.COMPS_EXPORT_CODE, (_e, raw) => {
    const { compId } = IpcSchemas.ExportCodeReq.parse(raw);
    const comp = getAllComps().find((c) => c.id === compId);
    if (!comp) return { ok: false, error: 'Không tìm thấy đội hình' };
    const code = encodeTeamPlannerCode(
      comp.stages.final.units.map((u) => u.championId),
      catalog,
    );
    return { ok: true, code };
  });
  ipcMain.handle(IPC_CHANNELS.FLEX_EVALUATE, (_e, raw) => {
    const input = IpcSchemas.FlexEvaluateReq.parse(raw);
    return evaluateFlexComps(
      {
        equippedItems: input.items.filter((id) => {
          const cat = catalog.resolveItem(id)?.category;
          return cat !== 'component' && cat !== 'emblem';
        }),
        componentIds: input.items.filter((id) => catalog.resolveItem(id)?.category === 'component'),
        emblems: input.emblems ?? input.items.filter((id) => catalog.resolveItem(id)?.category === 'emblem'),
        championIds: input.championIds,
        augmentIds: input.augmentIds,
        gold: input.gold,
        stage: input.stage,
      },
      catalog,
    );
  });
  ipcMain.handle(IPC_CHANNELS.SMEECH_SOLVE, (_e, raw) => {
    const input = IpcSchemas.SmeechSolveReq.parse(raw);
    const live = bridge.getState();
    return solveSmeechUnlock(
      {
        ...input,
        ownedUnits: input.ownedUnits ?? (live ? Object.keys(live.ownedUnits ?? {}) : []),
        unlockedChampionIds: input.unlockedChampionIds ?? live?.unlockedChampionIds ?? [],
        collabRoster: input.collabRoster ?? tacticalState.collabRoster ?? [],
      },
      catalog,
    );
  });
  ipcMain.handle(IPC_CHANNELS.TRAIT_FLEX_SOLVE, (_e, raw) => {
    const input = IpcSchemas.TraitFlexSolveReq.parse(raw);
    const live = bridge.getState();
    return solveTraitFlexBoard(
      {
        ...input,
        currentBoard: input.currentBoard ?? live?.board.map((u) => u.championId) ?? [],
        benchUnits: input.benchUnits ?? live?.bench.map((u) => u.championId) ?? [],
        currentLevel: input.currentLevel ?? live?.player.level ?? input.targetLevel,
        collabRoster: input.collabRoster ?? tacticalState.collabRoster ?? [],
        unlockedChampionIds: input.unlockedChampionIds ?? live?.unlockedChampionIds ?? [],
        metaComps: getAllComps(),
      },
      catalog,
    );
  });
  ipcMain.handle(IPC_CHANNELS.TACTICAL_STATE_SET, (_e, raw) => {
    const patch = IpcSchemas.TacticalStateSetReq.parse(raw);
    tacticalState = { ...tacticalState, ...patch };
    pushSnapshot();
    return tacticalState;
  });
  ipcMain.handle(IPC_CHANNELS.COMPS_PIN_CUSTOM_BOARD, (_e, raw) => {
    const req = IpcSchemas.PinCustomBoardReq.parse(raw);
    const slots = autoPositionUnits(
      req.championIds.map((championId) => ({
        championId,
        items: [],
        targetStars: 1,
      })),
      (id) => catalog.resolveChampion(id),
    );
    const comp = CompTemplateSchema.parse({
      id: `custom-tactical-${Date.now()}`,
      name: req.name,
      isCustom: true,
      tier: 'S',
      playstyle: 'flex',
      difficulty: 'medium',
      stages: {
        final: {
          targetLevel: Math.max(4, Math.min(10, req.targetLevel ?? slots.length)),
          units: slots,
        },
      },
      coreItems: [],
      recommendedAugments: [],
      neededEmblems: [],
      positioningNotes: req.notes ?? '',
      levelingGuide: '',
    });
    customComps.saveComp(comp);
    pinnedCompId = comp.id;
    pushSnapshot();
    return { comp };
  });

  ipcMain.handle(IPC_CHANNELS.BRIDGE_STATUS, () => bridge.getStatus());
  ipcMain.handle(IPC_CHANNELS.LIVE_GET, () => buildSnapshot());
  ipcMain.handle(IPC_CHANNELS.SIM_CONTROL, (_e, raw) => {
    const act = SimulatorActionSchema.parse(raw);
    if (act.action === 'start') bridge.simulator.start();
    else if (act.action === 'pause') bridge.simulator.pause();
    else if (act.action === 'stop') bridge.simulator.stop();
    else if (act.action === 'reset') bridge.simulator.reset();
    else if (act.action === 'step') bridge.simulator.step();
    else if (act.action === 'seek') {
      if (act.phase) bridge.simulator.seekToPhase(act.phase);
      else if (typeof act.stepIndex === 'number') bridge.simulator.seek(act.stepIndex);
    } else if (act.action === 'setSpeed' && typeof act.speed === 'number') {
      bridge.simulator.setSpeed(act.speed);
    }
    pushSnapshot();
    return bridge.simulator.getSimulatorStatus();
  });

  ipcMain.handle(IPC_CHANNELS.SIDECAR_TRIGGER_SCAN, (_e, raw) => {
    const { target } = IpcSchemas.TriggerScanReq.parse(raw ?? {});
    return { ok: bridge.triggerScan(target) };
  });
  ipcMain.handle(IPC_CHANNELS.SIDECAR_OWNED_OVERRIDE, (_e, raw) => {
    const req = IpcSchemas.OwnedOverrideReq.parse(raw ?? {});
    return { ok: bridge.overrideOwnedUnit(req) };
  });
  ipcMain.handle(IPC_CHANNELS.ROI_CALIBRATE, (_e, raw) => {
    const req = IpcSchemas.RoiCalibrateReq.parse(raw);
    const patch = req.roiKey && req.rect ? { [req.roiKey]: req.rect } : undefined;
    return bridge.updateRoiProfile(req.action, patch);
  });

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_READ, () => ({ text: clipboard.readText() }));
  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_WRITE, (_e, raw) => {
    const { text } = IpcSchemas.ClipboardWriteReq.parse(raw);
    clipboard.writeText(text);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_PIN_COMP, (_e, raw) => {
    const { compId, source } = IpcSchemas.PinCompReq.parse(raw);
    if (compId === null) {
      if (source === 'panel') echoGuard.noteUnpin(getPinnedComp());
      pinnedCompId = null;
    } else {
      const target = getAllComps().find((c) => c.id === compId) ?? null;
      if (source === 'main' && echoGuard.shouldDropSync(target)) {
        return { comp: getPinnedComp() };
      }
      pinnedCompId = compId;
    }
    pushSnapshot();
    return { comp: getPinnedComp() };
  });
  ipcMain.handle(IPC_CHANNELS.OVERLAY_QUICK_EDIT, (_e, raw) => {
    const comp = CompTemplateSchema.parse(raw);
    if (!comp.isCustom) {
      return { comp: getPinnedComp() ?? comp };
    }
    panelEdits.set(comp);
    pinnedCompId = comp.id;
    pushSnapshot();
    return { comp };
  });
  ipcMain.handle(IPC_CHANNELS.OVERLAY_TOGGLE_WINDOW, (_e, raw) => {
    const { windowId, visible } = IpcSchemas.ToggleOverlayReq.parse(raw);
    if (TEMPORARILY_DISABLED_OVERLAYS.has(windowId)) {
      overlayMgr.hideWindow(windowId);
      return { visible: false };
    }
    const actualVisible = overlayMgr.toggleWindow(windowId, visible);
    recordOverlayToggle(windowId, actualVisible);
    return { visible: actualVisible };
  });
  ipcMain.handle(IPC_CHANNELS.OVERLAY_SET_POSITION, (_e, raw) => {
    const { key, x, y } = IpcSchemas.SetPositionReq.parse(raw);
    configStore.update({ windowPositions: { [key]: { x, y } } });
    const win = overlayMgr.getWindow(key as OverlayWindowId);
    if (win) {
      const g = scaler.getBounds();
      const cur = win.getBounds();
      win.setBounds({
        ...cur,
        x: g.x + Math.round(x * g.width),
        y: g.y + Math.round(y * g.height),
      });
    }
    return { ok: true };
  });
  ipcMain.handle(IPC_CHANNELS.OVERLAY_FLEX_ACCEPT, (_e, raw) => {
    const { compId } = IpcSchemas.ExportCodeReq.parse(raw);
    pinnedCompId = compId;
    pushSnapshot();
    return { comp: getPinnedComp() };
  });

  ipcMain.handle(IPC_CHANNELS.AI_CHAT_ASK, (_e, raw) => {
    const { prompt } = IpcSchemas.AiChatAskReq.parse(raw);
    const snap = buildSnapshot();
    const cfgNow = configStore.get();
    aiChatStore.append({
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAt: Date.now(),
      contextStage: snap.liveState?.stage,
    });
    const messageId = `a-${Date.now()}`;
    const onDone = (full: string) => {
      aiChatStore.append({
        id: messageId,
        role: 'assistant',
        content: full,
        createdAt: Date.now(),
        contextStage: snap.liveState?.stage,
      });
    };

    if (!cfgNow.aiProvider.endpointUrl.trim() && snap.liveState && snap.strategy) {
      const ctx = buildVerifiedAiContext(prompt, snap.liveState, snap.pinnedComp, snap.strategy);
      void geminiCoordinator
        .ask(ctx, cfgNow, (delta, done) => broadcastEvent(IPC_EVENTS.AI_CHAT_DELTA, { messageId, delta, done }))
        .then((res) => onDone(res.text));
    } else {
      void aiStreamClient
        .streamAsk(
          {
            prompt,
            config: cfgNow,
            liveState: snap.liveState,
            pinnedComp: snap.pinnedComp,
            strategy: snap.strategy,
            catalog,
          },
          (delta, done) => broadcastEvent(IPC_EVENTS.AI_CHAT_DELTA, { messageId, delta, done }),
        )
        .then(onDone);
    }
    return { ok: true, messageId };
  });
  ipcMain.handle(IPC_CHANNELS.AI_CHAT_HISTORY, () => aiChatStore.list());
  ipcMain.handle(IPC_CHANNELS.AI_CHAT_CLEAR, () => {
    aiChatStore.clear();
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_LIST, (_e, raw) => {
    const { limit } = IpcSchemas.HistoryListReq.parse(raw ?? {});
    return historyStore.list(limit);
  });
  ipcMain.handle(IPC_CHANNELS.HISTORY_INSIGHTS, (_e, raw) => {
    const { size } = IpcSchemas.HistoryInsightsReq.parse(raw);
    return historyStore.insights(size);
  });
  ipcMain.handle(IPC_CHANNELS.HISTORY_REPORT, (_e, raw) => {
    const { matchId } = IpcSchemas.MatchIdReq.parse(raw);
    return timelineRecorder.loadTimeline(matchId);
  });
  ipcMain.handle(IPC_CHANNELS.RECORDER_STATUS, () => {
    const cfgNow = configStore.get();
    if (!videoRecorder && !cfgNow.features.videoRecorder && !cfgNow.recorder.autoRecord) {
      return {
        recording: false,
        activeMatchId: null,
        outputDir: cfgNow.recorder.outputDir || join(userDataDir, 'Videos'),
        fps: cfgNow.recorder.fps,
        recordings: [],
      };
    }
    return ensureVideoRecorder().getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.RECORDER_START, () => ensureVideoRecorder().startRecording());
  ipcMain.handle(IPC_CHANNELS.RECORDER_STOP, () => ensureVideoRecorder().stopRecording());
  ipcMain.handle(IPC_CHANNELS.RECORDER_DELETE, (_e, raw) => {
    const { matchId } = IpcSchemas.MatchIdReq.parse(raw);
    return { ok: ensureVideoRecorder().deleteRecording(matchId) };
  });
  ipcMain.handle(IPC_CHANNELS.REVIEW_ASK, (_e, raw) => {
    const { matchId, question } = IpcSchemas.ReviewAskReq.parse(raw);
    const record = timelineRecorder.loadTimeline(matchId);
    const reviewId = `rev-${Date.now()}`;
    if (!record) {
      broadcastEvent(IPC_EVENTS.AI_REVIEW_DELTA, {
        reviewId,
        matchId,
        delta: 'Không tìm thấy timeline cho trận này.',
        done: true,
      });
      return { ok: false, reviewId };
    }
    void matchReviewClient.streamReview(record, configStore.get(), question ?? '', (delta, done) => {
      broadcastEvent(IPC_EVENTS.AI_REVIEW_DELTA, { reviewId, matchId, delta, done });
    });
    return { ok: true, reviewId };
  });

  mainWindow = createMainWindow();
  bridge.start();

  // Auto-sync latest meta every time the app opens (offline cache/seed fallback built in)
  void performMetaSync(true).catch(() => undefined);

  app.on('before-quit', () => {
    healthLogger.markClean();
    idleRelease.stop();
    globalShortcut.unregister('Alt+S');
    hotkeys.dispose();
    overlayMgr.disposeAll();
    bridge.stop();
    discordRpc.disconnect();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
