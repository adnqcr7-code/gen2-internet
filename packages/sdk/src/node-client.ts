import {
  buildSiteManifest,
  computeContentId,
  encodeSiteManifest,
  isContentId,
  VIDEO_CHUNK_BYTES,
  buildVideoManifest,
  encodeVideoManifest,
  siteFileType,
  type SiteFile,
} from '@gen2/protocol';
import {
  parsePeerAddress,
  type PeerAddress,
} from '@gen2/discovery';
import {
  createNameRecord,
  createProfileRecord,
  type NameRecord,
  type SecretKeyBytes,
} from '@gen2/identity';
import {
  createAttestation,
  type Attestation,
} from '@gen2/provenance';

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

export interface ReplicationResult {
  factor: number;
  self: string | null;
  content: { cid: string; holders: string[]; desired: string[] }[];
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

  /** Replication status: holders vs desired holders per cid (L-15). */
  async replication(): Promise<ReplicationResult> {
    const res = await this.request('/api/replication');
    return (await this.json(res)) as ReplicationResult;
  }

  /** Publish a signed name record to this node (L-16). */
  async publishName(record: NameRecord): Promise<{ ok: boolean; updated: boolean; record: NameRecord }> {
    const res = await this.request('/api/names', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    return (await this.json(res)) as { ok: boolean; updated: boolean; record: NameRecord };
  }

  /** Sign a name -> cid pointer with your key and publish it. */
  async signAndPublishName(
    input: { name: string; did: string; cid: string; seq: number },
    secretKey: SecretKeyBytes,
  ): Promise<NameRecord> {
    const record = createNameRecord(input, secretKey);
    await this.publishName(record);
    return record;
  }

  /** Resolve a signed name to its current record (cid + seq). */
  async resolveName(did: string, name: string): Promise<NameRecord> {
    const res = await this.request(
      `/api/names/${encodeURIComponent(did)}/${encodeURIComponent(name)}`,
    );
    return (await this.json(res)) as NameRecord;
  }

  /** All signed name records this node knows. */
  async names(): Promise<{ names: NameRecord[] }> {
    const res = await this.request('/api/names');
    return (await this.json(res)) as { names: NameRecord[] };
  }

  /** Publish a signed author attestation for a cid (L-17). */
  async publishAttestation(
    attestation: Attestation,
  ): Promise<{ ok: boolean; updated: boolean; attestation: Attestation }> {
    const res = await this.request('/api/attestations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attestation),
    });
    return (await this.json(res)) as {
      ok: boolean;
      updated: boolean;
      attestation: Attestation;
    };
  }

  /**
   * Signed publishing: push bytes, then sign + publish an author
   * attestation for the resulting cid (with optional AI disclosure).
   */
  async publishSigned(
    bytes: Uint8Array,
    input: {
      did: string;
      aiAssisted?: boolean;
      derivedFrom?: string;
      title?: string;
      tags?: string[];
      note?: string;
    },
    secretKey: SecretKeyBytes,
  ): Promise<{ cid: string; attestation: Attestation }> {
    const { cid } = await this.push(bytes);
    const attestation = createAttestation({ cid, ...input }, secretKey);
    await this.publishAttestation(attestation);
    return { cid, attestation };
  }

  /** Verified author claims for a cid known to this node. */
  async attestations(
    cid: string,
  ): Promise<{ cid: string; attestations: Attestation[] }> {
    if (!isContentId(cid)) {
      throw new TypeError(`invalid content id: ${JSON.stringify(cid)}`);
    }
    const res = await this.request(`/api/attestations/${cid}`);
    return (await this.json(res)) as {
      cid: string;
      attestations: Attestation[];
    };
  }

