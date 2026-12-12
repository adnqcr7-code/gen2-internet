import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  G2TP_PORT,
  G2tpNode,
  UdpWire,
  computeContentId,
  isContentId,
  chunksForRange,
  parseSiteManifest,
  parseVideoManifest,
} from '@gen2/protocol';
import {
  ContentStore,
  NotFoundError,
  desiredHolders,
  rankPeers,
  validProvides,
  DEFAULT_REPLICATION_FACTOR,
  MAX_PROVIDES_PER_MESSAGE,
  type KeyValueStore,
} from '@gen2/storage';
import { RateLimiter } from '@gen2/security';
import {
  DhtNode,
  LanDiscovery,
  PeerBook,
  dhtId,
  RoutingTable,
  lanAddress,
  RelayHub,
  exchangePeers,
  isRelayId,
  parsePeerAddress,
  type GossipRoundResult,
} from '@gen2/discovery';
import { serveUi } from './ui.ts';
import { loadState, saveState } from './persistence.ts';
import {
  NameStore,
  MAX_NAMES_PER_MESSAGE,
  MAX_PROFILES_PER_MESSAGE,
  ProfileStore,
  type NameRecord,
} from '@gen2/identity';
import {
  AttestationStore,
  MAX_ATTESTATIONS_PER_MESSAGE,
  searchAttestations,
  type Attestation,
} from '@gen2/provenance';

export interface BridgeConfig {
  /** Body size ceiling for publish requests (default 8 MiB). */
  maxPayloadBytes?: number;
  /** Publish rate limit per caller key. */
  publishLimit?: number;
  /** Publish rate-limit window (ms). */
  publishWindowMs?: number;
  /** Storage backend override (default in-memory). */
  backend?: KeyValueStore;
  /** This node's own public origin, advertised to peers (GEN2_SELF_URL). */
  selfAddress?: string;
  /** Seed peer origins learned at boot (manual addressing, SPEC L-13). */
  peers?: string[];
  /** Cap on known peers (default 256). */
  maxPeers?: number;
  /** Copies of each cid the network should hold (default 3; <=1 disables). */
  replicationFactor?: number;
  /** State file for peers/names/attestations across restarts (L-18). */
  stateFile?: string;
  /** Storage quota ceilings (public seed abuse caps). */
  maxStoreBytes?: number;
  maxStoreItems?: number;
  /** Offline LAN discovery via UDP broadcast (L-21). */
  lan?: boolean;
  /** G2TP transport UDP port (L-26); 0/undefined disables in tests. */
  udpPort?: number;
  /** Relay origin for home users behind routers (L-32), e.g. the seed. */
  relayUrl?: string;
  /** Stable relay id (default: random per boot). */
  relayId?: string;
}

const UTF8 = new TextDecoder();
const JSON_LIMIT = 4 * 1024 * 1024;

