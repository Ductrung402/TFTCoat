# TFTCoat — Typed IPC & Sidecar WebSocket Contract (`IPC_CONTRACT.md`)

Tài liệu hợp đồng giao tiếp cho bản độc lập No-Overwolf. Mọi kiểu dữ liệu và schema Zod tập trung tại:
- IPC Contract: [src/shared/ipc/contract.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/shared/ipc/contract.ts) & [src/shared/ipc/window-api.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/shared/ipc/window-api.ts)
- Sidecar WS Protocol: [src/shared/ws/sidecar-protocol.ts](file:///C:/Users/ADMIN/Desktop/Tool/TFTCoat/src/shared/ws/sidecar-protocol.ts)

---

## Phần A: WebSocket Protocol (`Python Sidecar <-> Electron Main`)

Endpoint cục bộ: `ws://127.0.0.1:<ephemeral_port>?token=<session_token>`

Cấu trúc gói tin chuẩn (`SidecarWsMessageSchema`):
```json
{
  "type": "hello | state_full | state_patch | capture_prepare | capture_done | health_stats | config_update | roi_calibrate | trigger_scan | manual_owned_override | shutdown | error",
  "ts": 1730000000000,
  "payload": {}
}
```

| Message `type` | Hướng | Nội dung `payload` |
| :--- | :--- | :--- |
| `hello` | Sidecar $\rightarrow$ Main | `{ version, pid, priorityClass, captureBackend, onnxAugmentReady, onnxShopReady, ocrLanguages }` |
| `state_full` | Sidecar $\rightarrow$ Main | `{ state: LiveMatchState }` (đầy đủ trạng thái bàn cờ, cửa hàng, lõi, kho đồ, `ownedUnits`, `visionMeta`) |
| `state_patch` | Sidecar $\rightarrow$ Main | `{ patch: Partial<LiveMatchState>, trigger }` |
| `capture_prepare` | Sidecar $\rightarrow$ Main | `{ zone: "augment_cards" | "shop" | "armory" | "board", requestId }` (kích hoạt `CaptureGuard`) |
| `capture_done` | Sidecar $\rightarrow$ Main | `{ zone, requestId, durationMs }` |
| `health_stats` | Sidecar $\rightarrow$ Main | `{ captureBackend, avgCaptureMs, lastScanMs, ramMb, onnxAugmentReady, ocrReady, queueDepth }` |
| `config_update` | Main $\rightarrow$ Sidecar | `{ modelsDir, vision: AppConfig["vision"], roiProfile }` |
| `roi_calibrate` | Main $\rightarrow$ Sidecar | `{ roiKey?, action: "reset" | "update", roiProfile? }` |
| `trigger_scan` | Main $\rightarrow$ Sidecar | `{ target: "all" | "augment_cards" | "shop" | "item_bench" | "armory" }` |
| `manual_owned_override` | Main $\rightarrow$ Sidecar | `{ championId?: string, delta?: number, resetAll?: boolean }` |
| `shutdown` | Main $\rightarrow$ Sidecar | `{ reason: string }` |
| `error` | Hai chiều | `{ code: string, message: string, fatal?: boolean }` |

---

## Phần B: Typed IPC Channels (`Main <-> Preload <-> Renderer / Overlays`)

### B.1. Request/Response (`ipcRenderer.invoke` / `ipcMain.handle`)

| Nhóm | Channel | Request Schema | Response |
| :--- | :--- | :--- | :--- |
| **Config & System** | `tftcoat:config:get` | — | `AppConfig` |
| | `tftcoat:config:update` | `Partial<AppConfig>` | `AppConfig` |
| | `tftcoat:hotkeys:list` | — | `HotkeyEntry[]` |
| | `tftcoat:hotkeys:set` | `{ id, key }` | `{ ok, error?, list }` |
| | `tftcoat:hotkeys:reset` | — | `HotkeyEntry[]` |
| | `tftcoat:overlay-style:set` | `{ bgAlpha?, opacity?, size? }` | `OverlayStyle` |
| | `tftcoat:system:status` | — | `SystemStatus` (Sidecar, OCR languages, VC++, GameConfig) |
| | `tftcoat:system:set-borderless` | — | `{ ok, error?, gameConfig }` |
| | `tftcoat:system:set-login-item` | `{ enabled }` | `{ enabled }` |
| | `tftcoat:system:set-discord-rpc` | `{ enabled }` | `{ enabled }` |
| | `tftcoat:system:export-diagnostics` | — | `{ path, summary }` |
| | `tftcoat:system:check-update` | — | `{ available, currentVersion, latestVersion? }` |
| **Meta & Comps** | `tftcoat:catalog:get` | — | `CatalogDataset` |
| | `tftcoat:meta:sync` | `{ force? }` | `MetaSyncResult` |
| | `tftcoat:comps:list` | — | `CompTemplate[]` |
| | `tftcoat:comps:save-custom` | `CompTemplate` | `CompTemplate[]` |
| | `tftcoat:comps:delete-custom` | `{ id }` | `CompTemplate[]` |
| | `tftcoat:comps:import-code` | `{ code }` | `{ ok, comp?, error? }` |
| | `tftcoat:comps:export-code` | `{ compId }` | `{ ok, code?, error? }` |
| | `tftcoat:flex:evaluate` | `FlexEvaluateReq` | `FlexEvaluation[]` |
| **Sidecar & Sim** | `tftcoat:bridge:status` | — | `BridgeStatus` |
| | `tftcoat:live:get` | — | `LiveSnapshotPayload` |
| | `tftcoat:sim:control` | `SimulatorAction` | `SimulatorStatus` |
| | `tftcoat:sidecar:trigger-scan` | `{ target? }` | `{ ok }` |
| | `tftcoat:sidecar:owned-override` | `{ championId?, delta?, resetAll? }` | `{ ok }` |
| | `tftcoat:roi:calibrate` | `{ roiKey?, action, rect? }` | `RoiProfile` |
| **Overlays & AI** | `tftcoat:clipboard:read` | — | `{ text }` |
| | `tftcoat:clipboard:write` | `{ text }` | `{ ok }` |
| | `tftcoat:overlay:pin-comp` | `{ compId, source }` | `{ comp }` |
| | `tftcoat:overlay:quick-edit` | `CompTemplate` | `{ comp }` |
| | `tftcoat:overlay:toggle-window` | `{ windowId, visible? }` | `{ visible }` |
| | `tftcoat:overlay:set-position` | `{ key, x, y }` | `{ ok }` |
| | `tftcoat:overlay:flex-accept` | `{ compId }` | `{ comp }` |
| | `tftcoat:ai-chat:ask` | `{ prompt }` | `{ ok, messageId }` |
| | `tftcoat:ai-chat:history` | — | `AiChatMessage[]` |
| | `tftcoat:ai-chat:clear` | — | `{ ok }` |
| **Analytics & Rec** | `tftcoat:history:list` | `{ limit? }` | `MatchHistoryEntry[]` |
| | `tftcoat:history:insights` | `{ size: 20\|50\|100 }` | `MatchInsights` |
| | `tftcoat:history:report` | `{ matchId }` | `MatchTimelineAndReport \| null` |
| | `tftcoat:recorder:status` | — | `RecorderStatus` |
| | `tftcoat:recorder:start` | — | `RecorderStatus` |
| | `tftcoat:recorder:stop` | — | `RecorderStatus` |
| | `tftcoat:recorder:delete` | `{ matchId }` | `{ ok }` |
| | `tftcoat:review:ask` | `{ matchId, question? }` | `{ ok, reviewId }` |

### B.2. Event Streams (Main $\rightarrow$ Renderer / Overlays)
- `tftcoat:event:live-snapshot`
- `tftcoat:event:config-changed`
- `tftcoat:event:overlay-style`
- `tftcoat:event:hotkey-notice`
- `tftcoat:event:ai-chat-delta`
- `tftcoat:event:ai-review-delta`
- `tftcoat:event:history-updated`
- `tftcoat:event:bridge-status`
