import React from 'react';
import type { Language } from '@core/i18n/i18n';
import type { AppConfig } from '@core/schemas';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';
import { ArmoryOverlay } from './core/ArmoryOverlay';
import { AugmentOverlay } from './core/AugmentOverlay';
import { ShopOverlay } from './core/ShopOverlay';
import { HotkeyReminderOverlay } from './tactical/HotkeyReminderOverlay';
import { StreakAlertOverlay } from './tactical/StreakAlertOverlay';
import type { HotkeyNotice } from './useOverlayState';

/**
 * Single full-screen click-through overlay canvas combining all non-interactive layers:
 * Shop, Augment, Armory, Streak Alert, and Hotkey Reminder.
 * Eliminates 5 separate OS BrowserWindows and keeps overlays blur-free.
 */
export function StaticOverlayCanvas({
  snapshot,
  config,
  style,
  notice,
  lang = 'vi',
}: {
  snapshot: LiveSnapshotPayload | null;
  config: AppConfig | null;
  style: OverlayStyle;
  notice: HotkeyNotice | null;
  lang?: Language;
}) {
  const features = config?.features;
  const phase = snapshot?.liveState?.phase ?? 'idle';

  const showHotkey = features?.hotkeyReminder ?? true;
  const showStreak = Boolean((features?.streakAlert ?? true) && snapshot?.strategy?.streak?.active);
  const showAugment = Boolean((features?.augmentSuggest ?? true) && phase === 'augment_pick');
  const showArmory = Boolean((features?.itemSelectSuggest ?? true) && phase === 'armory_pick');
  const showShop = Boolean((features?.shopSuggest ?? true) && phase === 'planning');

  return (
    <div className="fixed inset-0 w-screen h-screen pointer-events-none overflow-hidden bg-transparent">
      {showHotkey && (
        <div
          className="absolute pointer-events-none"
          style={{ left: '22%', top: '3%', width: '56%', height: '5%' }}
        >
          <HotkeyReminderOverlay config={config} notice={notice} style={style} lang={lang} />
        </div>
      )}

      {showStreak && (
        <div
          className="absolute pointer-events-none"
          style={{ left: '25%', top: '12%', width: '50%', height: '7%' }}
        >
          <StreakAlertOverlay snapshot={snapshot} style={style} lang={lang} />
        </div>
      )}

      {showAugment && (
        <div
          className="absolute pointer-events-none"
          style={{ left: '18%', top: '13%', width: '64%', height: '16%' }}
        >
          <AugmentOverlay snapshot={snapshot} style={style} lang={lang} />
        </div>
      )}

      {showArmory && (
        <div
          className="absolute pointer-events-none"
          style={{ left: '20%', top: '78%', width: '60%', height: '16%' }}
        >
          <ArmoryOverlay snapshot={snapshot} style={style} lang={lang} />
        </div>
      )}

      {showShop && (
        <div
          className="absolute pointer-events-none"
          style={{ left: '28.65%', top: '85.93%', width: '52%', height: '13.43%' }}
        >
          <ShopOverlay snapshot={snapshot} style={style} lang={lang} />
        </div>
      )}
    </div>
  );
}
