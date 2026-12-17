import React from 'react';
import {
  Activity,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  SkipForward,
  Square,
} from 'lucide-react';
import { useAppStore } from '@renderer/store/app-store';

const PHASES: Array<{
  id: 'planning' | 'augment_pick' | 'carousel' | 'armory_pick' | 'combat' | 'ended';
  label: string;
}> = [
  { id: 'planning', label: 'Planning' },
  { id: 'augment_pick', label: 'Augment' },
  { id: 'carousel', label: 'Carousel' },
  { id: 'armory_pick', label: 'Armory' },
  { id: 'combat', label: 'Combat' },
  { id: 'ended', label: 'Ended' },
];

export const SimulatorBar: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot);
  const bridge = useAppStore((s) => s.bridgeStatus);
  const controlSimulator = useAppStore((s) => s.controlSimulator);
  const triggerSidecarScan = useAppStore((s) => s.triggerSidecarScan);

  const sim = snapshot?.simulator;
  const live = snapshot?.liveState;

  return (
    <div className="bg-[#0c1017] border-b border-[#202632] px-7 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold border ${
            bridge?.sidecarConnected
              ? 'bg-[#0f3324] text-[#7ff0b5] border-[#39d98a]/50'
              : bridge?.activeSource === 'simulator'
                ? 'bg-[#12263a] text-[#7fd3ff] border-[#5ec8ff]/50'
                : 'bg-[#151a23] text-[#9da8b9] border-[#2a3442]'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          {bridge?.activeSource ?? 'none'} ({bridge?.captureBackend ?? 'none'})
        </span>

        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#151a23] text-[#cbd5e1] border border-[#2a3442]">
          <Cpu className="w-3.5 h-3.5 text-[#f1be2f]" />
          ONNX CPU: {bridge?.onnxAugmentReady ? 'Ready' : 'OCR Fallback'} · OCR:{' '}
          {bridge?.ocrLanguages?.join('/') || 'en'}
        </span>

        {live && (
          <span className="px-2.5 py-1 rounded-full bg-[#2a2313] text-[#ffd54f] border border-[#f1be2f]/45 font-bold">
            Stage {live.stage} · {live.phase} · Lv.{live.player.level} · {live.player.gold}g ·{' '}
            {live.player.hp} HP
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          onClick={() =>
            void controlSimulator({
              action: sim?.running && !sim?.paused ? 'pause' : 'start',
              speed: sim?.speed ?? 1,
            })
          }
          className="px-2.5 py-1 rounded-[7px] bg-[#22c55e] hover:bg-[#3fb950] text-[#052e12] font-extrabold flex items-center gap-1"
        >
          {sim?.running && !sim?.paused ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          )}
          {sim?.running && !sim?.paused ? 'Tạm dừng' : 'Chạy Simulator'}
        </button>

        <button
          onClick={() => void controlSimulator({ action: 'step' })}
          className="px-2 py-1 rounded-[7px] bg-[#171c25] border border-[#2a3442] hover:border-[#f1be2f] text-[#e6edf5] flex items-center gap-1"
        >
          <SkipForward className="w-3.5 h-3.5" /> {(sim?.stepIndex ?? 0) + 1}/{sim?.totalSteps ?? 0}
        </button>

        <button
          onClick={() => void controlSimulator({ action: 'reset' })}
          title="Reset Simulator"
          className="p-1.5 rounded-[7px] bg-[#171c25] border border-[#2a3442] hover:border-[#f1be2f] text-[#e6edf5]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => void controlSimulator({ action: 'stop' })}
          title="Stop Simulator"
          className="p-1.5 rounded-[7px] bg-[#171c25] border border-[#2a3442] hover:border-[#ef4056] text-[#e6edf5]"
        >
          <Square className="w-3 h-3" />
        </button>

        <div className="h-4 w-px bg-[#2a3442] mx-0.5" />

        {PHASES.map((p) => (
          <button
            key={p.id}
            onClick={() => void controlSimulator({ action: 'seek', phase: p.id })}
            className={`px-2 py-1 rounded-[7px] text-[11px] font-bold transition ${
              live?.phase === p.id
                ? 'bg-[#f1be2f] text-[#11151c]'
                : 'bg-[#171c25] text-[#9da8b9] hover:text-[#eef2f8]'
            }`}
          >
            {p.label}
          </button>
        ))}

        <div className="h-4 w-px bg-[#2a3442] mx-0.5" />

        <button
          onClick={() => void triggerSidecarScan('all')}
          className="px-2.5 py-1 rounded-[7px] bg-[#171c25] border border-[#2a3442] hover:border-[#5ec8ff] text-[#7fd3ff] font-bold flex items-center gap-1"
        >
          <ScanLine className="w-3.5 h-3.5" /> Quét ROI
        </button>
      </div>
    </div>
  );
};
