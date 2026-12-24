import React, { useEffect, useState } from 'react';
import { Minus, Send, SunDim, Trash2 } from 'lucide-react';
import type { Language } from '@core/i18n/i18n';
import type { AiChatMessage, OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { t } from '@renderer/i18n/ui-i18n';
import { OverlayShell } from '../OverlayShell';

const BG_STEPS = [1, 0.85, 0.7, 0.55, 0.4, 0.25];

export function AiChatOverlay({
  snapshot,
  style,
  lang = 'vi',
}: {
  snapshot?: LiveSnapshotPayload | null;
  style: OverlayStyle;
  lang?: Language;
}) {
  const [expanded, setExpanded] = useState(true);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState<Record<string, string>>({});

  useEffect(() => {
    const api = window.tftcoatApi;
    if (!api) return;
    void api.getAiChatHistory().then(setMessages);
    return api.onAiChatDelta(({ messageId, delta, done }) => {
      setStreaming((prev) => {
        const nextText = (prev[messageId] ?? '') + delta;
        if (done) {
          void api.getAiChatHistory().then(setMessages);
          const copy = { ...prev };
          delete copy[messageId];
          return copy;
        }
        return { ...prev, [messageId]: nextText };
      });
    });
  }, []);

  const submitPrompt = async (text: string) => {
    const api = window.tftcoatApi;
    const cleaned = text.trim();
    if (!api || !cleaned) return;
    setDraft('');
    await api.askAiChat(cleaned);
    const list = await api.getAiChatHistory();
    setMessages(list);
  };

  const stepBgAlpha = () => {
    const idx = BG_STEPS.findIndex((v) => v < style.bgAlpha - 0.01);
    const next = idx >= 0 ? BG_STEPS[idx] : BG_STEPS[0];
    void window.tftcoatApi?.setOverlayStyle({ bgAlpha: next });
  };

  const compName = snapshot?.pinnedComp?.name ?? '';
  const quickSuggestions = [
    compName ? `Bài ${compName} roll ở cấp mấy?` : 'Mốc lên cấp, roll chuẩn là gì?',
    compName ? `Ghép đồ gì cho carry ${compName}?` : 'Meta hiện tại nên chơi bài gì?',
    'Máu thấp thì nên xoay bài như thế nào?',
  ];

  if (!expanded) {
    return (
      <OverlayShell style={style} transparentContainer className="overlay-drag-handle grid place-items-center">
        <button
          onClick={() => setExpanded(true)}
          title="TFTCoat AI (Alt+A)"
          style={{
            background: 'radial-gradient(circle at 30% 25%, #ffe08a, #f1be2f 45%, #b8860b)',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.55), inset 0 0 0 2px rgba(255, 255, 255, 0.25)',
          }}
          className="overlay-no-drag w-[46px] h-[46px] rounded-full text-[#1a1406] text-[13px] font-extrabold cursor-pointer hover:brightness-110"
        >
          AI
        </button>
      </OverlayShell>
    );
  }

  return (
    <OverlayShell style={style} className="flex flex-col text-xs overflow-hidden">
      {/* Header */}
      <div className="overlay-drag-handle flex items-center gap-2 px-2.5 py-1.5 border-b border-[#2a3442]">
        <span className="w-[20px] h-[20px] rounded-full bg-[#f1be2f] text-[#1a1406] grid place-items-center text-[9.5px] font-black shrink-0">
          AI
        </span>
        <div className="flex-1 min-w-0 leading-tight">
          <div className="text-[11.5px] font-bold text-[#e6edf5]">TFTCoat AI</div>
          <div className="text-[9.5px] text-[#8a9bb0] truncate">
            {compName ? `${t('Đang ghim', lang)}: ${compName}` : t('Hỏi nhanh trong trận', lang)}
          </div>
        </div>
        <button
          onClick={() => void window.tftcoatApi?.clearAiChat().then(() => setMessages([]))}
          title={t('Xoá', lang)}
          className="overlay-no-drag h-[20px] px-1.5 rounded-[6px] border border-[#2a3442] text-[10px] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f] flex items-center gap-1"
        >
          <Trash2 className="w-3 h-3" />
        </button>
        <button
          onClick={stepBgAlpha}
          title={`${t('Độ đậm', lang)}: ${Math.round(style.bgAlpha * 100)}%`}
          className="overlay-no-drag h-[20px] px-1.5 rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
        >
          <SunDim className="w-3 h-3" />
        </button>
        <button
          onClick={() => setExpanded(false)}
          title="Thu gọn (Alt+A)"
          className="overlay-no-drag h-[20px] px-1.5 rounded-[6px] border border-[#2a3442] text-[#8a9bb0] hover:border-[#f1be2f] hover:text-[#f1be2f]"
        >
          <Minus className="w-3 h-3" />
        </button>
      </div>

      {/* Chat Log */}
      <div className="flex-1 min-h-0 overflow-y-auto overlay-scroll p-2 space-y-1.5 flex flex-col">
        {messages.length === 0 && Object.keys(streaming).length === 0 ? (
          <div className="my-auto text-center space-y-2 px-1">
            <div className="text-[10.5px] text-[#8a9bb0]">
              {t('Hỏi nhanh trong trận', lang)} — AI đọc trực tiếp bài ghim, trang bị & lõi của bạn.
            </div>
            <div className="flex flex-wrap gap-1 justify-center">
              {quickSuggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => void submitPrompt(s)}
                  className="px-2 py-1 rounded-full border border-[#2a3442] bg-[#111823]/85 text-[10px] text-[#e6edf5] hover:border-[#f1be2f] hover:text-[#f1be2f]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  backgroundColor:
                    m.role === 'user'
                      ? `rgba(43, 36, 16, ${Math.max(0.75, style.bgAlpha)})`
                      : `rgba(20, 28, 39, ${Math.max(0.75, style.bgAlpha)})`,
                }}
                className={`max-w-[88%] px-2.5 py-1.5 rounded-[9px] text-[11px] leading-[1.4] whitespace-pre-wrap select-text ${
                  m.role === 'user'
                    ? 'self-end border border-[#5a4a14]'
                    : 'self-start border border-[#2a3442]'
                }`}
              >
                {m.content}
              </div>
            ))}
            {Object.entries(streaming).map(([id, text]) => (
              <div
                key={id}
                style={{ backgroundColor: 'rgba(20, 28, 39, 0.9)' }}
                className="self-start max-w-[88%] px-2.5 py-1.5 rounded-[9px] border border-[#2a3442] text-[11px] leading-[1.4] whitespace-pre-wrap"
              >
                {text}
                <span className="text-[#f1be2f] animate-pulse">▍</span>
              </div>
            ))}
          </>
        )}
      </div>

      {/* Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt(draft);
        }}
        className="flex gap-1.5 px-2 pt-1.5 pb-1 border-t border-[#2a3442]"
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={1000}
          placeholder="Hỏi TFTCoat AI... (Enter)"
          className="flex-1 min-w-0 h-[26px] px-2 rounded-[7px] bg-[#0f151e]/85 border border-[#2a3442] text-[11px] text-[#e6edf5] outline-none focus:border-[#f1be2f]"
        />
        <button
          type="submit"
          className="h-[26px] px-2.5 rounded-[7px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#1a1406] font-bold flex items-center gap-1"
        >
          <Send className="w-3 h-3" />
        </button>
      </form>
      <div className="px-2 pb-1 text-right text-[9px] text-[#55657a]">Alt+A / Esc</div>
    </OverlayShell>
  );
}
