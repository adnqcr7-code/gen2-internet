import { randomBytes } from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';

/**
 * G2TP — GEN2 Transport Protocol v1 (SPEC L-26, roadmap Stage 2).
 *
 * GEN2's own wire protocol: nodes talk GEN2-to-GEN2 over UDP instead
 * of borrowing HTTP. HTTP stays only as a compatibility door for
 * normal browsers.
 *
 * Packet:  magic "G2" | version u8 | type u8 | msgId 8B |
 *          chunkIndex u16 | chunkCount u16 | payload
 * Payloads chunk at 1100 bytes (safe under any MTU). Requests retry
 * until answered; receivers reassemble chunks in any order, dedupe,
 * and only deliver complete messages. Content is always verified by
 * hash above this layer, so a lying peer cannot poison data.
 */

export const G2TP_PORT = 4547;
export const G2TP_CHUNK_BYTES = 1100;
export const G2TP_MAX_MESSAGE_BYTES = 64 * 1024 * 1024;

export type G2tpType = 'ping' | 'pong' | 'get' | 'data' | 'notfound' | 'put' | 'stored' | 'dht';
const TYPE_CODES: Record<G2tpType, number> = {
  ping: 1, pong: 2, get: 3, data: 4, notfound: 5, put: 6, stored: 7, dht: 8,
};
const CODE_TYPES = new Map(Object.entries(TYPE_CODES).map(([k, v]) => [v, k as G2tpType]));
const HEADER_BYTES = 2 + 1 + 1 + 8 + 2 + 2;

export interface G2tpPacket {
  type: G2tpType;
  msgId: string;
  chunkIndex: number;
  chunkCount: number;
  payload: Uint8Array;
}

export function encodePackets(
  type: G2tpType,
  msgId: string,
  payload: Uint8Array,
): Buffer[] {
  if (payload.byteLength > G2TP_MAX_MESSAGE_BYTES) {
    throw new TypeError('g2tp message too large');
  }
  const count = Math.max(1, Math.ceil(payload.byteLength / G2TP_CHUNK_BYTES));
  if (count > 0xffff) throw new TypeError('g2tp message too large');
  const packets: Buffer[] = [];
  for (let i = 0; i < count; i++) {
    const slice = payload.subarray(i * G2TP_CHUNK_BYTES, (i + 1) * G2TP_CHUNK_BYTES);
    const packet = Buffer.alloc(HEADER_BYTES + slice.byteLength);
    packet.write('G2', 0, 'ascii');
    packet[2] = 1;
    packet[3] = TYPE_CODES[type];
    Buffer.from(msgId, 'hex').copy(packet, 4, 0, 8);
    packet.writeUInt16BE(i, 12);
    packet.writeUInt16BE(count, 14);
    packet.set(slice, HEADER_BYTES);
    packets.push(packet);
  }
  return packets;
}

export function decodePacket(data: Buffer): G2tpPacket | null {
  if (data.length < HEADER_BYTES || data.length > HEADER_BYTES + G2TP_CHUNK_BYTES) return null;
  if (data.toString('ascii', 0, 2) !== 'G2' || data[2] !== 1) return null;
  const type = CODE_TYPES.get(data[3]!);
  if (!type) return null;
  const chunkIndex = data.readUInt16BE(12);
  const chunkCount = data.readUInt16BE(14);
  if (chunkCount === 0 || chunkIndex >= chunkCount) return null;
  return {
    type,
    msgId: data.toString('hex', 4, 12),
    chunkIndex,
    chunkCount,
    payload: new Uint8Array(data.subarray(HEADER_BYTES)),
  };
}

/** Reassembles chunked messages; incomplete ones expire. */
export class Reassembler {
  private partials = new Map<string, { chunks: (Uint8Array | null)[]; got: number; at: number }>();

  accept(packet: G2tpPacket): Uint8Array | null {
    const now = Date.now();
    for (const [id, p] of this.partials) {
      if (now - p.at > 30_000) this.partials.delete(id);
    }
    let entry = this.partials.get(packet.msgId);
    if (!entry || entry.chunks.length !== packet.chunkCount) {
      entry = { chunks: new Array(packet.chunkCount).fill(null), got: 0, at: now };
      this.partials.set(packet.msgId, entry);
    }
    if (entry.chunks[packet.chunkIndex] === null) {
      entry.chunks[packet.chunkIndex] = packet.payload;
      entry.got += 1;
    }
    entry.at = now;
    if (entry.got < packet.chunkCount) return null;
    this.partials.delete(packet.msgId);
    const total = entry.chunks.reduce((n, c) => n + (c?.byteLength ?? 0), 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of entry.chunks) {
      out.set(chunk!, offset);
      offset += chunk!.byteLength;
    }
    return out;
  }
}

export interface G2tpPeer {
  host: string;
  port: number;
}

export interface G2tpHandlers {
  /** Return content bytes for a cid, or null. */
  onGet(cid: string): Uint8Array | null;
  /** Store pushed content; return true when accepted. */
  onPut(cid: string, bytes: Uint8Array): boolean;
  /** DHT RPC (JSON in/out); return response JSON or null. */
  onDht?(requestJson: string, from: G2tpPeer): string | null;
}

/** Wire abstraction so tests can run a lossy in-memory network. */
export interface G2tpWire {
  send(packet: Buffer, peer: G2tpPeer): void;
  onPacket(handler: (packet: Buffer, from: G2tpPeer) => void): void;
  close(): void;
}

