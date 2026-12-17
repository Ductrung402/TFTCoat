import { describe, expect, it } from 'vitest';
import {
  SidecarCapturePreparePayloadSchema,
  SidecarHelloPayloadSchema,
  SidecarStateFullPayloadSchema,
  SidecarTriggerScanPayloadSchema,
  SidecarWsMessageSchema,
} from '@shared/ws/sidecar-protocol';
import { IPC_CHANNELS, IpcSchemas } from '@shared/ipc/contract';
import { SAMPLE_MATCH_TIMELINE_FRAMES } from '@core/index';

describe('Phase 0 WS Protocol & IPC Contract', () => {
  it('validates all Sidecar WebSocket message envelopes and payloads', () => {
    const helloMsg = SidecarWsMessageSchema.parse({
      type: 'hello',
      ts: Date.now(),
      payload: {
        version: '2.0.0',
        pid: 12345,
        priorityClass: 'BELOW_NORMAL_PRIORITY_CLASS',
        captureBackend: 'dxcam',
        onnxAugmentReady: false,
        onnxShopReady: false,
        ocrLanguages: ['vi', 'en-US'],
      },
    });
    expect(SidecarHelloPayloadSchema.parse(helloMsg.payload).priorityClass).toBe('BELOW_NORMAL_PRIORITY_CLASS');

    const prepMsg = SidecarWsMessageSchema.parse({
      type: 'capture_prepare',
      ts: Date.now(),
      payload: { zone: 'augment_cards', requestId: 'req-1' },
    });
    expect(SidecarCapturePreparePayloadSchema.parse(prepMsg.payload).zone).toBe('augment_cards');

    const fullStateMsg = SidecarWsMessageSchema.parse({
      type: 'state_full',
      ts: Date.now(),
      payload: { state: SAMPLE_MATCH_TIMELINE_FRAMES[0].state },
    });
    expect(SidecarStateFullPayloadSchema.parse(fullStateMsg.payload).state.stage).toBe('2-1');

    expect(SidecarTriggerScanPayloadSchema.parse({ target: 'shop' }).target).toBe('shop');
  });

  it('validates Typed IPC Contract requests cleanly', () => {
    expect(IPC_CHANNELS.BRIDGE_STATUS).toBe('tftcoat:bridge:status');
    expect(IpcSchemas.TriggerScanReq.parse({ target: 'augment_cards' }).target).toBe('augment_cards');
    expect(IpcSchemas.OwnedOverrideReq.parse({ championId: 'TFT_Unit_Ahri', delta: 1 }).delta).toBe(1);
    expect(IpcSchemas.RoiCalibrateReq.parse({ action: 'reset' }).action).toBe('reset');
  });
});