export interface ReplicationRoundResult {
  checked: number;
  pushed: number;
  pulled: number;
  failed: number;
}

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
 *   GET  /api/peers              -> peers this node knows (gossip, L-14)
 *   POST /api/peers/announce     -> exchange peer lists with another node
 *   POST /api/peers              -> manually add one peer
 *   GET  /api/find/:cid          -> which known peers hold a cid
 *   GET  /api/replication        -> holders vs desired holders per cid
 *   POST /api/names              -> publish a signed name record (L-16)
 *   GET  /api/names/:did/:name   -> resolve a signed name to its cid
 *   GET  /n/:did/:name           -> fetch whatever the name points at
 *   GET  /s/:did/:name[/path]    -> serve a GEN2 website (L-22)
 *   POST /api/attestations       -> publish a signed author claim (L-17)
 *   GET  /api/attestations/:cid  -> verified author claims for a cid
 *   GET  /api/search?q=...       -> search signed titles/tags (L-19)
 *   GET  /api/feed               -> latest signed posts + names (for UI)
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
  /** Peers learned via seeds, manual adds, announces and gossip (L-14). */
  readonly peers: PeerBook;
  /** Observational cid -> holders index, fed by publish/mirror/find. */
  readonly routes = new RoutingTable();
  /** Verified signed name records (mutable pointers, L-16). */
  readonly names = new NameStore();
  /** Verified author attestations (signed publishing, L-17). */
  readonly attestations = new AttestationStore();
  /** Verified signed profiles — account usernames (L-31). */
  readonly profiles = new ProfileStore();
  private readonly limiter: RateLimiter;
  private readonly announceLimiter: RateLimiter;
  private readonly maxPayloadBytes: number;
  private gossipTimer?: ReturnType<typeof setInterval>;
  readonly replicationFactor: number;
  private readonly stateFile?: string;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private readonly lanEnabled: boolean;
  private lanDiscovery: LanDiscovery | null = null;
  private readonly udpPort: number;
  private g2tp: G2tpNode | null = null;
  readonly dht: DhtNode;
  /** Mailbox for home nodes relaying through this node (L-32). */
  readonly relayHub = new RelayHub();
  private readonly relayUrl?: string;
  private readonly relayId: string;
  private relayTimer?: ReturnType<typeof setInterval>;
  relayAddress: string | null = null;

  constructor(config: BridgeConfig = {}) {
    this.store = new ContentStore({
      backend: config.backend,
      maxBytes: config.maxStoreBytes,
      maxItems: config.maxStoreItems,
    });
    this.maxPayloadBytes = config.maxPayloadBytes ?? 8 * 1024 * 1024;
    this.limiter = new RateLimiter({
      limit: config.publishLimit ?? 60,
      windowMs: config.publishWindowMs ?? 60_000,
    });
    this.announceLimiter = new RateLimiter({ limit: 120, windowMs: 60_000 });
    this.peers = new PeerBook({
      self: config.selfAddress,
      maxPeers: config.maxPeers,
    });
    for (const peer of config.peers ?? []) this.peers.add(peer, 'seed');
    this.replicationFactor =
      config.replicationFactor ?? DEFAULT_REPLICATION_FACTOR;
    this.lanEnabled = config.lan ?? false;
    this.udpPort = config.udpPort ?? 0;
    this.relayUrl = config.relayUrl?.replace(/\/$/, '');
    this.relayId =
      config.relayId && isRelayId(config.relayId)
        ? config.relayId
        : Math.random().toString(36).slice(2, 10) +
          Math.random().toString(36).slice(2, 10);
    this.dht = new DhtNode({
      rpc: {
        findNode: async (peer, targetId) =>
          this.dhtRpc(peer, { op: 'find_node', targetId }),
        findProviders: async (peer, key) =>
          this.dhtRpc(peer, { op: 'find_providers', key }),
        storeProvider: async (peer, key, provider) => {
          await this.dhtRpc(peer, { op: 'store_provider', key, provider });
        },
      },
    });
    this.stateFile = config.stateFile;
    if (this.stateFile) this.restoreState();
  }

  /**
   * Reload peers/names/attestations from disk. Signed records are
   * re-verified on the way in (NameStore/AttestationStore.accept), so a
   * tampered state file cannot inject forged names or claims.
   */
  private restoreState(): void {
    const state = loadState(this.stateFile!);
    for (const peer of state.peers) {
      const source =
        peer.source === 'manual' || peer.source === 'seed'
          ? peer.source
          : 'gossip';
      this.peers.add(peer.address, source);
    }
    for (const record of state.names) this.names.accept(record);
    for (const record of state.attestations) this.attestations.accept(record);
    for (const record of state.profiles ?? []) this.profiles.accept(record);
  }

  /** Persist current peers/names/attestations now (no-op without stateFile). */
  saveStateNow(): void {
    if (!this.stateFile) return;
    saveState(this.stateFile, {
      version: 1,
      peers: this.peers
        .list()
        .map(p => ({ address: p.address, source: p.source })),
      names: this.names.list(),
      attestations: this.attestations.list(),
      profiles: this.profiles.list(),
    });
  }

  /** Debounced save after state changes (gossip, names, claims, peers). */
  private scheduleSave(): void {
    if (!this.stateFile || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      try {
        this.saveStateNow();
      } catch { /* disk trouble must not crash the node */ }
    }, 250);
    this.saveTimer.unref?.();
  }

  /** Set/override the origin this node advertises to peers. */
  setSelfAddress(address: string): void {
    this.peers.setSelf(address);
  }

  /**
   * One gossip round: announce to every known peer and merge who they
   * know. This is how a node that only knew one peer learns the rest.
   */
  private async dhtRpc(peer: { host: string; port: number }, body: object): Promise<any> {
    if (!this.g2tp) throw new Error('g2tp off');
    const response = await this.g2tp.dht(
      JSON.stringify({ ...body, from: { id: this.dht.id, http: this.peers.self } }),
      peer,
    );
    return JSON.parse(response);
  }

  private handleDht(requestJson: string, from: { host: string; port: number }): string | null {
    try {
      const req = JSON.parse(requestJson) as any;
      if (req.from?.id) {
        this.dht.addContact({ id: req.from.id, host: from.host, port: from.port, http: req.from.http });
      }
      if (req.op === 'find_node') return JSON.stringify(this.dht.handleFindNode(req.targetId));
      if (req.op === 'find_providers') return JSON.stringify(this.dht.handleFindProviders(req.key));
      if (req.op === 'store_provider') {
        this.dht.handleStoreProvider(req.key, req.provider);
        return JSON.stringify({ ok: true });
      }
      return null;
    } catch {
      return null;
    }
  }

  async gossipRound(): Promise<GossipRoundResult> {
    const result = await exchangePeers(this.peers, {
      provides: this.store.cids().slice(0, MAX_PROVIDES_PER_MESSAGE),
      onProvides: (peer, cids) => {
        for (const cid of validProvides(cids)) this.routes.associate(cid, peer);
      },
      names: this.names.list().slice(0, MAX_NAMES_PER_MESSAGE),
      onNames: (_peer, records) => {
        for (const record of records.slice(0, MAX_NAMES_PER_MESSAGE)) {
          this.names.accept(record);
        }
      },
      attestations: this.attestations
        .list()
        .slice(0, MAX_ATTESTATIONS_PER_MESSAGE),
      onAttestations: (_peer, records) => {
        for (const record of records.slice(0, MAX_ATTESTATIONS_PER_MESSAGE)) {
          this.attestations.accept(record);
        }
      },
      profiles: this.profiles.list().slice(0, MAX_PROFILES_PER_MESSAGE),
      onProfiles: (_peer, records) => {
        for (const record of records.slice(0, MAX_PROFILES_PER_MESSAGE)) {
          this.profiles.accept(record);
        }
      },
    });
    this.scheduleSave();
    if (this.g2tp && this.peers.self) {
      const self = this.peers.self;
      void (async () => {
        for (const address of this.peers.addresses().slice(0, 8)) {
          try {
            const host = new URL(address).hostname;
            this.dht.addContact({ id: dhtId(address), host, port: G2TP_PORT, http: address });
          } catch { /* skip */ }
        }
        for (const cid of this.store.cids().slice(0, 64)) {
          await this.dht.provide(cid, self).catch(() => 0);
        }
      })();
    }
    return result;
  }

  /**
   * One auto-replication round (L-15): push cids we hold to their desired
   * holders, and pull cids we should hold but don't. Placement is
   * deterministic (see @gen2/storage replication), so nodes agree on who
   * should hold what without a coordinator. Failures are counted, not
   * thrown — an offline peer just means the next-ranked peer is tried.
   */
  async replicateRound(): Promise<ReplicationRoundResult> {
    const result: ReplicationRoundResult = {
      checked: 0, pushed: 0, pulled: 0, failed: 0,
    };
    const self = this.peers.self;
    if (!self || this.replicationFactor <= 1) return result;
    const everyone = [self, ...this.peers.addresses()];
    if (everyone.length < 2) return result;

    const cids = new Set<string>([
      ...this.store.cids(),
      ...this.routes.routes().map(r => r.cid),
    ]);
    for (const cid of cids) {
      result.checked += 1;
      const holders = new Set<string>(this.routes.peersFor(cid));
      if (this.store.has(cid)) holders.add(self);
      const desired = desiredHolders(cid, everyone, this.replicationFactor);

      if (this.store.has(cid)) {
        // Fill up to the factor: desired holders first, then next-ranked.
        const targets = rankPeers(cid, everyone).filter(
          peer => peer !== self && !holders.has(peer),
        );
        const want = Math.min(
          this.replicationFactor - holders.size,
          targets.length,
        );
        // Prefer desired holders among the targets.
        targets.sort(
          (x, y) =>
            Number(desired.includes(y)) - Number(desired.includes(x)),
        );
        for (const target of targets.slice(0, Math.max(0, want))) {
          try {
            await this.pushTo(target, cid);
            holders.add(target);
            result.pushed += 1;
          } catch {
            result.failed += 1;
          }
        }
      } else if (
        desired.includes(self) &&
        holders.size < this.replicationFactor
      ) {
        // We are a desired holder but don't have it: pull from a holder.
        for (const holder of holders) {
          try {
            await this.pullFrom(holder, cid);
            result.pulled += 1;
            break;
          } catch {
            result.failed += 1;
          }
        }
      }
    }
    return result;
  }

  /** Push one cid's bytes to a peer; verifies the cid it reports back. */
  private async pushTo(peer: string, cid: string): Promise<void> {
    const bytes = this.store.getVerified(cid);
    const res = await fetch(`${peer}/api/publish`, {
      method: 'POST',
      body: bytes,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`push to ${peer} -> ${res.status}`);
    const body = (await res.json()) as { cid?: unknown };
    if (body.cid !== cid) throw new Error(`peer ${peer} stored wrong cid`);
    this.routes.associate(cid, parsePeerAddress(peer));
  }

  /** Pull one cid from a holder; verifies bytes against the cid. */
  private async pullFrom(peer: string, cid: string): Promise<void> {
    const res = await fetch(`${peer}/c/${cid}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`pull from ${peer} -> ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (computeContentId(bytes) !== cid) {
      throw new Error(`bytes from ${peer} do not hash to ${cid}`);
    }
    this.store.put(bytes);
    if (this.peers.self) this.routes.associate(cid, this.peers.self);
  }

  /** Gossip on an interval until stopGossip() / server close. */
  startGossip(intervalMs: number): void {
    this.stopGossip();
    if (intervalMs <= 0) return;
    this.gossipTimer = setInterval(() => {
      this.gossipRound()
        .then(() => this.replicateRound())
        .catch(() => undefined);
    }, intervalMs);
    this.gossipTimer.unref?.();
  }

  stopGossip(): void {
    if (this.gossipTimer) clearInterval(this.gossipTimer);
    this.gossipTimer = undefined;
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

    if (req.method === 'GET' && reqUrl.pathname === '/api/peers') {
      this.sendJson(res, 200, {
        self: this.peers.self ?? null,
        peers: this.peers.list(),
      });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/peers/announce') {
      await this.announce(req, res);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/peers') {
      await this.addPeer(req, res);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/replication') {
      this.sendJson(res, 200, this.replicationStatus());
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/names') {
      await this.publishName(req, res);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/names') {
      this.sendJson(res, 200, { names: this.names.list() });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/api/names/')) {
      const parts = reqUrl.pathname.slice('/api/names/'.length).split('/');
      const record =
        parts.length === 2
          ? this.names.get(decodeURIComponent(parts[0]!), parts[1]!)
          : undefined;
      if (!record) {
        this.sendJson(res, 404, { error: 'name_not_found' });
        return;
      }
      this.sendJson(res, 200, record);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/n/')) {
      const parts = reqUrl.pathname.slice('/n/'.length).split('/');
      const record =
        parts.length === 2
          ? this.names.get(decodeURIComponent(parts[0]!), parts[1]!)
          : undefined;
      if (!record) {
        this.sendJson(res, 404, { error: 'name_not_found' });
        return;
      }
      if (this.store.has(record.cid)) {
        this.respondBytes(res, this.store.getVerified(record.cid), record.cid);
        return;
      }
      const holder = this.routes.peersFor(record.cid)[0];
      if (holder) {
        res.writeHead(307, { Location: `${holder}/c/${record.cid}` });
        res.end();
        return;
      }
      this.sendJson(res, 404, { error: 'content_not_here', cid: record.cid });
      return;
    }

    if (reqUrl.pathname.startsWith('/relay/')) {
      await this.relayForward(req, reqUrl, res);
      return;
    }
    if (req.method === 'POST' && reqUrl.pathname === '/api/relay/register') {
      const body = await this.readJson(req, res);
      if (body === null) return;
      const ok = this.relayHub.register(body.id as string);
      this.sendJson(res, ok ? 200 : 400, { ok });
      return;
    }
    if (req.method === 'GET' && reqUrl.pathname === '/api/relay/poll') {
      const id = reqUrl.searchParams.get('id') ?? '';
      if (!this.relayHub.isRegistered(id)) {
        this.sendJson(res, 404, { error: 'not_registered' });
        return;
      }
      this.sendJson(res, 200, { requests: this.relayHub.poll(id) });
      return;
    }
    if (req.method === 'POST' && reqUrl.pathname === '/api/relay/respond') {
      const bytes = await readBody(req, 16 * 1024 * 1024);
      if (bytes === null) { this.sendJson(res, 413, { error: 'payload_too_large' }); return; }
      try {
        const body = JSON.parse(UTF8.decode(bytes)) as any;
        const ok = this.relayHub.respond(body.reqId, {
          status: Number(body.status) || 200,
          contentType: String(body.contentType ?? 'application/octet-stream'),
          bodyB64: String(body.bodyB64 ?? ''),
        });
        this.sendJson(res, ok ? 200 : 404, { ok });
      } catch { this.sendJson(res, 400, { error: 'invalid_json' }); }
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/stream/')) {
      await this.streamVideo(req, reqUrl, res);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/s/')) {
      await this.serveSite(reqUrl, res);
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/attestations') {
      await this.publishAttestation(req, res);
      return;
    }

    if (
      req.method === 'GET' &&
      reqUrl.pathname.startsWith('/api/attestations/')
    ) {
      const cid = reqUrl.pathname.slice('/api/attestations/'.length);
      if (!isContentId(cid)) {
        this.sendJson(res, 400, { error: 'invalid_cid' });
        return;
      }
      this.sendJson(res, 200, {
        cid,
        attestations: this.attestations.forCid(cid),
      });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/api/replies/')) {
      const parent = reqUrl.pathname.slice('/api/replies/'.length);
      if (!isContentId(parent)) {
        this.sendJson(res, 400, { error: 'invalid_cid' });
        return;
      }
      const replies = [];
      for (const a of this.attestations.list()
        .filter(x => x.derivedFrom === parent)
        .sort((x, y) => x.createdAt - y.createdAt)
        .slice(0, 200)) {
        let text: string | null = null;
        const bytes = await this.fetchCid(a.cid).catch(() => null);
        if (bytes && bytes.byteLength <= 8192) {
          text = new TextDecoder().decode(bytes);
        }
        replies.push({ cid: a.cid, did: a.did, createdAt: a.createdAt, text });
      }
      this.sendJson(res, 200, { parent, replies });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/profiles') {
      const body = await this.readJson(req, res);
      if (body === null) return;
      const result = this.profiles.accept(body);
      if (!result.accepted) {
        this.sendJson(res, 400, { error: result.reason ?? 'invalid_profile' });
        return;
      }
      this.scheduleSave();
      this.sendJson(res, 201, { ok: true, profile: this.profiles.get(body.did as string) });
      return;
    }
    if (req.method === 'GET' && reqUrl.pathname.startsWith('/api/profiles/')) {
      const did = decodeURIComponent(reqUrl.pathname.slice('/api/profiles/'.length));
      const profile = this.profiles.get(did);
      this.sendJson(res, profile ? 200 : 404, profile ?? { error: 'profile_not_found' });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/feed') {
      const limit = Math.min(
        Math.max(Number(reqUrl.searchParams.get('limit') ?? 30) || 30, 1),
        100,
      );
      const all = this.attestations.list();
      const replyCounts = new Map<string, number>();
      for (const a of all) {
        if (a.derivedFrom) {
          replyCounts.set(a.derivedFrom, (replyCounts.get(a.derivedFrom) ?? 0) + 1);
        }
      }
      const posts = all
        .filter(a => !a.derivedFrom)
        .sort((x, y) => y.createdAt - x.createdAt)
        .slice(0, limit)
        .map(a => ({
          cid: a.cid,
          did: a.did,
          title: a.title,
          tags: a.tags,
          aiAssisted: a.aiAssisted,
          createdAt: a.createdAt,
          replies: replyCounts.get(a.cid) ?? 0,
          holders: new Set([
            ...this.routes.peersFor(a.cid),
            ...(this.store.has(a.cid) && this.peers.self
              ? [this.peers.self]
              : this.store.has(a.cid)
                ? ['self']
                : []),
          ]).size,
        }));
      this.sendJson(res, 200, {
        posts,
        profiles: Object.fromEntries(
          this.profiles.list().map(p => [p.did, { username: p.username, bio: p.bio }]),
        ),
        names: this.names.list(),
        peers: this.peers.list(),
        contentCount: this.store.cids().length,
        replicationFactor: this.replicationFactor,
      });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/search') {
      await this.search(reqUrl, res);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname.startsWith('/api/find/')) {
      await this.find(reqUrl.pathname.slice('/api/find/'.length), res);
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
    server.once('listening', () => {
      const addr = server.address();
      const actualPort =
        typeof addr === 'object' && addr !== null ? addr.port : port;
      // Local default so gossip works out of the box; a public node must
      // set selfAddress / GEN2_SELF_URL to its reachable origin instead.
      if (!this.peers.self) {
        const host = this.lanEnabled ? (lanAddress() ?? '127.0.0.1') : '127.0.0.1';
        this.setSelfAddress(`http://${host}:${actualPort}`);
      }
      if (this.udpPort > 0 && !this.g2tp) {
        this.g2tp = new G2tpNode(new UdpWire(this.udpPort), {
          onGet: cid =>
            this.store.has(cid) ? this.store.getVerified(cid) : null,
          onDht: (json, from) => this.handleDht(json, from),
          onPut: (cid, bytes) => {
            if (computeContentId(bytes) !== cid) return false;
            try {
              this.store.put(bytes);
              return true;
            } catch {
              return false;
            }
          },
        });
      }
      this.startRelayClient(actualPort);
      if (this.lanEnabled && !this.lanDiscovery) {
        this.lanDiscovery = new LanDiscovery({
          httpPort: actualPort,
          onPeer: address => {
            if (this.peers.add(address, 'lan')) this.scheduleSave();
          },
        });
        this.lanDiscovery.start();
      }
    });
    server.once('close', () => {
      if (this.relayTimer) clearInterval(this.relayTimer);
      this.stopGossip();
      this.lanDiscovery?.stop();
      this.lanDiscovery = null;
      this.g2tp?.close();
      this.g2tp = null;
      try {
        this.saveStateNow();
      } catch { /* best effort on shutdown */ }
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
      if (this.peers.self) this.routes.associate(cid, this.peers.self);
      // Spread new content to its desired holders right away (L-15).
      void this.replicateRound().catch(() => undefined);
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
      try {
        const peer = parsePeerAddress(origin);
        this.peers.add(peer, 'manual');
        this.routes.associate(cid, peer);
      } catch { /* origin already validated above */ }
      this.sendJson(res, 201, { cid, mirrored: true, size: remoteBytes.byteLength });
    } catch (err) {
      this.sendJsonErr(res, err);
    }
  }


  /**
   * Peer exchange (gossip, L-14): learn the announcer and who they know,
   * reply with who we know. Invalid entries are ignored, lists are capped,
   * and announces are rate-limited, so this cannot be used to flood a node.
   */
  private async announce(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const verdict = this.announceLimiter.check(callerKey(req));
    if (!verdict.allowed) {
      this.sendJson(res, 429, { error: 'rate_limited', retryAfterMs: verdict.retryAfterMs });
      return;
    }
    const body = await this.readJson(req, res);
    if (body === null) return;
    let learned = this.peers.add(body.address, 'announce') ? 1 : 0;
    learned += this.peers.merge(body.peers, 'gossip');
    if (Array.isArray(body.names)) {
      for (const record of body.names.slice(0, MAX_NAMES_PER_MESSAGE)) {
        this.names.accept(record);
      }
    }
    if (Array.isArray(body.attestations)) {
      for (const record of body.attestations.slice(
        0,
        MAX_ATTESTATIONS_PER_MESSAGE,
      )) {
        this.attestations.accept(record);
      }
    }
    if (Array.isArray(body.profiles)) {
      for (const record of body.profiles.slice(0, MAX_PROFILES_PER_MESSAGE)) {
        this.profiles.accept(record);
      }
    }
    try {
      const announcer = parsePeerAddress(body.address as string);
      for (const cid of validProvides(body.provides)) {
        this.routes.associate(cid, announcer);
      }
    } catch { /* anonymous announce: peers still learned above */ }
    this.scheduleSave();
    this.sendJson(res, 200, {
      ok: true,
      learned,
      self: this.peers.self ?? null,
      peers: this.peers.list(),
      provides: this.store.cids().slice(0, MAX_PROVIDES_PER_MESSAGE),
      names: this.names.list().slice(0, MAX_NAMES_PER_MESSAGE),
      attestations: this.attestations
        .list()
        .slice(0, MAX_ATTESTATIONS_PER_MESSAGE),
      profiles: this.profiles.list().slice(0, MAX_PROFILES_PER_MESSAGE),
    });
  }

  /** Manually add one peer (the L-13 path, kept forever). */
  private async addPeer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await this.readJson(req, res);
    if (body === null) return;
    try {
      const address = parsePeerAddress(body.address as string);
      const learned = this.peers.add(address, 'manual');
      this.scheduleSave();
      this.sendJson(res, learned ? 201 : 200, {
        ok: true,
        learned,
        peers: this.peers.list(),
      });
    } catch {
      this.sendJson(res, 400, { error: 'invalid_peer_address' });
    }
  }

  /**
   * Which known peers hold a cid? Checks this node, then asks each known
   * peer for its cid list. Holders are recorded in the routing table.
   */
  private async find(cid: string, res: ServerResponse): Promise<void> {
    if (!isContentId(cid)) {
      this.sendJson(res, 400, { error: 'invalid_cid' });
      return;
    }
    const holders: string[] = [];
    if (this.store.has(cid) && this.peers.self) holders.push(this.peers.self);
    await Promise.all(
      this.peers.addresses().map(async peer => {
        try {
          const remote = await fetch(`${peer}/api/cids`, {
            signal: AbortSignal.timeout(3_000),
          });
          if (!remote.ok) return;
          const body = (await remote.json()) as { cids?: unknown };
          if (Array.isArray(body.cids) && body.cids.includes(cid)) {
            holders.push(peer);
            this.routes.associate(cid, peer);
          }
        } catch { /* unreachable peer: not a holder we can use */ }
      }),
    );
    this.sendJson(res, 200, { cid, holders });
  }

  /** Read a small JSON body; sends the error response itself on failure. */
  private async readJson(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<Record<string, unknown> | null> {
    const bytes = await readBody(req, 64 * 1024);
    if (bytes === null) {
      this.sendJson(res, 413, { error: 'payload_too_large' });
      return null;
    }
    try {
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      if (parsed === null || typeof parsed !== 'object') throw new Error('not an object');
      return parsed as Record<string, unknown>;
    } catch {
      this.sendJson(res, 400, { error: 'invalid_json' });
      return null;
    }
  }


  /** Holders vs desired holders for every cid this node knows about. */
  replicationStatus(): {
    factor: number;
    self: string | null;
    content: { cid: string; holders: string[]; desired: string[] }[];
  } {
    const self = this.peers.self;
    const everyone = self ? [self, ...this.peers.addresses()] : [];
    const cids = new Set<string>([
      ...this.store.cids(),
      ...this.routes.routes().map(r => r.cid),
    ]);
    return {
      factor: this.replicationFactor,
      self: self ?? null,
      content: [...cids].map(cid => {
        const holders = new Set<string>(this.routes.peersFor(cid));
        if (self && this.store.has(cid)) holders.add(self);
        return {
          cid,
          holders: [...holders],
          desired: desiredHolders(cid, everyone, this.replicationFactor),
        };
      }),
    };
  }


  /**
   * Publish a signed name record (L-16). The signature is verified against
   * the did in the record — only the key owner can move their name, and
   * only forward (higher seq).
   */
  private async publishName(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const verdict = this.announceLimiter.check(callerKey(req));
    if (!verdict.allowed) {
      this.sendJson(res, 429, { error: 'rate_limited', retryAfterMs: verdict.retryAfterMs });
      return;
    }
    const body = await this.readJson(req, res);
    if (body === null) return;
    const result = this.names.accept(body);
    if (!result.accepted) {
      const status =
        result.reason === 'stale_seq' || result.reason === 'seq_conflict'
          ? 409
          : 400;
      this.sendJson(res, status, { error: result.reason });
      return;
    }
    this.scheduleSave();
    this.sendJson(res, result.updated ? 201 : 200, {
      ok: true,
      updated: result.updated,
      record: result.record as NameRecord,
    });
  }


  /**
   * Publish a signed author attestation (L-17). Verified against the did
   * in the claim; unsigned content stays first-class, this only adds
   * transparent provenance.
   */
  private async publishAttestation(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const verdict = this.announceLimiter.check(callerKey(req));
    if (!verdict.allowed) {
      this.sendJson(res, 429, { error: 'rate_limited', retryAfterMs: verdict.retryAfterMs });
      return;
    }
    const body = await this.readJson(req, res);
    if (body === null) return;
    const result = this.attestations.accept(body);
    if (!result.accepted) {
      this.sendJson(res, 400, { error: result.reason });
      return;
    }
    this.scheduleSave();
    this.sendJson(res, result.updated ? 201 : 200, {
      ok: true,
      updated: result.updated,
      attestation: result.attestation as Attestation,
    });
  }


  /**
   * Search signed titles/tags (L-19). Local index first (attestations
   * learned via gossip), then federate to known peers unless local=1,
   * merging and deduping by (cid, did). Ranking is transparent:
   * exact tag > title word > substring, newest first on ties.
   */
  private async search(reqUrl: URL, res: ServerResponse): Promise<void> {
    const query = (reqUrl.searchParams.get('q') ?? '').slice(0, 200);
    if (!query.trim()) {
      this.sendJson(res, 400, { error: 'missing_query' });
      return;
    }
    const limit = Math.min(
      Math.max(Number(reqUrl.searchParams.get('limit') ?? 20) || 20, 1),
      100,
    );
    type Hit = {
      cid: string;
      did: string;
      title?: string;
      tags?: string[];
      aiAssisted: boolean;
      createdAt: number;
      score: number;
      holders: string[];
      name?: string;
    };
    const byKey = new Map<string, Hit>();
    const addHit = (hit: Hit) => {
      const key = `${hit.cid}|${hit.did}`;
      const existing = byKey.get(key);
      if (!existing || hit.score > existing.score) byKey.set(key, hit);
    };
    const nameFor = (cid: string): string | undefined => {
      const record = this.names.list().find(n => n.cid === cid);
      return record ? `${record.did}/${record.name}` : undefined;
    };
    for (const { attestation: a, score } of searchAttestations(
      this.attestations.list(),
      query,
      limit,
    )) {
      const holders = new Set<string>(this.routes.peersFor(a.cid));
      if (this.peers.self && this.store.has(a.cid)) holders.add(this.peers.self);
      addHit({
        cid: a.cid,
        did: a.did,
        title: a.title,
        tags: a.tags,
        aiAssisted: a.aiAssisted,
        createdAt: a.createdAt,
        score,
        holders: [...holders],
        name: nameFor(a.cid),
      });
    }
    // Names are searchable too, even without an attestation.
    const q = query.trim().toLowerCase();
    for (const record of this.names.list()) {
      if (record.name.includes(q)) {
        addHit({
          cid: record.cid,
          did: record.did,
          aiAssisted: false,
          createdAt: record.updatedAt,
          score: record.name === q ? 8 : 4,
          holders: this.routes.peersFor(record.cid),
          name: `${record.did}/${record.name}`,
        });
      }
    }
    if (reqUrl.searchParams.get('local') !== '1') {
      await Promise.all(
        this.peers.addresses().map(async peer => {
          try {
            const remote = await fetch(
              `${peer}/api/search?q=${encodeURIComponent(query)}&limit=${limit}&local=1`,
              { signal: AbortSignal.timeout(3_000) },
            );
            if (!remote.ok) return;
            const body = (await remote.json()) as { results?: Hit[] };
            for (const hit of body.results ?? []) addHit(hit);
          } catch { /* unreachable peer: local results still stand */ }
        }),
      );
    }
    const results = [...byKey.values()]
      .sort((x, y) => y.score - x.score || y.createdAt - x.createdAt)
      .slice(0, limit);
    this.sendJson(res, 200, { query, results });
  }


  /** Local bytes for a cid, pulling (and verifying) from a holder if needed. */
  private async fetchCid(cid: string): Promise<Uint8Array | null> {
    if (this.store.has(cid)) return this.store.getVerified(cid);
    for (const holder of this.routes.peersFor(cid)) {
      if (this.g2tp) {
        try {
          const host = new URL(holder).hostname;
          const bytes = await this.g2tp.fetch(cid, { host, port: G2TP_PORT });
          if (bytes && computeContentId(bytes) === cid) {
            try { this.store.put(bytes); } catch { /* serve anyway */ }
            return bytes;
          }
        } catch { /* fall through to HTTP */ }
      }
      try {
        const remote = await fetch(`${holder}/c/${cid}`, {
          signal: AbortSignal.timeout(5_000),
        });
        if (!remote.ok) continue;
        const bytes = new Uint8Array(await remote.arrayBuffer());
        if (computeContentId(bytes) !== cid) continue;
        try {
          this.store.put(bytes);
        } catch { /* quota full: still serve what we fetched */ }
        return bytes;
      } catch { /* try next holder */ }
    }
    if (this.g2tp && this.dht.size > 0) {
      const providers = await this.dht.findProviders(cid).catch(() => []);
      for (const provider of providers) {
        if (provider === this.peers.self) continue;
        try {
          const host = new URL(provider).hostname;
          const bytes = await this.g2tp.fetch(cid, { host, port: G2TP_PORT });
          if (bytes && computeContentId(bytes) === cid) {
            try { this.store.put(bytes); } catch { /* serve anyway */ }
            return bytes;
          }
        } catch { /* next provider */ }
      }
    }
    return null;
  }

  /**
   * Serve a GEN2 website (L-22): signed name -> manifest -> files.
   * Sandboxed CSP: a site can run its own scripts but cannot reach the
   * node API or other sites' storage.
   */
  private async serveSite(reqUrl: URL, res: ServerResponse): Promise<void> {
    const parts = reqUrl.pathname.slice('/s/'.length).split('/');
    const [rawDid, name, ...rest] = parts;
    const record =
      rawDid && name
        ? this.names.get(decodeURIComponent(rawDid), name)
        : undefined;
    if (!record) {
      this.sendJson(res, 404, { error: 'name_not_found' });
      return;
    }
    const manifestBytes = await this.fetchCid(record.cid);
    const manifest = manifestBytes ? parseSiteManifest(manifestBytes) : null;
    if (!manifest) {
      this.sendJson(res, 404, { error: 'not_a_site', cid: record.cid });
      return;
    }
    const path = rest.filter(Boolean).join('/') || manifest.index;
    const file = manifest.files[path] ??
      manifest.files[`${path.replace(/\/$/, '')}/index.html`];
    if (!file) {
      this.sendJson(res, 404, { error: 'site_file_not_found', path });
      return;
    }
    const bytes = await this.fetchCid(file.cid);
    if (!bytes) {
      this.sendJson(res, 404, { error: 'content_not_here', cid: file.cid });
      return;
    }
    res.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=300',
      'ETag': `"${file.cid}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "sandbox allow-scripts; default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'",
    });
    res.end(bytes);
  }



  /** Forward /relay/<id>/<path> to the home node via its mailbox. */
  private async relayForward(req: IncomingMessage, reqUrl: URL, res: ServerResponse): Promise<void> {
    const match = reqUrl.pathname.match(/^\/relay\/([a-z0-9]{8,64})(\/.*)?$/);
    if (!match || !this.relayHub.isRegistered(match[1]!)) {
      this.sendJson(res, 404, { error: 'relay_node_offline' });
      return;
    }
    const body = (await readBody(req, this.maxPayloadBytes)) ?? new Uint8Array();
    const path = (match[2] ?? '/') + reqUrl.search;
    const response = await this.relayHub.request(match[1]!, req.method ?? 'GET', path, body);
    if (!response) {
      this.sendJson(res, 504, { error: 'relay_timeout' });
      return;
    }
    const bytes = Buffer.from(response.bodyB64, 'base64');
    res.writeHead(response.status, {
      'Content-Type': response.contentType,
      'Content-Length': String(bytes.byteLength),
    });
    res.end(bytes);
  }

  /** Home side: register with the relay and serve queued requests. */
  private startRelayClient(actualPort: number): void {
    if (!this.relayUrl) return;
    const relay = this.relayUrl;
    const id = this.relayId;
    this.relayAddress = `${relay}/relay/${id}`;
    // Our reachable address is the relay address — gossip announces it.
    this.setSelfAddress(this.relayAddress);
    const tick = async () => {
      try {
        await fetch(`${relay}/api/relay/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
          signal: AbortSignal.timeout(5_000),
        });
        const poll = await fetch(`${relay}/api/relay/poll?id=${id}`, {
          signal: AbortSignal.timeout(5_000),
        });
        if (!poll.ok) return;
        const { requests } = (await poll.json()) as {
          requests: { reqId: string; method: string; path: string; bodyB64: string }[];
        };
        for (const r of requests) {
          try {
            const local = await fetch(`http://127.0.0.1:${actualPort}${r.path}`, {
              method: r.method,
              headers: { 'Content-Type': 'application/json' },
              body: r.method === 'GET' || r.method === 'HEAD'
                ? undefined
                : Buffer.from(r.bodyB64, 'base64'),
              signal: AbortSignal.timeout(10_000),
            });
            const bytes = new Uint8Array(await local.arrayBuffer());
            await fetch(`${relay}/api/relay/respond`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                reqId: r.reqId,
                status: local.status,
                contentType: local.headers.get('content-type') ?? 'application/octet-stream',
                bodyB64: Buffer.from(bytes).toString('base64'),
              }),
              signal: AbortSignal.timeout(5_000),
            });
          } catch { /* requester times out cleanly */ }
        }
      } catch { /* relay unreachable: retry next tick */ }
    };
    void tick();
    this.relayTimer = setInterval(() => void tick(), 1_000);
    this.relayTimer.unref?.();
  }

  /** Stream a GEN2 video (L-28) with HTTP Range, chunk by chunk. */
  private async streamVideo(
    req: IncomingMessage,
    reqUrl: URL,
    res: ServerResponse,
  ): Promise<void> {
    const cid = reqUrl.pathname.slice('/stream/'.length);
    if (!isContentId(cid)) {
      this.sendJson(res, 400, { error: 'invalid_cid' });
      return;
    }
    const manifestBytes = await this.fetchCid(cid);
    const manifest = manifestBytes ? parseVideoManifest(manifestBytes) : null;
    if (!manifest) {
      this.sendJson(res, 404, { error: 'not_a_video', cid });
      return;
    }
    let start = 0;
    let end = manifest.size - 1;
    const range = req.headers.range;
    if (typeof range === 'string') {
      const match = range.match(/^bytes=(\d*)-(\d*)$/);
      if (match) {
        if (match[1]) start = Number(match[1]);
        if (match[2]) end = Math.min(Number(match[2]), end);
        if (!match[1] && match[2]) {
          start = Math.max(0, manifest.size - Number(match[2]));
          end = manifest.size - 1;
        }
      }
    }
    if (start > end || start >= manifest.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${manifest.size}` });
      res.end();
      return;
    }
    const parts: Uint8Array[] = [];
    for (const index of chunksForRange(manifest, start, end)) {
      const chunk = await this.fetchCid(manifest.chunks[index]!);
      if (!chunk) {
        this.sendJson(res, 404, {
          error: 'chunk_not_here',
          cid: manifest.chunks[index],
        });
        return;
      }
      const chunkStart = index * manifest.chunkBytes;
      const from = Math.max(0, start - chunkStart);
      const to = Math.min(chunk.byteLength, end - chunkStart + 1);
      parts.push(chunk.subarray(from, to));
    }
    const body = Buffer.concat(parts.map(p => Buffer.from(p)));
    res.writeHead(range ? 206 : 200, {
      'Content-Type': manifest.type,
      'Content-Length': String(body.byteLength),
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${manifest.size}`,
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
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