export class UdpWire implements G2tpWire {
  private socket: Socket;
  constructor(port: number) {
    this.socket = createSocket({ type: 'udp4', reuseAddr: true });
    this.socket.on('error', () => {});
    this.socket.bind(port);
  }
  send(packet: Buffer, peer: G2tpPeer): void {
    this.socket.send(packet, peer.port, peer.host, () => {});
  }
  onPacket(handler: (packet: Buffer, from: G2tpPeer) => void): void {
    this.socket.on('message', (data, rinfo) =>
      handler(data, { host: rinfo.address, port: rinfo.port }),
    );
  }
  close(): void {
    try { this.socket.close(); } catch { /* closed */ }
  }
}

interface Pending {
  resolve: (result: { type: G2tpType; payload: Uint8Array }) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setInterval>;
  deadline: ReturnType<typeof setTimeout>;
}

export class G2tpNode {
  private reassembler = new Reassembler();
  private pending = new Map<string, Pending>();
  private seen = new Set<string>();
  private wire: G2tpWire;
  private handlers: G2tpHandlers;

  constructor(wire: G2tpWire, handlers: G2tpHandlers) {
    this.wire = wire;
    this.handlers = handlers;
    wire.onPacket((data, from) => this.receive(data, from));
  }

  close(): void {
    for (const p of this.pending.values()) {
      clearInterval(p.timer);
      clearTimeout(p.deadline);
    }
    this.wire.close();
  }

  private send(type: G2tpType, msgId: string, payload: Uint8Array, peer: G2tpPeer): void {
    for (const packet of encodePackets(type, msgId, payload)) {
      this.wire.send(packet, peer);
    }
  }

  /** Request/response with retries — UDP loses packets, we don't care. */
  request(
    type: 'ping' | 'get' | 'put' | 'dht',
    payload: Uint8Array,
    peer: G2tpPeer,
    timeoutMs = 5_000,
  ): Promise<{ type: G2tpType; payload: Uint8Array }> {
    const msgId = randomBytes(8).toString('hex');
    return new Promise((resolve, reject) => {
      const attempt = () => this.send(type, msgId, payload, peer);
      attempt();
      const timer = setInterval(attempt, 400);
      timer.unref?.();
      const deadline = setTimeout(() => {
        clearInterval(timer);
        this.pending.delete(msgId);
        reject(new Error(`g2tp ${type} timed out`));
      }, timeoutMs);
      deadline.unref?.();
      this.pending.set(msgId, { resolve, reject, timer, deadline });
    });
  }

  async dht(requestJson: string, peer: G2tpPeer): Promise<string> {
    const res = await this.request(
      'dht',
      new TextEncoder().encode(requestJson),
      peer,
      3_000,
    );
    return new TextDecoder().decode(res.payload);
  }

  async ping(peer: G2tpPeer): Promise<boolean> {
    try {
      const res = await this.request('ping', new Uint8Array(), peer, 2_000);
      return res.type === 'pong';
    } catch {
      return false;
    }
  }

  async fetch(cid: string, peer: G2tpPeer): Promise<Uint8Array | null> {
    const res = await this.request('get', new TextEncoder().encode(cid), peer);
    return res.type === 'data' ? res.payload : null;
  }

  async push(cid: string, bytes: Uint8Array, peer: G2tpPeer): Promise<boolean> {
    const head = new TextEncoder().encode(`${cid}\n`);
    const payload = new Uint8Array(head.byteLength + bytes.byteLength);
    payload.set(head);
    payload.set(bytes, head.byteLength);
    const res = await this.request('put', payload, peer);
    return res.type === 'stored';
  }

  private receive(data: Buffer, from: G2tpPeer): void {
    const packet = decodePacket(data);
    if (!packet) return;
    const payload = this.reassembler.accept(packet);
    if (payload === null) return;

    const pending = this.pending.get(packet.msgId);
    if (pending && (packet.type === 'pong' || packet.type === 'data' ||
        packet.type === 'notfound' || packet.type === 'stored' ||
        packet.type === 'dht')) {
      clearInterval(pending.timer);
      clearTimeout(pending.deadline);
      this.pending.delete(packet.msgId);
      pending.resolve({ type: packet.type, payload });
      return;
    }

    // Requests are retried by the sender; answer each complete copy,
    // but don't re-store the same put repeatedly.
    const dedupeKey = `${packet.msgId}:${packet.type}`;
    const duplicate = this.seen.has(dedupeKey);

    switch (packet.type) {
      case 'ping':
        this.send('pong', packet.msgId, new Uint8Array(), from);
        break;
      case 'get': {
        const cid = new TextDecoder().decode(payload);
        const bytes = this.handlers.onGet(cid);
        this.send(bytes ? 'data' : 'notfound', packet.msgId, bytes ?? new Uint8Array(), from);
        break;
      }
      case 'put': {
        const newline = payload.indexOf(10);
        if (newline < 0) break;
        const cid = new TextDecoder().decode(payload.subarray(0, newline));
        const bytes = payload.subarray(newline + 1);
        const ok = duplicate ? true : this.handlers.onPut(cid, bytes);
        if (ok && !duplicate) {
          this.seen.add(dedupeKey);
          if (this.seen.size > 4096) this.seen.clear();
        }
        this.send(ok ? 'stored' : 'notfound', packet.msgId, new Uint8Array(), from);
        break;
      }
      case 'dht': {
        const response = this.handlers.onDht?.(
          new TextDecoder().decode(payload),
          from,
        );
        if (response !== null && response !== undefined) {
          this.send('dht', packet.msgId, new TextEncoder().encode(response), from);
        }
        break;
      }
      default:
        break;
    }
  }
}
