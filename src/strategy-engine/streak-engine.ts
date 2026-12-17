import type { LiveMatchState } from '@core/schemas';

export interface StreakAlertResult {
  active: boolean;
  kind: 'loss-2-6' | 'win-streak' | 'loss-streak' | 'none';
  streakLength: number;
  message: string;
}

export function evaluateStreakAlert(state: LiveMatchState): StreakAlertResult {
  if (state.stage === '2-6' && state.player.lossStreak >= 4) {
    return {
      active: true,
      kind: 'loss-2-6',
      streakLength: state.player.lossStreak,
      message: 'Cảnh báo chuỗi thua 4 trận tại 2-6 — tránh thắng vòng người đá hoặc chốt lợi tức trước 3-1!',
    };
  }
  if (state.player.winStreak >= 4) {
    return {
      active: true,
      kind: 'win-streak',
      streakLength: state.player.winStreak,
      message: `Đang giữ chuỗi thắng ${state.player.winStreak} trận — ưu tiên lên cấp giữ máu & bảo toàn chuỗi.`,
    };
  }
  if (state.player.lossStreak >= 4) {
    return {
      active: true,
      kind: 'loss-streak',
      streakLength: state.player.lossStreak,
      message: `Đang chuỗi thua ${state.player.lossStreak} trận — giữ vững mốc lợi tức 50 vàng.`,
    };
  }
  return { active: false, kind: 'none', streakLength: 0, message: '' };
}
