/**
 * Relay for home users (SPEC L-32): routers block incoming connections,
 * so a home node's address is `<relay>/relay/<id>`. The home node polls
 * the relay (outgoing only — routers allow that), executes queued
 * requests locally, and posts responses back. The relay is a mailbox,
 * not an owner: content stays hash-verified end to end, any public
 * node can relay, and direct/LAN addresses always work without it.
 */
export interface RelayRequest {
  reqId: string;
  method: string;
  path: string;
  bodyB64: string;
}
export interface RelayResponse {
  status: number;
  contentType: string;
  bodyB64: string;
}
const ID_RE = /^[a-z0-9]{8,64}$/;
export function isRelayId(v: unknown): v is string {
  return typeof v === 'string' && ID_RE.test(v);
}
interface Waiter {
  resolve: (r: RelayResponse | null) => void;
  timer: ReturnType<typeof setTimeout>;
}
export class RelayHub {
  private readonly queues = new Map<string, RelayRequest[]>();
  private readonly waiters = new Map<string, Waiter>();
  private counter = 0;

  register(id: string): boolean {
    if (!isRelayId(id)) return false;
    if (!this.queues.has(id)) {
      if (this.queues.size >= 4096) return false;
      this.queues.set(id, []);
    }
    return true;
  }
  isRegistered(id: string): boolean {
    return this.queues.has(id);
  }
  /** Home node takes its queued requests (called on each poll). */
  poll(id: string): RelayRequest[] {
    const queue = this.queues.get(id);
    if (!queue) return [];
    const out = queue.splice(0, queue.length);
    return out;
  }
  /** Forward one request to a registered home node; null on timeout. */
  request(
    id: string,
    method: string,
    path: string,
    body: Uint8Array,
    timeoutMs = 20_000,
  ): Promise<RelayResponse | null> {
    const queue = this.queues.get(id);
    if (!queue || queue.length >= 64) return Promise.resolve(null);
    const reqId = `r${++this.counter}-${Date.now().toString(36)}`;
    queue.push({
      reqId,
      method,
      path,
      bodyB64: Buffer.from(body).toString('base64'),
    });
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.waiters.delete(reqId);
        resolve(null);
      }, timeoutMs);
      this.waiters.set(reqId, { resolve, timer });
    });
  }
  respond(reqId: string, response: RelayResponse): boolean {
    const waiter = this.waiters.get(reqId);
    if (!waiter) return false;
    clearTimeout(waiter.timer);
    this.waiters.delete(reqId);
    waiter.resolve(response);
    return true;
  }
}
