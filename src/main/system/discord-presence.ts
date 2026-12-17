import { connect, type Socket } from 'net';

export class DiscordPresenceManager {
  private enabled = true;
  private socket: Socket | null = null;
  private lastDetails = '';

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.disconnect();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  updateActivity(opts: { inMatch: boolean; stage?: string; compName?: string }): void {
    if (!this.enabled) return;
    const details = opts.inMatch
      ? `Trong trận TFT · Stage ${opts.stage ?? '1-1'}`
      : 'Đang chuẩn bị tại sảnh TFTCoat';
    if (details === this.lastDetails) return;
    this.lastDetails = details;
    this.trySendDiscordIpc(details, opts.compName ?? 'TFTCoat Assistant');
  }

  private trySendDiscordIpc(details: string, state: string): void {
    if (process.platform !== 'win32') return;
    try {
      if (!this.socket || this.socket.destroyed) {
        const pipe = '\\\\?\\pipe\\discord-ipc-0';
        const sock = connect(pipe);
        sock.on('error', () => {
          this.socket = null;
        });
        this.socket = sock;
      }
      if (!this.socket.writable) return;
      const body = JSON.stringify({
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: { details, state } },
        nonce: String(Date.now()),
      });
      const buf = Buffer.from(body, 'utf8');
      const header = Buffer.alloc(8);
      header.writeInt32LE(1, 0);
      header.writeInt32LE(buf.length, 4);
      this.socket.write(Buffer.concat([header, buf]));
    } catch {
      this.socket = null;
    }
  }

  disconnect(): void {
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {
        // ignore
      }
      this.socket = null;
    }
  }
}
