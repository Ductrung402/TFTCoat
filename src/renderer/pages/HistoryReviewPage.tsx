import React, { useRef, useState } from 'react';
import {
  Award,
  Bot,
  Film,
  History,
  Send,
  Square,
  Trash2,
  Video,
} from 'lucide-react';
import { t } from '@renderer/i18n/ui-i18n';
import { useAppStore } from '@renderer/store/app-store';

export const HistoryReviewPage: React.FC = () => {
  const history = useAppStore((s) => s.history);
  const insights = useAppStore((s) => s.insights);
  const insightsSize = useAppStore((s) => s.insightsSize);
  const selectedMatchId = useAppStore((s) => s.selectedMatchId);
  const selectedReport = useAppStore((s) => s.selectedReport);
  const recorderStatus = useAppStore((s) => s.recorderStatus);
  const aiReviewStreaming = useAppStore((s) => s.aiReviewStreaming);
  const lang = useAppStore((s) => s.config.language);

  const setInsightsSize = useAppStore((s) => s.setInsightsSize);
  const selectMatchReport = useAppStore((s) => s.selectMatchReport);
  const startRecorder = useAppStore((s) => s.startRecorder);
  const stopRecorder = useAppStore((s) => s.stopRecorder);
  const deleteRecording = useAppStore((s) => s.deleteRecording);
  const askMatchReview = useAppStore((s) => s.askMatchReview);

  const [question, setQuestion] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const currentEntry = history.find((h) => h.matchId === selectedMatchId) ?? null;
  const reviewStream = selectedMatchId ? aiReviewStreaming[selectedMatchId] : undefined;

  const jumpVideoTo = (sec: number | null) => {
    if (sec == null || !videoRef.current) return;
    videoRef.current.currentTime = sec;
    void videoRef.current.play();
  };

  return (
    <div className="space-y-4">
      {/* Insights & Recorder Status Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#f1be2f]" />
            <span className="font-extrabold text-sm text-[#f7f9fc]">Insights</span>
            {([20, 50, 100] as const).map((sz) => (
              <button
                key={sz}
                onClick={() => void setInsightsSize(sz)}
                className={`px-2.5 py-1 rounded-[7px] font-bold transition ${
                  insightsSize === sz
                    ? 'bg-[#f1be2f] text-[#11151c]'
                    : 'bg-[#171c25] text-[#9da8b9] hover:text-white'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          {insights && (
            <div className="flex flex-wrap gap-3">
              <div className="px-3 py-1.5 rounded-[10px] border border-[#202632] bg-[#121821]">
                <div className="text-[10px] text-[#738096] uppercase">{t('Tổng số trận', lang)}</div>
                <div className="text-sm font-black text-white">{insights.matchCount}</div>
              </div>
              <div className="px-3 py-1.5 rounded-[10px] border border-[#202632] bg-[#121821]">
                <div className="text-[10px] text-[#738096] uppercase">{t('Hạng TB', lang)}</div>
                <div className="text-sm font-black text-[#ffd23f]">#{insights.avgPlacement.toFixed(2)}</div>
              </div>
              <div className="px-3 py-1.5 rounded-[10px] border border-[#202632] bg-[#121821]">
                <div className="text-[10px] text-[#738096] uppercase">{t('Tỷ lệ Top 4', lang)}</div>
                <div className="text-sm font-black text-[#4ade80]">{Math.round(insights.top4Rate * 100)}%</div>
              </div>
              <div className="px-3 py-1.5 rounded-[10px] border border-[#202632] bg-[#121821]">
                <div className="text-[10px] text-[#738096] uppercase">{t('Tỷ lệ Top 1', lang)}</div>
                <div className="text-sm font-black text-[#5ec8ff]">{Math.round(insights.winRate * 100)}%</div>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 p-4 rounded-[14px] border border-[#252d39] bg-[#0e141c] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 min-w-0">
            <span className={`rec-dot ${recorderStatus?.recording ? 'on animate-pulse' : ''}`} />
            <div className="min-w-0">
              <div className="font-extrabold text-[#eef2f7] truncate">
                {recorderStatus?.recording ? 'Đang quay MP4 (Opt-in)' : 'Quay video trận (Opt-in)'}
              </div>
              <div className="text-[#8a9bb0] truncate">
                {recorderStatus?.recordings.length ?? 0} replay MP4 đã lưu · {recorderStatus?.fps ?? 15} FPS
              </div>
            </div>
          </div>

          {recorderStatus?.recording ? (
            <button
              onClick={() => void stopRecorder()}
              className="px-3 py-2 rounded-[8px] bg-[#ef4056] hover:bg-[#ff5a6e] text-white font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <Square className="w-3.5 h-3.5" /> {t('Dừng quay MP4', lang)}
            </button>
          ) : (
            <button
              onClick={() => void startRecorder()}
              className="px-3 py-2 rounded-[8px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <Video className="w-3.5 h-3.5" /> {t('Bắt đầu quay MP4 (Opt-in)', lang)}
            </button>
          )}
        </div>
      </div>

      {/* Main Replay Layout */}
      <div className="replay-layout">
        {/* Left Sticky Match List */}
        <div className="p-3 rounded-[14px] border border-[#202632] bg-gradient-to-b from-[#0d1118] to-[#090c12] space-y-2 max-h-[700px] overflow-y-auto">
          <div className="text-[10px] font-extrabold tracking-widest uppercase text-[#738096] px-1">
            Lịch sử trận ({history.length})
          </div>
          {history.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748b] space-y-2">
              <History className="w-6 h-6 mx-auto opacity-60" />
              <p>Chưa có lịch sử trận. Chạy Simulator tới pha Ended để lưu Match Report S–D.</p>
            </div>
          ) : (
            history.map((m) => {
              const pCls = m.placement ? `p${m.placement}` : '';
              return (
                <button
                  key={m.matchId}
                  onClick={() => void selectMatchReport(m.matchId)}
                  className={`w-full p-3 rounded-[11px] border text-left transition ${
                    selectedMatchId === m.matchId
                      ? 'border-[#f1be2f]/80 bg-gradient-to-b from-[#ffd23f]/15 to-[#f4aa14]/5'
                      : 'border-[#202632] bg-[#0b0e15] hover:border-[#f1be2f]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`replay-place ${pCls}`}>
                      {m.placement ? `#${m.placement}` : 'Match'}
                    </span>
                    {m.overallGrade && (
                      <span className="text-xs font-black text-[#ffd23f]">
                        {m.overallGrade} · {m.overallScore ?? 0}
                      </span>
                    )}
                  </div>
                  <div className="font-bold text-xs text-[#e6ebf3] truncate mt-1.5">
                    {m.compName || 'Linh hoạt'}
                  </div>
                  <div className="text-[11px] text-[#64748b] flex items-center justify-between mt-1">
                    <span>
                      Stage {m.finalStage} · Lv.{m.finalLevel} · {m.wins}W-{m.losses}L
                    </span>
                    {m.videoProtocolUrl && <Film className="w-3.5 h-3.5 text-[#5ec8ff]" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail: Match Report S-D, Video Player, Timeline, AI Review */}
        <div className="space-y-4 min-w-0">
          {selectedReport ? (
            <>
              <div className="mr-panel p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252d39] pb-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#f1be2f]">
                      {t('Báo cáo 5 Trục', lang)} · {selectedReport.summary.dataSource}
                    </div>
                    <h3 className="text-lg font-black text-[#eef2f7] mt-0.5">
                      {selectedReport.targetCompName || 'Đội hình linh hoạt'} · Match {selectedReport.matchId}
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-black text-[#ffd23f] leading-none">
                      {selectedReport.report.overallGrade ?? 'N/A'}
                    </div>
                    <div className="text-xs text-[#8a9bb0] mt-1">
                      {selectedReport.report.overallScore ?? '--'}/100
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {Object.entries(selectedReport.report.dimensions).map(([axis, dim]) => {
                    const g = (dim.grade ?? 'D').toLowerCase();
                    return (
                      <div key={axis} className={`mr-card g-${g}`}>
                        <div className="text-xs font-extrabold uppercase text-[#eef2f7]">{axis}</div>
                        <div className="mr-grade">{dim.grade ?? '-'}</div>
                        <div className="px-2.5 py-0.5 rounded-full border border-[#39424f] bg-[#151b24] text-[11px] font-bold text-[#e6ebf2]">
                          {dim.score ?? '--'}/100
                        </div>
                        <div className="text-[11px] text-[#8a9bb0] truncate max-w-full">
                          {dim.verdictCode}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {currentEntry?.videoProtocolUrl && (
                <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#5ec8ff] flex items-center gap-1.5">
                      <Film className="w-4 h-4" /> Video Replay ({currentEntry.videoProtocolUrl})
                    </span>
                    <button
                      onClick={() => void deleteRecording(currentEntry.matchId)}
                      className="text-[#ff6b7d] hover:text-[#ff8a98] flex items-center gap-1 font-bold"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Xóa video
                    </button>
                  </div>
                  <video
                    ref={videoRef}
                    controls
                    src={currentEntry.videoProtocolUrl}
                    className="w-full max-h-72 rounded-[10px] bg-black"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-2.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#9da8b9]">
                    {t('Dòng thời gian', lang)} ({selectedReport.events.length})
                  </h4>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {selectedReport.events.map((ev, idx) => (
                      <div
                        key={idx}
                        onClick={() => jumpVideoTo(ev.videoSec)}
                        className={`replay-round cursor-pointer ${ev.type === 'level' ? 'leveled' : ''}`}
                      >
                        <div className="h-[40px] rounded-[9px] border border-[#ffcc31]/35 bg-[#ffd23f]/10 grid place-items-center text-xs font-black text-[#ffd23f]">
                          {ev.stage}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#eef2f7]">{ev.type}</span>
                          {ev.videoSec !== null && (
                            <span className="px-2 py-0.5 rounded bg-[#151c26] text-[#5ec8ff] text-[11px] font-bold">
                              @{ev.videoSec}s
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#9da8b9] flex items-center gap-1.5">
                      <Bot className="w-4 h-4 text-[#3fb950]" /> AI Review SSE
                    </h4>
                    <button
                      onClick={() => void askMatchReview(selectedReport.matchId)}
                      className="px-3 py-1.5 rounded-[8px] bg-[#f1be2f] hover:bg-[#ffd451] text-[#11151c] text-xs font-extrabold"
                    >
                      {t('Chấm bài tự động', lang)}
                    </button>
                  </div>

                  <div className="flex-1 min-h-[160px] max-h-60 overflow-y-auto rounded-[10px] border border-[#202632] bg-[#090c12] p-3 text-xs text-[#e6edf5] whitespace-pre-wrap">
                    {reviewStream?.text
                      ? reviewStream.text
                      : 'Bấm "Chấm bài tự động" hoặc hỏi AI về trận đấu này (có hỗ trợ chế độ offline).'}
                  </div>

                  <div className="flex gap-2">
                    <input
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Hỏi AI về mốc roll hoặc ghép đồ của trận..."
                      className="flex-1 h-[34px] px-3 rounded-[8px] bg-[#171c25] border border-[#29313e] text-xs text-[#e8edf5] outline-none focus:border-[#f1be2f]"
                    />
                    <button
                      onClick={() => {
                        if (!selectedReport) return;
                        void askMatchReview(selectedReport.matchId, question.trim() || undefined);
                        setQuestion('');
                      }}
                      className="h-[34px] px-3.5 rounded-[8px] bg-[#3fb950] hover:bg-[#22c55e] text-[#052e12] text-xs font-extrabold flex items-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="p-10 rounded-[16px] border border-[#202632] bg-[#0e121a] text-center text-sm text-[#8a9bb0]">
              Chọn một trận đấu bên trái để xem báo cáo 5 trục S–D, timeline và AI Review.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