  /**
   * Publish a whole website (L-22): upload every file, publish the
   * manifest, and point the signed name at it. Update = call again
   * with seq + 1. Returns the site URL on this node.
   */
  async publishSite(
    files: Record<string, Uint8Array>,
    input: { name: string; did: string; seq: number },
    secretKey: SecretKeyBytes,
  ): Promise<{ manifestCid: string; url: string }> {
    const entries: Record<string, SiteFile> = {};
    for (const [path, bytes] of Object.entries(files)) {
      const { cid } = await this.push(bytes);
      entries[path] = { cid, type: siteFileType(path), size: bytes.byteLength };
    }
    const manifest = buildSiteManifest(entries);
    const { cid: manifestCid } = await this.push(
      encodeSiteManifest(manifest),
    );
    await this.signAndPublishName(
      { name: input.name, did: input.did, cid: manifestCid, seq: input.seq },
      secretKey,
    );
    return {
      manifestCid,
      url: `${this.address}/s/${encodeURIComponent(input.did)}/${input.name}/`,
    };
  }

  /**
   * Publish a video (L-28): chunk it, upload chunks, publish the
   * manifest, sign it with title/tags so it shows in feed/search.
   * Channel = the author's person page / signed name.
   */
  async publishVideo(
    bytes: Uint8Array,
    input: { did: string; title: string; tags?: string[]; type?: string },
    secretKey: SecretKeyBytes,
  ): Promise<{ manifestCid: string; streamUrl: string; chunks: number }> {
    const chunks: string[] = [];
    for (let offset = 0; offset < bytes.byteLength; offset += VIDEO_CHUNK_BYTES) {
      const { cid } = await this.push(
        bytes.subarray(offset, offset + VIDEO_CHUNK_BYTES),
      );
      chunks.push(cid);
    }
    const manifest = buildVideoManifest({
      type: input.type ?? 'video/mp4',
      size: bytes.byteLength,
      chunks,
    });
    const { cid: manifestCid } = await this.push(encodeVideoManifest(manifest));
    const attestation = createAttestation(
      {
        cid: manifestCid,
        did: input.did,
        title: input.title,
        tags: [...new Set(['video', ...(input.tags ?? [])])],
      },
      secretKey,
    );
    await this.publishAttestation(attestation);
    return {
      manifestCid,
      streamUrl: `${this.address}/stream/${manifestCid}`,
      chunks: chunks.length,
    };
  }

  /** Reply to a post/video (L-29): signed, threaded by derivedFrom. */
  async reply(
    parentCid: string,
    text: string,
    input: { did: string },
    secretKey: SecretKeyBytes,
  ): Promise<{ cid: string }> {
    const { cid } = await this.push(new TextEncoder().encode(text));
    const attestation = createAttestation(
      { cid, did: input.did, derivedFrom: parentCid },
      secretKey,
    );
    await this.publishAttestation(attestation);
    return { cid };
  }

  async replies(
    parentCid: string,
  ): Promise<{ parent: string; replies: { cid: string; did: string; createdAt: number; text: string | null }[] }> {
    if (!isContentId(parentCid)) throw new TypeError('invalid cid');
    const res = await this.request(`/api/replies/${parentCid}`);
    return (await this.json(res)) as never;
  }

  /** Publish your signed profile / username (L-31). */
  async publishProfile(
    input: { did: string; username: string; bio?: string },
    secretKey: SecretKeyBytes,
  ): Promise<void> {
    const record = createProfileRecord(input, secretKey);
    const res = await this.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    await this.json(res);
  }

  /** Search signed titles/tags across this node and its peers (L-19). */
  async search(
    query: string,
    limit = 20,
  ): Promise<{
    query: string;
    results: {
      cid: string;
      did: string;
      title?: string;
      tags?: string[];
      aiAssisted: boolean;
      score: number;
      holders: string[];
      name?: string;
    }[];
  }> {
    const res = await this.request(
      `/api/search?q=${encodeURIComponent(query)}&limit=${limit}`,
    );
    return (await this.json(res)) as Awaited<ReturnType<NodeClient['search']>>;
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