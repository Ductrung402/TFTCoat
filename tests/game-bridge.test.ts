import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppConfigSchema, SAMPLE_MATCH_TIMELINE_FRAMES } from '@core/index';
import {
  checkVcRedistX64,
  GameBridgeAggregator,
  GamePhaseMachine,
  parseStagePair,
  ReplaySimulatorProvider,
  setGameBorderless,
  SidecarWsClient,
  StageMemory,
} from '@bridge/index';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tftcoat-m3-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Module M3 game-bridge', () => {
  it('infers StageMemory floor from level and enforces GamePhaseMachine timeouts', () => {
    const sm = new StageMemory();
    expect(parseStagePair('2-6')).toEqual([2, 6]);
    expect(sm.feed({ type: 'round', level: 6 })).toEqual([3, 1]);
    expect(sm.getStageString()).toBe('3-1');

    const gpm = new GamePhaseMachine();
    gpm.feed({ type: 'round', now: 1000 });
    gpm.triggerAugmentDetected(1000);
    expect(gpm.shouldHideOverlays(2000)).toBe(true);
    expect(gpm.shouldHideOverlays(62_000)).toBe(false);
    gpm.tickTimeouts(62_000);
    expect(gpm.getPhase()).toBe('planning');
    gpm.dispose();
  });

  it('switches game.cfg and GameUserSettings.ini to Borderless with .bak backup and blocks while running', async () => {
    const dir = makeTempDir();
    const iniPath = join(dir, 'GameUserSettings.ini');
    writeFileSync(iniPath, 'FullscreenMode=0\nLastConfirmedFullscreenMode=0\n', 'utf8');

    const blocked = await setGameBorderless(
      { file: iniPath, kind: 'tft' },
      { running: true, processName: 'TFTClient-Win64-Shipping.exe' },
    );
    expect(blocked.ok).toBe(false);

    const switched = await setGameBorderless(
      { file: iniPath, kind: 'tft' },
      { running: false, processName: '' },
    );
    expect(switched.ok).toBe(true);
    expect(switched.gameConfig.mode).toBe(2);
    expect(existsSync(`${iniPath}.bak`)).toBe(true);
    expect(readFileSync(iniPath, 'utf8')).toContain('FullscreenMode=1');

    const cfgPath = join(dir, 'game.cfg');
    writeFileSync(cfgPath, '[General]\nWindowMode=0\n', 'utf8');
    const cfgSwitched = await setGameBorderless(
      { file: cfgPath, kind: 'league' },
      { running: false, processName: '' },
    );
    expect(cfgSwitched.ok).toBe(true);
    expect(cfgSwitched.gameConfig.mode).toBe(2);
    expect(checkVcRedistX64('linux').ok).toBe(true);
  });

  it('validates SidecarWsClient incoming messages and runs ReplaySimulatorProvider through all phases', () => {
    const helloPatches: unknown[] = [];
    const states: string[] = [];
    const prepEvents: string[] = [];
    const client = new SidecarWsClient({
      onHello: (p) => helloPatches.push(p),
      onState: (s) => states.push(`${s.stage}:${s.phase}`),
      onCapturePrepare: (z) => prepEvents.push(z),
    });

    client.handleRawMessage(
      JSON.stringify({
        type: 'hello',
        ts: 1000,
        payload: {
          version: '2.0.0',
          pid: 99,
          priorityClass: 'BELOW_NORMAL_PRIORITY_CLASS',
          captureBackend: 'dxcam',
          onnxAugmentReady: false,
          onnxShopReady: false,
          ocrLanguages: ['vi'],
        },
      }),
    );
    expect(helloPatches.length).toBe(1);

    client.handleRawMessage(
      JSON.stringify({
        type: 'capture_prepare',
        ts: 1001,
        payload: { zone: 'augment_cards', requestId: 'r1' },
      }),
    );
    expect(prepEvents).toEqual(['augment_cards']);

    client.handleRawMessage(
      JSON.stringify({
        type: 'state_full',
        ts: 1002,
        payload: { state: SAMPLE_MATCH_TIMELINE_FRAMES[1].state },
      }),
    );
    expect(states[0]).toBe('2-1:augment_pick');

    const sim = new ReplaySimulatorProvider();
    sim.start();
    sim.pause();
    expect(sim.seekToPhase('augment_pick')).toBe(true);
    expect(sim.seekToPhase('carousel')).toBe(true);
    expect(sim.seekToPhase('armory_pick')).toBe(true);
    expect(sim.seekToPhase('ended')).toBe(true);
    sim.stop();

    const agg = new GameBridgeAggregator({
      userDataDir: makeTempDir(),
      config: AppConfigSchema.parse({}),
      spawnSidecar: false,
    });
    agg.simulator.start();
    agg.simulator.pause();
    expect(agg.getStatus().activeSource).toBe('simulator');
    agg.stop();
  });
});
