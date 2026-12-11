import { computeContentId, isContentId } from '@gen2/protocol';
import {
  parsePeerAddress,
  type PeerAddress,
} from '@gen2/discovery';

export interface PublishResult {
  cid: string;
  url: string;
  size: number;
}

export interface MirrorResult {
  cid: string;
  mirrored: boolean;
  size: number;
}

export interface CidsResult {
  cids: string[];
  size: number;
}

export interface KnownPeer {
  address: string;
  source: string;
  firstSeen: number;
  lastSeen: number;
  failures: number;
}

export interface PeersResult {
  self: string | null;
  peers: KnownPeer[];
}

export interface FindResult {
  cid: string;
  holders: string[];
}

const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * A client for talking to a remote GEN2 node over its HTTP bridge, given only
 * that node's address (manual peer addressing — SPEC.md L-13).
 *
 * All operations that move bytes verify them against the content id:
 *   - `push` republishes local bytes to the peer and cross-checks the cid the
 *     peer returns against the locally computed one;
 *   - `fetch` downloads bytes from the peer and re-hashes them against the cid
 *     before resolving the promise;
 *   - `mirror` asks the peer to pull a cid from another origin and only
 *     reports success after the peer has verified it.
 */
export class NodeClient {
  readonly address: PeerAddress;
  readonly timeoutMs: number;

  constructor(address: string | PeerAddress, timeoutMs: number = DEFAULT_TIMEOUT_MS) {
    this.address = parsePeerAddress(address as string);
    this.timeoutMs = timeoutMs;
  }

  /** Standardized origin used as the base for all requests. */
  get origin(): string {
    return this.address.replace(/\/+$/, '');
  }

  /** Push raw bytes to this peer. Verifies the peer's returned cid. */
  async push(bytes: Uint8Array): Promise<PublishResult> {
    const localCid = computeContentId(bytes);
    const res = await this.request('/api/publish', { method: 'POST', body: bytes });
    const body = (await this.json(res)) as PublishResult;
    if (body.cid !== localCid) {
      throw new Error(
        `peer returned cid ${body.cid} for bytes that hash to ${localCid}; content was not preserved`,
      );
    }
    return body;
  }

  /** Push a UTF-8 string to this peer. */
  async pushText(text: string): Promise<PublishResult> {
    return this.push(new TextEncoder().encode(text));
  }

  /** Fetch content by cid and verify its hash before resolving. */
  async fetch(cid: string): Promise<Uint8Array> {
    if (!isContentId(cid)) {
      throw new TypeError(`invalid content id: ${JSON.stringify(cid)}`);
    }
    const res = await this.request(`/c/${cid}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const actual = computeContentId(bytes);
    if (actual !== cid) {
      throw new Error(`content ${cid} verified as ${actual}; integrity check failed`);
    }
    return bytes;
  }

  /** Fetch content and decode it as UTF-8 text. */
  async fetchText(cid: string): Promise<string> {
    return new TextDecoder().decode(await this.fetch(cid));
  }

  /** Ask this peer to pull+verify a cid from another origin into its store. */
  async mirror(origin: string | PeerAddress, cid: string): Promise<MirrorResult> {
    if (!isContentId(cid)) {
      throw new TypeError(`invalid content id: ${JSON.stringify(cid)}`);
    }
    const from = parsePeerAddress(origin as string);
    const res = await this.request('/api/mirror', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: from, cid }),
    });
    return (await this.json(res)) as MirrorResult;
  }

  /** List content this peer currently holds. */
  async listCids(): Promise<CidsResult> {
    const res = await this.request('/api/cids');
    return (await this.json(res)) as CidsResult;
  }

  /** Peers this node knows about (gossip discovery, SPEC L-14). */
  async peers(): Promise<PeersResult> {
    const res = await this.request('/api/peers');
    return (await this.json(res)) as PeersResult;
  }

  /**
   * Announce ourselves + who we know to this peer; returns who it knows.
   * This is one gossip exchange — the caller merges the result.
   */
  async announce(self?: string, known: string[] = []): Promise<PeersResult & { learned: number }> {
    const res = await this.request('/api/peers/announce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: self, peers: known }),
    });
    return (await this.json(res)) as PeersResult & { learned: number };
  }

  /** Manually add a peer to this node (manual addressing, SPEC L-13). */
  async addPeer(address: string): Promise<PeersResult & { learned: boolean }> {
    const peer = parsePeerAddress(address);
    const res = await this.request('/api/peers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: peer }),
    });
    return (await this.json(res)) as PeersResult & { learned: boolean };
  }

  /** Ask this node which of its known peers hold a cid. */
  async find(cid: string): Promise<FindResult> {
    if (!isContentId(cid)) {
      throw new TypeError(`invalid content id: ${JSON.stringify(cid)}`);
    }
    const res = await this.request(`/api/find/${cid}`);
    return (await this.json(res)) as FindResult;
  }

  /** Simple liveness probe. */
  async health(): Promise<{ ok: boolean }> {
    const res = await this.request('/health');
    return (await this.json(res)) as { ok: boolean };
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.origin}${path}`, {
        ...init,
        signal: controller.signal,
      });
      return res;
    } catch (cause) {
      if (controller.signal.aborted) {
        throw new Error(`request to ${this.origin}${path} timed out after ${this.timeoutMs}ms`);
      }
      throw new Error(`request to ${this.origin}${path} failed: ${String(cause)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  private async json(res: Response): Promise<unknown> {
    const text = await res.text();
    if (!res.ok) {
      let detail = '';
      try {
        const parsed = JSON.parse(text) as { error?: string; message?: string };
        detail = parsed.error ?? parsed.message ?? '';
      } catch {
        detail = text.slice(0, 200);
      }
      throw new Error(`peer ${this.origin} responded ${res.status}: ${detail || res.statusText}`);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error(`peer ${this.origin} returned invalid JSON for ${res.url}`);
    }
  }
}