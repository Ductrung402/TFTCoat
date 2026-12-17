import { useEffect, useState } from 'react';
import type { AppConfig } from '@core/schemas';
import type { OverlayStyle } from '@shared/ipc/contract';
import type { LiveSnapshotPayload } from '@shared/ipc/window-api';

export interface HotkeyNotice {
  text: string;
  kind: string;
}

export interface OverlayHookState {
  snapshot: LiveSnapshotPayload | null;
  config: AppConfig | null;
  style: OverlayStyle;
  notice: HotkeyNotice | null;
}

export function useOverlayState(): OverlayHookState {
  const [snapshot, setSnapshot] = useState<LiveSnapshotPayload | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [style, setStyle] = useState<OverlayStyle>({ bgAlpha: 0.7, opacity: 1.0, size: 1.0 });
  const [notice, setNotice] = useState<HotkeyNotice | null>(null);

  useEffect(() => {
    const api = window.tftcoatApi;
    if (!api) return;

    void api.getConfig().then((cfg) => {
      setConfig(cfg);
      setStyle(cfg.overlayStyle);
    });
    void api.getLiveSnapshot().then((snap) => setSnapshot(snap));

    const offSnap = api.onLiveSnapshot((s) => setSnapshot(s));
    const offCfg = api.onConfigChanged((cfg) => {
      setConfig(cfg);
      setStyle(cfg.overlayStyle);
    });
    const offStyle = api.onOverlayStyle((st) => setStyle(st));
    const offNotice = api.onHotkeyNotice((n) => setNotice(n));

    return () => {
      offSnap();
      offCfg();
      offStyle();
      offNotice();
    };
  }, []);

  return { snapshot, config, style, notice };
}
