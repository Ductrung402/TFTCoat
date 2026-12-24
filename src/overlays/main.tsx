import React from 'react';
import { createRoot } from 'react-dom/client';
import type { OverlayWindowId } from '@shared/ipc/contract';
import { useOverlayState } from './useOverlayState';
import { PinnedPanelOverlay } from './core/PinnedPanelOverlay';
import { ShopOverlay } from './core/ShopOverlay';
import { AugmentOverlay } from './core/AugmentOverlay';
import { ItemTrayOverlay } from './core/ItemTrayOverlay';
import { CarouselOverlay } from './core/CarouselOverlay';
import { ArmoryOverlay } from './core/ArmoryOverlay';
import { BalanceOverlay } from './tactical/BalanceOverlay';
import { StreakAlertOverlay } from './tactical/StreakAlertOverlay';
import { SetMechanicsOverlay } from './tactical/SetMechanicsOverlay';
import { SmeechFlexPanelOverlay } from './tactical/SmeechFlexPanelOverlay';
import { AiChatOverlay } from './tactical/AiChatOverlay';
import { HotkeyReminderOverlay } from './tactical/HotkeyReminderOverlay';
import { FlexBannerOverlay } from './tactical/FlexBannerOverlay';
import { StaticOverlayCanvas } from './StaticOverlayCanvas';
import '@overlays/index.css';

function OverlayApp() {
  const { snapshot, config, style, notice } = useOverlayState();
  const lang = config?.language ?? 'vi';
  const params = new URLSearchParams(window.location.search);
  const id = (params.get('overlay') ?? 'pinned-panel') as OverlayWindowId;

  switch (id) {
    case 'static-overlay':
      return <StaticOverlayCanvas snapshot={snapshot} config={config} style={style} notice={notice} lang={lang} />;
    case 'pinned-panel':
      return <PinnedPanelOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'shop':
      return <ShopOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'augment':
      return <AugmentOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'item-tray':
      return <ItemTrayOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'carousel':
      return <CarouselOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'armory':
      return <ArmoryOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'balance':
      return <BalanceOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'streak-alert':
      return <StreakAlertOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'set-mechanics':
      return <SetMechanicsOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'smeech-flex-panel':
      return <SmeechFlexPanelOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'ai-chat':
      return <AiChatOverlay snapshot={snapshot} style={style} lang={lang} />;
    case 'hotkey-reminder':
      return <HotkeyReminderOverlay config={config} notice={notice} style={style} lang={lang} />;
    case 'flex-banner':
      return <FlexBannerOverlay snapshot={snapshot} style={style} lang={lang} />;
    default:
      return null;
  }
}

createRoot(document.getElementById('overlay-root')!).render(
  <React.StrictMode>
    <OverlayApp />
  </React.StrictMode>,
);
