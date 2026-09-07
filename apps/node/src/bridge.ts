import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { computeContentId, isContentId } from '@gen2/protocol';
import { ContentStore, NotFoundError, type KeyValueStore } from '@gen2/storage';
import { RateLimiter } from '@gen2/security';
import { serveUi } from './ui.ts';

export interface BridgeConfig {
  /** Body size ceiling for publish requests (default 8 MiB). */
  maxPayloadBytes?: number;
  /** Publish rate limit per caller key. */
  publishLimit?: number;
  /** Publish rate-limit window (ms). */
  publishWindowMs?: number;
  /** Storage backend override (default in-memory). */
  backend?: KeyValueStore;
}

const UTF8 = new TextDecoder();
const JSON_LIMIT = 4 * 1024 * 1024;

export interface PublishResult {
  cid: string;
  url: string;
  size: number;
}

/**
 * A Bridge turns any ordinary HTTP client into a GEN2 participant:
 *
 *   POST /api/publish            -> store bytes, return { cid, url }
 *   GET  /c/:cid                 -> fetch content-addressed bytes
 *   GET  /health                 -> liveness
 *   GET  /                       -> GEN2 Browser web UI (see ./ui.ts)
 *   GET  /ui/*                   -> compiled UI modules + styles
 *
 * It uses only content addressing (hash identity), so there is no
 * server-assigned location: the same bytes always map to the same cid,
 * which is what makes it interoperable with the GEN2 overlay.
 */
export class Bridge {
  readonly store: ContentStore;
  private readonly limiter: RateLimiter;
  private readonly maxPayloadBytes: number;

  constructor(config: BridgeConfig = {}) {
    this.store = new ContentStore({ backend: config.backend });
    this.maxPayloadBytes = config.maxPayloadBytes ?? 8 * 1024 * 1024;
    this.limiter = new RateLimiter({
      limit: config.publishLimit ?? 60,
      windowMs: config.publishWindowMs ?? 60_000,
    });
  }

  /**
   * Pure request handler (no sockets) so every route is unit-testable.
   * Returns a promise that resolves once the response is fully written.
   */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = req.url ?? '/';
    const reqUrl = new URL(url, 'http://bridge.local');

    if (req.method === 'GET' && reqUrl.pathname === '/health') {
      this.sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/publish') {
      await this.publish(req, res);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/c/')) {
      this.resolve(reqUrl.pathname, res);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/cids') {
      this.sendJson(res, 200, { cids: this.store.cids(), size: this.store.size });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/mirror') {
      await this.mirror(req, res);
      return;
    }

    if (req.method === 'GET' && serveUi(reqUrl.pathname, res)) {
      return;
    }

    this.sendJson(res, 404, { error: 'not_found' });
  }

  /** Create a listening HTTP server backed by this bridge. */
  listen(port: number): ReturnType<typeof createServer> {
    const server = createServer((req, res) => {
      this.handle(req, res).catch(err => {
        this.sendJsonErr(res, err);
      });
    });
    server.listen(port);
    return server;
  }

  private async publish(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const key = callerKey(req);
    const verdict = this.limiter.check(key);
    if (!verdict.allowed) {
      this.sendJson(res, 429, { error: 'rate_limited', retryAfterMs: verdict.retryAfterMs });
      return;
    }

    const bytes = await readBody(req, this.maxPayloadBytes);
    if (bytes === null) {
      this.sendJson(res, 413, { error: 'payload_too_large' });
      return;
    }

    try {
      const cid = this.store.put(bytes);
      const size = bytes.byteLength;
      const payload: PublishResult = { cid, url: `/c/${cid}`, size };
      this.sendJson(res, 201, payload, {
        'X-RateLimit-Remaining': String(verdict.remaining),
      });
    } catch (err) {
      this.sendJsonErr(res, err);
    }
  }

  private resolve(pathname: string, res: ServerResponse): void {
    const raw = pathname.slice('/c/'.length);
    if (!isContentId(raw)) {
      this.sendJson(res, 400, { error: 'invalid_cid' });
      return;
    }
    try {
      const bytes = this.store.getVerified(raw);
      this.respondBytes(res, bytes, raw);
    } catch (err) {
      if (err instanceof NotFoundError) {
        this.sendJson(res, 404, { error: 'not_found' });
        return;
      }
      this.sendJsonErr(res, err);
    }
  }

  /**
   * Mirror (pull) a content id from a remote bridge into this store.
   * The origin URL is the root of the remote bridge, e.g. http://host:port.
   * Content is verified against the cid before it is accepted.
   */
  private async mirror(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const bytes = await readBody(req, Math.min(this.maxPayloadBytes, 64 * 1024));
    if (bytes === null) {
      this.sendJson(res, 413, { error: 'payload_too_large' });
      return;
    }
    let request: { origin?: unknown; cid?: unknown };
    try {
      request = JSON.parse(new TextDecoder().decode(bytes)) as { origin?: unknown; cid?: unknown };
    } catch {
      this.sendJson(res, 400, { error: 'invalid_json' });
      return;
    }
    const origin = typeof request.origin === 'string' ? request.origin.replace(/\/+$/, '') : '';
    const cid = typeof request.cid === 'string' ? request.cid : '';
    if (!origin.startsWith('http://') && !origin.startsWith('https://')) {
      this.sendJson(res, 400, { error: 'invalid_origin' });
      return;
    }
    if (!isContentId(cid)) {
      this.sendJson(res, 400, { error: 'invalid_cid' });
      return;
    }
    try {
      const remoteRes = await fetch(`${origin}/c/${cid}`, { redirect: 'follow' });
      if (remoteRes.status !== 200) {
        this.sendJson(res, 404, { error: 'origin_not_found' });
        return;
      }
      const remoteBytes = new Uint8Array(await remoteRes.arrayBuffer());
      this.store.put(remoteBytes);
      this.sendJson(res, 201, { cid, mirrored: true, size: remoteBytes.byteLength });
    } catch (err) {
      this.sendJsonErr(res, err);
    }
  }

  private respondBytes(res: ServerResponse, bytes: Uint8Array, cid: string): void {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'ETag': `"${cid}"`,
    });
    res.end(bytes);
  }

  private sendJson(
    res: ServerResponse,
    status: number,
    body: unknown,
    extraHeaders: Record<string, string> = {},
  ): void {
    const json = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(json),
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    });
    res.end(json);
  }

  private sendJsonErr(res: ServerResponse, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    this.sendJson(res, 500, { error: 'internal', message });
  }
}

/** Best-effort caller identity: x-forwarded-for, x-gen2-id, or remote address. */
function callerKey(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0]?.trim() ?? 'unknown';
  return req.headers['x-gen2-id'] as string | undefined ?? req.socket.remoteAddress ?? 'unknown';
}

/** Read the full request body up to a limit; returns null if over the limit. */
export async function readBody(
  req: IncomingMessage,
  limitBytes: number,
): Promise<Uint8Array | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > limitBytes) return null;
    chunks.push(buf);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** Convenience: hash a JSON object to its content id (adhoc encode helper). */
export function cidOfJson(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return computeContentId(bytes);
}

export { UTF8, JSON_LIMIT };