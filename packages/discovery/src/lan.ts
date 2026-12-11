import { createSocket, type Socket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';

/**
 * Offline LAN discovery (SPEC.md L-21): nodes on the same local network
 * find each other with zero internet, zero seed, zero hosting.
 *
 * Every few seconds a node broadcasts a tiny UDP hello carrying only its
 * HTTP port and a random per-boot id. Listeners build the peer address
 * from the packet's *source IP* (never a claimed host), so a hello can
 * only ever point back at its sender. Gossip/replication do the rest.
 */

export const LAN_DISCOVERY_PORT = 4546;

export interface LanHello {
  gen2: 1;
  type: 'hello';
  id: string;
  port: number;
}

export function parseLanHello(data: Buffer): LanHello | null {
  if (data.length > 512) return null;
  try {
    const parsed = JSON.parse(data.toString('utf8')) as Partial<LanHello>;
    if (
      parsed.gen2 !== 1 ||
      parsed.type !== 'hello' ||
      typeof parsed.id !== 'string' ||
      parsed.id.length < 8 ||
      parsed.id.length > 64 ||
      typeof parsed.port !== 'number' ||
      !Number.isInteger(parsed.port) ||
      parsed.port < 1 ||
      parsed.port > 65535
    ) {
      return null;
    }
    return parsed as LanHello;
  } catch {
    return null;
  }
}

/** First non-internal IPv4 address, or null when fully offline/local. */
export function lanAddress(): string | null {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }
  return null;
}

export interface LanDiscoveryOptions {
  /** HTTP port this node serves on (advertised in hellos). */
  httpPort: number;
  discoveryPort?: number;
  intervalMs?: number;
  /** Extra unicast targets (tests / odd networks). */
  targets?: string[];
  onPeer: (address: string) => void;
}

export class LanDiscovery {
  readonly id = randomBytes(12).toString('hex');
  private socket: Socket | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly opts: Required<Omit<LanDiscoveryOptions, 'targets'>> & {
    targets: string[];
  };

  constructor(opts: LanDiscoveryOptions) {
    this.opts = {
      discoveryPort: LAN_DISCOVERY_PORT,
      intervalMs: 5_000,
      targets: [],
      ...opts,
    };
  }

  start(): void {
    if (this.socket) return;
    const socket = createSocket({ type: 'udp4', reuseAddr: true, reusePort: true });
    this.socket = socket;
    socket.on('error', () => this.stop());
    socket.on('message', (data, rinfo) => {
      const hello = parseLanHello(data);
      if (!hello || hello.id === this.id) return;
      this.opts.onPeer(`http://${rinfo.address}:${hello.port}`);
    });
    socket.bind(this.opts.discoveryPort, () => {
      try {
        socket.setBroadcast(true);
      } catch { /* broadcast unavailable: unicast targets still work */ }
      this.announce();
      this.timer = setInterval(() => this.announce(), this.opts.intervalMs);
      this.timer.unref?.();
    });
  }

  announce(): void {
    if (!this.socket) return;
    const payload = Buffer.from(
      JSON.stringify({
        gen2: 1,
        type: 'hello',
        id: this.id,
        port: this.opts.httpPort,
      } satisfies LanHello),
    );
    for (const target of ['255.255.255.255', ...this.opts.targets]) {
      this.socket.send(payload, this.opts.discoveryPort, target, () => {});
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      this.socket?.close();
    } catch { /* already closed */ }
    this.socket = null;
  }
}
