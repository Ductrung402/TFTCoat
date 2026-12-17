import { createReadStream, existsSync, statSync } from 'fs';
import { Readable } from 'stream';

export interface ReplayResponseSpec {
  status: number;
  headers: Record<string, string>;
  body: ReadableStream<Uint8Array> | string;
}

export function serveVideoRangeRequest(
  filePath: string | null,
  rangeHeader: string | null,
): ReplayResponseSpec {
  if (!filePath || !existsSync(filePath)) {
    return { status: 404, headers: { 'Content-Type': 'text/plain' }, body: 'Recording not found' };
  }

  const stat = statSync(filePath);
  const total = stat.size;

  if (rangeHeader) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!m) {
      return {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
        body: 'Invalid Range',
      };
    }
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
    if (start >= total || end < start || !Number.isFinite(start) || !Number.isFinite(end)) {
      return {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
        body: 'Range Not Satisfiable',
      };
    }
    const chunkSize = end - start + 1;
    const nodeStream = createReadStream(filePath, { start, end });
    return {
      status: 206,
      headers: {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Content-Range': `bytes ${start}-${end}/${total}`,
      },
      body: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>,
    };
  }

  const nodeStream = createReadStream(filePath);
  return {
    status: 200,
    headers: {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(total),
    },
    body: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>,
  };
}

export function registerReplayScheme(): void {
  if (!process.versions.electron) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { protocol } = require('electron') as typeof import('electron');
    protocol.registerSchemesAsPrivileged([
      {
        scheme: 'tft-rec',
        privileges: {
          standard: true,
          secure: true,
          supportFetchAPI: true,
          stream: true,
        },
      },
    ]);
  } catch {
    // ignore outside main process
  }
}

export function installReplayProtocol(resolvePathByMatchId: (matchId: string) => string | null): void {
  if (!process.versions.electron) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { protocol } = require('electron') as typeof import('electron');
    protocol.handle('tft-rec', (request) => {
      const url = new URL(request.url);
      const matchId = url.pathname.replace(/^\/+/, '') || url.hostname;
      const filePath = resolvePathByMatchId(matchId);
      const spec = serveVideoRangeRequest(filePath, request.headers.get('range'));
      return new Response(spec.body as BodyInit, {
        status: spec.status,
        headers: spec.headers,
      });
    });
  } catch {
    // ignore outside Electron
  }
}
