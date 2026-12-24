import React, { useState } from 'react';
import {
  Cpu,
  Download,
  Keyboard,
  Monitor,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { HotkeyId } from '@shared/ipc/contract';
import { t } from '@renderer/i18n/ui-i18n';
import { useAppStore } from '@renderer/store/app-store';

type SettingsTab = 'features' | 'hotkeys' | 'vision' | 'system';

const FEATURE_LABELS: Array<{
  key: keyof ReturnType<typeof useAppStore.getState>['config']['features'];
  label: string;
  desc: string;
  disabled?: boolean;
}> = [
  { key: 'pinnedPanel', label: 'Bảng đội hình ghim (Pinned Panel)', desc: 'Hiện dãy tướng & bàn cờ Hex 4×7 đầy đủ' },
  { key: 'shopSuggest', label: 'Đánh dấu tướng trong Shop', desc: 'Tô viền vàng rực & huy hiệu trên 5 ô cửa hàng' },
  { key: 'shopSkipTwoStar', label: 'Bỏ qua tướng đã 2★', desc: 'Tự ẩn đánh dấu khi đã đủ 2 sao (trừ bài reroll 3★)' },
  { key: 'augmentSuggest', label: 'Gợi ý Lõi nâng cấp', desc: 'ONNX CPU + WinRT OCR phân loại S/A/B/C' },
  { key: 'itemTray', label: 'Khay ghép trang bị', desc: 'Tạm đóng để tối ưu lại trải nghiệm trong trận', disabled: true },
  { key: 'carouselSuggest', label: 'Ưu tiên Vòng đi chợ', desc: 'Tạm đóng để tối ưu lại trải nghiệm trong trận', disabled: true },
  { key: 'itemSelectSuggest', label: 'Gợi ý Rương / Armory', desc: 'Chấm điểm & gợi ý tối đa 3 tướng cầm đồ' },
  { key: 'balanceBar', label: 'Thanh cân bằng Thủ / Công', desc: 'Tạm đóng để tối ưu lại trải nghiệm trong trận', disabled: true },
  { key: 'streakAlert', label: 'Cảnh báo chuỗi thắng / thua', desc: 'Nhắc giữ chuỗi tại 2-6 và các mốc lợi tức' },
  { key: 'setMechanics', label: 'Cơ chế mùa & Icon nổi', desc: 'Tạm đóng — Mở Smeech & Flex Hệ đã tích hợp trong Pinned Panel', disabled: true },
  { key: 'autoFlexMode', label: 'Tự động gợi ý xoay bài (Auto-Flex)', desc: 'Công thức 75% Đồ / 25% Lõi (Margin +8)' },
  { key: 'hotkeyReminder', label: 'Thanh nhắc phím tắt', desc: 'Hiện dải keycap nhắc phím nhanh khi vào trận' },
  { key: 'aiChat', label: 'Trợ lý AI Chat (SSE)', desc: 'Tạm đóng để tối ưu lại trải nghiệm trong trận', disabled: true },
  { key: 'videoRecorder', label: 'Quay & phát Video MP4 (Tùy chọn)', desc: 'Tắt mặc định để tiết kiệm RAM/ổ cứng khi khởi động' },
];

export const SettingsPage: React.FC = () => {
  const config = useAppStore((s) => s.config);
  const hotkeys = useAppStore((s) => s.hotkeys);
  const systemStatus = useAppStore((s) => s.systemStatus);
  const bridgeStatus = useAppStore((s) => s.bridgeStatus);
  const lang = config.language;

  const updateConfig = useAppStore((s) => s.updateConfig);
  const setHotkey = useAppStore((s) => s.setHotkey);
  const resetHotkeys = useAppStore((s) => s.resetHotkeys);
  const setOverlayStyle = useAppStore((s) => s.setOverlayStyle);
  const setBorderless = useAppStore((s) => s.setBorderless);
  const setLoginItem = useAppStore((s) => s.setLoginItem);
  const setDiscordRpc = useAppStore((s) => s.setDiscordRpc);
  const exportDiagnostics = useAppStore((s) => s.exportDiagnostics);
  const checkUpdate = useAppStore((s) => s.checkUpdate);
  const resetRoi = useAppStore((s) => s.resetRoi);
  const refreshSystemStatus = useAppStore((s) => s.refreshSystemStatus);

  const [tab, setTab] = useState<SettingsTab>('features');
  const [hotkeyDraft, setHotkeyDraft] = useState<Record<string, string>>({});

  return (
    <div className="space-y-4">
      <div className="tier-group-tabs">
        {[
          { id: 'features', label: t('Công cụ trong trận', lang), icon: Sliders },
          { id: 'hotkeys', label: t('Phím tắt', lang), icon: Keyboard },
          { id: 'vision', label: t('Hiển thị & Vision', lang), icon: Cpu },
          { id: 'system', label: t('Chung & Chẩn đoán', lang), icon: Wrench },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as SettingsTab)}
              className={`flex items-center gap-1.5 ${tab === item.id ? 'active' : ''}`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: 13 Tool Toggles */}
      {tab === 'features' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {FEATURE_LABELS.map((item) => {
            const isTempClosed = Boolean(item.disabled);
            const checked = !isTempClosed && config.features[item.key];
            return (
              <label
                key={item.key}
                className={`tool-card ${isTempClosed ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'} ${checked ? 'on' : ''}`}
              >
                <div className="tool-icon">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <strong className="flex items-center gap-1.5 text-[13.5px] text-[#f1f4f9] truncate">
                    <span className="truncate">{item.label}</span>
                    {isTempClosed && (
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#2a2313] border border-[#f1be2f]/40 text-[9.5px] font-bold text-[#ffd54f]">
                        {t('Tạm đóng', lang)}
                      </span>
                    )}
                  </strong>
                  <span className="block text-[11px] text-[#a9b4c3] mt-0.5">{item.desc}</span>
                </div>
                <input
                  type="checkbox"
                  disabled={isTempClosed}
                  checked={checked}
                  onChange={(e) => {
                    if (isTempClosed) return;
                    void updateConfig({
                      features: { ...config.features, [item.key]: e.target.checked },
                    });
                  }}
                  className="w-4 h-4 accent-[#f1be2f] disabled:cursor-not-allowed"
                />
              </label>
            );
          })}
        </div>
      )}

      {/* Tab 2: 5 Hotkeys */}
      {tab === 'hotkeys' && (
        <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-[#202632] pb-2.5">
            <span className="font-extrabold text-sm text-[#f7f9fc]">{t('Phím tắt', lang)}</span>
            <button
              onClick={() => void resetHotkeys()}
              className="px-3 py-1.5 rounded-[8px] border border-[#2c3644] bg-[#171c25] hover:border-[#f1be2f] text-[#e6edf5] flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> {t('Khôi phục mặc định', lang)}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {hotkeys.map((hk) => {
              const draft = hotkeyDraft[hk.id] ?? hk.key;
              return (
                <div key={hk.id} className="hotkey-row">
                  <div>
                    <div className="font-extrabold text-[#f1f4f9] uppercase">{hk.id}</div>
                    <div className="text-[11px] text-[#8a9bb0]">
                      Mặc định: {hk.defaultKey} · {hk.registered ? 'Đang kích hoạt' : 'Chưa đăng ký'}
                    </div>
                  </div>
                  <input
                    value={draft}
                    onChange={(e) => setHotkeyDraft({ ...hotkeyDraft, [hk.id]: e.target.value })}
                    className="hotkey-key outline-none"
                  />
                  <button
                    onClick={() => void setHotkey(hk.id as HotkeyId, draft)}
                    className="h-[30px] px-3 rounded-[7px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] font-extrabold"
                  >
                    Lưu
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 3: Overlay Style Live Preview + Vision Sidecar */}
      {tab === 'vision' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-3">
            <h3 className="text-sm font-extrabold text-[#f7f9fc]">
              Overlay Style (Zero Backdrop-Blur)
            </h3>

            {/* Live Static Alpha Preview */}
            <div className="p-4 rounded-[10px] border border-[#202632] bg-[#132924]">
              <div
                style={{
                  backgroundColor: `rgba(9, 13, 19, ${config.overlayStyle.bgAlpha})`,
                  opacity: config.overlayStyle.opacity,
                  transform: `scale(${Math.min(1.08, config.overlayStyle.size)})`,
                }}
                className="p-3 rounded-[10px] border border-[#2a3442] text-[#e6edf5] transition-all"
              >
                <div className="text-[11px] font-extrabold text-[#f1be2f]">
                  LIVE OVERLAY PREVIEW ({Math.round(config.overlayStyle.bgAlpha * 100)}% bg ·{' '}
                  {config.overlayStyle.size.toFixed(2)}×)
                </div>
                <div className="text-[11px] text-[#cbd5e1] mt-1">
                  Độ mờ & tỷ lệ khớp trực tiếp với 12 cửa sổ Overlay trong trận.
                </div>
              </div>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#cbd5e1]">
                <span>Độ tối nền (bgAlpha)</span>
                <span>{Math.round(config.overlayStyle.bgAlpha * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={config.overlayStyle.bgAlpha}
                onChange={(e) => void setOverlayStyle({ bgAlpha: Number(e.target.value) })}
                className="w-full accent-[#f1be2f]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#cbd5e1]">
                <span>Độ trong suốt tổng (opacity)</span>
                <span>{Math.round(config.overlayStyle.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={1}
                step={0.05}
                value={config.overlayStyle.opacity}
                onChange={(e) => void setOverlayStyle({ opacity: Number(e.target.value) })}
                className="w-full accent-[#f1be2f]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[#cbd5e1]">
                <span>Kích thước (scale)</span>
                <span>{config.overlayStyle.size.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1.5}
                step={0.05}
                value={config.overlayStyle.size}
                onChange={(e) => void setOverlayStyle({ size: Number(e.target.value) })}
                className="w-full accent-[#f1be2f]"
              />
            </label>
          </div>

          <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#f7f9fc]">Python Sidecar Vision & ROI</h3>
              <button
                onClick={() => void resetRoi()}
                className="px-2.5 py-1 rounded-[7px] bg-[#171c25] border border-[#2a3442] hover:border-[#5ec8ff] text-[#7fd3ff] font-bold"
              >
                Reset ROI 1920×1080
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1 col-span-2">
                <span className="text-[#8a9bb0]">Thư mục Model ONNX (`modelsDir`)</span>
                <input
                  value={config.modelsDir}
                  onChange={(e) => void updateConfig({ modelsDir: e.target.value })}
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Capture Backend</span>
                <select
                  value={config.vision.captureBackend}
                  onChange={(e) =>
                    void updateConfig({
                      vision: {
                        ...config.vision,
                        captureBackend: e.target.value as 'dxcam' | 'wgc' | 'mss',
                      },
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                >
                  <option value="dxcam">dxcam (DXGI Zero-Lag)</option>
                  <option value="wgc">wgc (Windows Graphics Capture)</option>
                  <option value="mss">mss (Fallback CPU)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Luồng CPU ONNX (`onnxThreads`)</span>
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={config.vision.onnxThreads}
                  onChange={(e) =>
                    void updateConfig({
                      vision: { ...config.vision, onnxThreads: Number(e.target.value) },
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Heartbeat (ms)</span>
                <input
                  type="number"
                  min={250}
                  max={2000}
                  step={50}
                  value={config.vision.heartbeatMs}
                  onChange={(e) =>
                    void updateConfig({
                      vision: { ...config.vision, heartbeatMs: Number(e.target.value) },
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Post-Click Delay (ms)</span>
                <input
                  type="number"
                  min={50}
                  max={300}
                  step={10}
                  value={config.vision.postClickDelayMs}
                  onChange={(e) =>
                    void updateConfig({
                      vision: { ...config.vision, postClickDelayMs: Number(e.target.value) },
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Ngôn ngữ Client Game</span>
                <select
                  value={config.vision.clientLanguage}
                  onChange={(e) =>
                    void updateConfig({
                      vision: {
                        ...config.vision,
                        clientLanguage: e.target.value as 'vi' | 'en',
                      },
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                >
                  <option value="vi">Tiếng Việt (vi)</option>
                  <option value="en">English (en)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Chế độ AI Chiến thuật (`aiMode`)</span>
                <select
                  value={config.aiMode}
                  onChange={(e) =>
                    void updateConfig({
                      aiMode: e.target.value as
                        | 'heuristic-only'
                        | 'shadow-compare'
                        | 'hybrid-dual-ai'
                        | 'onnx-primary',
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                >
                  <option value="heuristic-only">Heuristic Offline (Mặc định)</option>
                  <option value="shadow-compare">Shadow Compare (Ghi log đối chiếu)</option>
                  <option value="hybrid-dual-ai">Hybrid Dual AI (ONNX + Gemini)</option>
                  <option value="onnx-primary">ONNX Local Primary</option>
                </select>
              </label>

              <label className="flex items-center gap-2 col-span-2 px-2.5 py-2 rounded-[8px] bg-[#12171f] border border-[#252d39] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.vision.enableOcrFallback}
                  onChange={(e) =>
                    void updateConfig({
                      vision: { ...config.vision, enableOcrFallback: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-[#f1be2f]"
                />
                <span className="text-[#cbd5e1]">
                  Bật WinRT OCR dự phòng (mặc định tắt — đã thay bằng quét 2D Shop Art + Bitmap Digits)
                </span>
              </label>

              <label className="block space-y-1 col-span-2">
                <span className="text-[#8a9bb0]">Ngưỡng ONNX Augment (`augmentConfThreshold`)</span>
                <input
                  type="number"
                  min={0.5}
                  max={0.99}
                  step={0.01}
                  value={config.vision.augmentConfThreshold}
                  onChange={(e) =>
                    void updateConfig({
                      vision: { ...config.vision, augmentConfThreshold: Number(e.target.value) },
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                />
              </label>
            </div>

            <div className="p-2.5 rounded-[8px] bg-[#12171f] border border-[#252d39] text-[#cbd5e1]">
              WinRT OCR Languages: <strong>{bridgeStatus?.ocrLanguages.join(', ') || 'Chưa tải'}</strong> · Avg
              Capture: <strong>{bridgeStatus?.avgCaptureMs.toFixed(1) ?? '0'} ms</strong>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: General, System & Diagnostics */}
      {tab === 'system' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-3">
            <h3 className="text-sm font-extrabold text-[#f7f9fc]">Cấu hình chung & Nguồn dữ liệu</h3>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Ngôn ngữ</span>
                <select
                  value={config.language}
                  onChange={(e) => void updateConfig({ language: e.target.value as 'vi' | 'en' })}
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                >
                  <option value="vi">Tiếng Việt (vi)</option>
                  <option value="en">English (en)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[#8a9bb0]">Riot Region</span>
                <select
                  value={config.riotRegion}
                  onChange={(e) =>
                    void updateConfig({
                      riotRegion: e.target.value as 'vn2' | 'na1' | 'kr' | 'euw1' | 'sea',
                    })
                  }
                  className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                >
                  <option value="vn2">VN2</option>
                  <option value="sea">SEA</option>
                  <option value="kr">KR</option>
                  <option value="na1">NA1</option>
                  <option value="euw1">EUW1</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[#8a9bb0]">Remote Meta JSON Feed URL</span>
              <input
                value={config.metaFeedUrl}
                onChange={(e) => void updateConfig({ metaFeedUrl: e.target.value })}
                placeholder="https://example.com/tftcoat-meta.json"
                className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[#8a9bb0]">Riot API Key (Match-V1 & Rank)</span>
              <input
                type="password"
                value={config.riotApiKey}
                onChange={(e) => void updateConfig({ riotApiKey: e.target.value })}
                placeholder="RGAPI-..."
                className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
              />
            </label>

            <div className="p-3 rounded-[10px] bg-[#12171f] border border-[#252d39] space-y-2">
              <div className="font-bold text-[#f1be2f]">AI Provider (OpenAI-compatible SSE)</div>
              <input
                value={config.aiProvider.endpointUrl}
                onChange={(e) =>
                  void updateConfig({
                    aiProvider: { ...config.aiProvider, endpointUrl: e.target.value },
                  })
                }
                placeholder="Endpoint URL (để trống = Offline Local Coach)"
                className="w-full h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={config.aiProvider.model}
                  onChange={(e) =>
                    void updateConfig({
                      aiProvider: { ...config.aiProvider, model: e.target.value },
                    })
                  }
                  placeholder="Model (gpt-4o-mini)"
                  className="h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                />
                <input
                  type="password"
                  value={config.aiProvider.apiKey}
                  onChange={(e) =>
                    void updateConfig({
                      aiProvider: { ...config.aiProvider, apiKey: e.target.value },
                    })
                  }
                  placeholder="API Key"
                  className="h-[34px] px-2.5 rounded-[8px] bg-[#171c25] border border-[#29313e] text-[#e8edf5]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between p-2.5 rounded-[8px] bg-[#12171f] border border-[#252d39] cursor-pointer">
                <span>Khởi động cùng Windows</span>
                <input
                  type="checkbox"
                  checked={config.launchAtLogin}
                  onChange={(e) => void setLoginItem(e.target.checked)}
                  className="accent-[#f1be2f]"
                />
              </label>
              <label className="flex items-center justify-between p-2.5 rounded-[8px] bg-[#12171f] border border-[#252d39] cursor-pointer">
                <span>Discord Rich Presence</span>
                <input
                  type="checkbox"
                  checked={config.discordRpcEnabled}
                  onChange={(e) => void setDiscordRpc(e.target.checked)}
                  className="accent-[#f1be2f]"
                />
              </label>
              <label className="flex items-center justify-between p-2.5 rounded-[8px] bg-[#12171f] border border-[#252d39] cursor-pointer">
                <span>Tự động quay video MP4 khi vào trận (Opt-in)</span>
                <input
                  type="checkbox"
                  checked={config.recorder.autoRecord}
                  onChange={(e) =>
                    void updateConfig({
                      recorder: { ...config.recorder, autoRecord: e.target.checked },
                    })
                  }
                  className="accent-[#f1be2f]"
                />
              </label>
            </div>
          </div>

          <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#f7f9fc]">Chẩn đoán & Auto-Borderless</h3>
              <button
                onClick={() => void refreshSystemStatus()}
                className="px-2.5 py-1 rounded-[7px] bg-[#171c25] border border-[#29313e] hover:border-[#f1be2f] text-[#e6edf5] flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Làm mới
              </button>
            </div>

            <div className="p-3 rounded-[10px] bg-[#12171f] border border-[#252d39] space-y-1.5 text-[#cbd5e1]">
              <div>Phiên bản: <strong>{systemStatus?.appVersion ?? '2.0.0'}</strong></div>
              <div>Quyền Admin: <strong>{systemStatus?.isElevated ? 'Có' : 'Không'}</strong></div>
              <div>VC++ x64: <strong>{systemStatus?.vcRedistOk ? 'OK' : systemStatus?.vcRedistMessage}</strong></div>
              <div>
                Game Config: <strong>{systemStatus?.gameConfig.found ? systemStatus.gameConfig.label : 'Chưa tìm thấy'}</strong>
              </div>
              {systemStatus?.ungracefulLastExit && (
                <div className="text-[#ffd54f]">
                  Cảnh báo phiên trước: {systemStatus.ungracefulLastExit}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void setBorderless()}
                className="h-[36px] px-3.5 rounded-[9px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] font-extrabold flex items-center gap-1.5"
              >
                <Monitor className="w-4 h-4" /> {t('Ép Game sang Không viền (Borderless)', lang)}
              </button>

              <button
                onClick={() => void exportDiagnostics()}
                className="h-[36px] px-3.5 rounded-[9px] bg-[#171c25] border border-[#29313e] hover:border-[#f1be2f] text-[#e8edf5] font-bold flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" /> {t('Xuất gói chẩn đoán', lang)}
              </button>

              <button
                onClick={() => void checkUpdate()}
                className="h-[36px] px-3.5 rounded-[9px] bg-[#171c25] border border-[#29313e] hover:border-[#5ec8ff] text-[#7fd3ff] font-bold flex items-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" /> {t('Kiểm tra cập nhật', lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
