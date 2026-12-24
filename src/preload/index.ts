import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc/contract';
import type { TftCoatBridgeApi } from '@shared/ipc/window-api';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: unknown, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: TftCoatBridgeApi = {
  getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_GET),
  updateConfig: (patch) => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_UPDATE, patch),
  listHotkeys: () => ipcRenderer.invoke(IPC_CHANNELS.HOTKEYS_LIST),
  setHotkey: (id, key) => ipcRenderer.invoke(IPC_CHANNELS.HOTKEYS_SET, { id, key }),
  resetHotkeys: () => ipcRenderer.invoke(IPC_CHANNELS.HOTKEYS_RESET),
  setOverlayStyle: (patch) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_STYLE_SET, patch),
  getSystemStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_STATUS),
  setBorderless: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_SET_BORDERLESS),
  setLoginItem: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_SET_LOGIN_ITEM, { enabled }),
  setDiscordRpc: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_SET_DISCORD_RPC, { enabled }),
  exportDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_EXPORT_DIAGNOSTICS),
  checkUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_CHECK_UPDATE),

  getCatalog: () => ipcRenderer.invoke(IPC_CHANNELS.CATALOG_GET),
  syncMeta: (force) => ipcRenderer.invoke(IPC_CHANNELS.META_SYNC, { force }),
  listComps: () => ipcRenderer.invoke(IPC_CHANNELS.COMPS_LIST),
  saveCustomComp: (comp) => ipcRenderer.invoke(IPC_CHANNELS.COMPS_SAVE_CUSTOM, comp),
  deleteCustomComp: (id) => ipcRenderer.invoke(IPC_CHANNELS.COMPS_DELETE_CUSTOM, { id }),
  importTeamPlannerCode: (code) => ipcRenderer.invoke(IPC_CHANNELS.COMPS_IMPORT_CODE, { code }),
  decodeTeamPlannerCode: (code) => ipcRenderer.invoke(IPC_CHANNELS.COMPS_DECODE_CODE, { code }),
  exportTeamPlannerCode: (compId) => ipcRenderer.invoke(IPC_CHANNELS.COMPS_EXPORT_CODE, { compId }),
  evaluateFlex: (input) => ipcRenderer.invoke(IPC_CHANNELS.FLEX_EVALUATE, input),
  solveSmeech: (input) => ipcRenderer.invoke(IPC_CHANNELS.SMEECH_SOLVE, input),
  solveTraitFlex: (input) => ipcRenderer.invoke(IPC_CHANNELS.TRAIT_FLEX_SOLVE, input),
  setTacticalState: (patch) => ipcRenderer.invoke(IPC_CHANNELS.TACTICAL_STATE_SET, patch),
  pinCustomBoard: (input) => ipcRenderer.invoke(IPC_CHANNELS.COMPS_PIN_CUSTOM_BOARD, input),

  getBridgeStatus: () => ipcRenderer.invoke(IPC_CHANNELS.BRIDGE_STATUS),
  getLiveSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_GET),
  controlSimulator: (action) => ipcRenderer.invoke(IPC_CHANNELS.SIM_CONTROL, action),
  triggerSidecarScan: (target) => ipcRenderer.invoke(IPC_CHANNELS.SIDECAR_TRIGGER_SCAN, { target }),
  overrideOwnedUnit: (req) => ipcRenderer.invoke(IPC_CHANNELS.SIDECAR_OWNED_OVERRIDE, req),
  calibrateRoi: (req) => ipcRenderer.invoke(IPC_CHANNELS.ROI_CALIBRATE, req),
  readClipboard: () => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_READ),
  writeClipboard: (text) => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_WRITE, { text }),

  pinComp: (compId, source) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_PIN_COMP, { compId, source }),
  quickEditComp: (comp) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_QUICK_EDIT, comp),
  toggleOverlayWindow: (windowId, visible) =>
    ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_TOGGLE_WINDOW, { windowId, visible }),
  setOverlayPosition: (key, x, y) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_SET_POSITION, { key, x, y }),
  acceptFlexPivot: (compId) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_FLEX_ACCEPT, { compId }),
  askAiChat: (prompt) => ipcRenderer.invoke(IPC_CHANNELS.AI_CHAT_ASK, { prompt }),
  getAiChatHistory: () => ipcRenderer.invoke(IPC_CHANNELS.AI_CHAT_HISTORY),
  clearAiChat: () => ipcRenderer.invoke(IPC_CHANNELS.AI_CHAT_CLEAR),

  listHistory: (limit) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_LIST, { limit }),
  getHistoryInsights: (size) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_INSIGHTS, { size }),
  getHistoryReport: (matchId) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_REPORT, { matchId }),
  getRecorderStatus: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDER_STATUS),
  startRecorder: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDER_START),
  stopRecorder: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDER_STOP),
  deleteRecording: (matchId) => ipcRenderer.invoke(IPC_CHANNELS.RECORDER_DELETE, { matchId }),
  askMatchReview: (matchId, question) => ipcRenderer.invoke(IPC_CHANNELS.REVIEW_ASK, { matchId, question }),

  onLiveSnapshot: (cb) => subscribe(IPC_EVENTS.LIVE_SNAPSHOT, cb),
  onConfigChanged: (cb) => subscribe(IPC_EVENTS.CONFIG_CHANGED, cb),
  onOverlayStyle: (cb) => subscribe(IPC_EVENTS.OVERLAY_STYLE, cb),
  onHotkeyNotice: (cb) => subscribe(IPC_EVENTS.HOTKEY_NOTICE, cb),
  onAiChatDelta: (cb) => subscribe(IPC_EVENTS.AI_CHAT_DELTA, cb),
  onAiReviewDelta: (cb) => subscribe(IPC_EVENTS.AI_REVIEW_DELTA, cb),
  onHistoryUpdated: (cb) => subscribe(IPC_EVENTS.HISTORY_UPDATED, cb),
  onBridgeStatus: (cb) => subscribe(IPC_EVENTS.BRIDGE_STATUS, cb),
};

contextBridge.exposeInMainWorld('tftcoatApi', api);
