import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { DEFAULT_HOTKEYS } from '@core/schemas';
import type { HotkeyEntry, HotkeyId } from '@shared/ipc/contract';

export interface HotkeyRegistrar {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

const ALL_IDS: HotkeyId[] = ['main', 'panel', 'tray', 'chat', 'icons'];

export class GlobalHotkeyManager {
  private readonly filePath: string;
  private keys: Record<HotkeyId, string> = { ...DEFAULT_HOTKEYS };
  private callbacks = new Map<HotkeyId, () => void>();
  private registeredAccelerators = new Map<HotkeyId, string>();
  private suspended = false;

  constructor(
    userDataDir: string,
    private readonly registrar: HotkeyRegistrar = {
      register: () => true,
      unregister: () => undefined,
    },
  ) {
    this.filePath = join(userDataDir, 'hotkeys.json');
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<Record<HotkeyId, string>>;
      for (const id of ALL_IDS) {
        if (typeof raw[id] === 'string' && raw[id].trim()) {
          this.keys[id] = raw[id].trim();
        }
      }
    } catch {
      // ignore corrupt file
    }
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.keys, null, 2), 'utf8');
  }

  bind(id: HotkeyId, callback: () => void): boolean {
    this.callbacks.set(id, callback);
    return this.applyBinding(id);
  }

  private applyBinding(id: HotkeyId): boolean {
    const prev = this.registeredAccelerators.get(id);
    if (prev) {
      this.registrar.unregister(prev);
      this.registeredAccelerators.delete(id);
    }
    if (this.suspended) return false;
    const acc = this.keys[id];
    const cb = this.callbacks.get(id);
    if (!acc || !cb) return false;
    const ok = this.registrar.register(acc, cb);
    if (ok) this.registeredAccelerators.set(id, acc);
    return ok;
  }

  setHotkey(id: HotkeyId, accelerator: string): { ok: boolean; error?: string; list: HotkeyEntry[] } {
    const clean = accelerator.trim();
    if (!clean) return { ok: false, error: 'Phím tắt không được để trống', list: this.list() };
    const dup = ALL_IDS.find(
      (other) => other !== id && this.keys[other].toLowerCase() === clean.toLowerCase(),
    );
    if (dup) {
      return { ok: false, error: `Trùng phím tắt với '${dup}'`, list: this.list() };
    }
    this.keys[id] = clean;
    this.save();
    const ok = this.callbacks.has(id) ? this.applyBinding(id) : true;
    return { ok, ...(ok ? {} : { error: 'Không thể đăng ký phím tắt hệ thống' }), list: this.list() };
  }

  resetAll(): HotkeyEntry[] {
    this.keys = { ...DEFAULT_HOTKEYS };
    this.save();
    for (const id of ALL_IDS) {
      if (this.callbacks.has(id)) this.applyBinding(id);
    }
    return this.list();
  }

  suspend(): void {
    this.suspended = true;
    for (const acc of this.registeredAccelerators.values()) {
      this.registrar.unregister(acc);
    }
    this.registeredAccelerators.clear();
  }

  resume(): void {
    this.suspended = false;
    for (const id of ALL_IDS) {
      if (this.callbacks.has(id)) this.applyBinding(id);
    }
  }

  list(): HotkeyEntry[] {
    return ALL_IDS.map((id) => ({
      id,
      key: this.keys[id],
      defaultKey: DEFAULT_HOTKEYS[id],
      active: Boolean(this.keys[id]),
      registered: this.registeredAccelerators.has(id),
    }));
  }

  dispose(): void {
    this.suspend();
  }
}
