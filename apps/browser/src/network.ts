/**
 * BridgeClient: typed fetch wrapper over the GEN2 node HTTP bridge.
 *
 * Routes (see apps/node/src/bridge.ts):
 *   GET  /health        -> { ok: true }
 *   POST /api/publish   -> { cid, url, size }
 *   GET  /c/:cid        -> raw bytes (verified server-side)
 *   GET  /api/cids      -> { cids, size }
 *   POST /api/mirror    -> { cid, mirrored, size }
 */

export interface PublishResult {
  cid: string;
  url: string;
  size: number;
}

export interface CidsResult {
  cids: string[];
  size: number;
}

export interface FeedPost {
  cid: string;
  did: string;
  title?: string;
  tags?: string[];
  aiAssisted: boolean;
  createdAt: number;
  holders: number;
}

export interface FeedResult {
  posts: FeedPost[];
  profiles?: Record<string, { username: string; bio?: string }>;
  names: { name: string; did: string; cid: string; seq: number }[];
  peers: { address: string; source: string }[];
  contentCount: number;
  replicationFactor: number;
}

export interface SearchHit {
  cid: string;
  did: string;
  title?: string;
  tags?: string[];
  aiAssisted: boolean;
  score: number;
  holders: string[];
  name?: string;
}

export interface MirrorResult {
  cid: string;
  mirrored: boolean;
  size: number;
}

export class BridgeError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? `bridge error ${status}: ${code}`);
    this.name = 'BridgeError';
    this.status = status;
    this.code = code;
  }
}

export class BridgeClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  get base(): string {
    return this.baseUrl;
  }

  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async health(signal?: AbortSignal): Promise<{ ok: boolean; latencyMs: number }> {
    const started = performance.now();
    const res = await fetch(`${this.baseUrl}/health`, { signal });
    if (!res.ok) throw new BridgeError(res.status, 'unhealthy');
    const body = (await res.json()) as { ok?: boolean };
    return { ok: body.ok === true, latencyMs: Math.round(performance.now() - started) };
  }

  async publish(bytes: Uint8Array, signal?: AbortSignal): Promise<PublishResult> {
    const res = await fetch(`${this.baseUrl}/api/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      signal,
    });
    return this.readJson<PublishResult>(res, 201);
  }

  async fetchBytes(cid: string, signal?: AbortSignal): Promise<Uint8Array> {
    const res = await fetch(`${this.baseUrl}/c/${cid}`, { signal });
    if (!res.ok) {
      const code = await this.readErrorCode(res);
      throw new BridgeError(res.status, code);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  async listCids(signal?: AbortSignal): Promise<CidsResult> {
    const res = await fetch(`${this.baseUrl}/api/cids`, { signal });
    return this.readJson<CidsResult>(res, 200);
  }

  async mirror(origin: string, cid: string, signal?: AbortSignal): Promise<MirrorResult> {
    const res = await fetch(`${this.baseUrl}/api/mirror`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, cid }),
      signal,
    });
    return this.readJson<MirrorResult>(res, 201);
  }

  async feed(limit = 30): Promise<FeedResult> {
    const res = await fetch(`${this.baseUrl}/api/feed?limit=${limit}`);
    return this.readJson<FeedResult>(res, 200);
  }

  async search(query: string, limit = 30): Promise<{ query: string; results: SearchHit[] }> {
    const res = await fetch(
      `${this.baseUrl}/api/search?q=${encodeURIComponent(query)}&limit=${limit}`,
    );
    return this.readJson(res, 200);
  }

  async attestations(cid: string): Promise<{ cid: string; attestations: unknown[] }> {
    const res = await fetch(`${this.baseUrl}/api/attestations/${cid}`);
    return this.readJson(res, 200);
  }

  async replies(cid: string): Promise<{
    replies: { cid: string; did: string; createdAt: number; text: string | null }[];
  }> {
    const res = await fetch(`${this.baseUrl}/api/replies/${cid}`);
    if (!res.ok) throw new BridgeError(res.status, await this.readErrorCode(res));
    return (await res.json()) as never;
  }

  async postProfile(record: unknown): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    if (!res.ok) throw new BridgeError(res.status, await this.readErrorCode(res));
  }

  async postName(record: unknown): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/names`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    if (!res.ok) throw new BridgeError(res.status, await this.readErrorCode(res));
  }

  async postAttestation(record: unknown): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/attestations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    if (!res.ok) throw new BridgeError(res.status, await this.readErrorCode(res));
  }

  private async readJson<T>(res: Response, expected: number): Promise<T> {
    if (res.status !== expected) {
      throw new BridgeError(res.status, await this.readErrorCode(res));
    }
    return (await res.json()) as T;
  }

  private async readErrorCode(res: Response): Promise<string> {
    try {
      const body = (await res.json()) as { error?: unknown };
      return typeof body.error === 'string' ? body.error : `http_${res.status}`;
    } catch {
      return `http_${res.status}`;
    }
  }
}
