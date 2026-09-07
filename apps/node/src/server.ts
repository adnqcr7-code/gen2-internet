import { Bridge, type BridgeConfig } from './bridge.ts';

export interface Gen2NodeOptions extends BridgeConfig {
  port?: number;
}

/**
 * A minimal GEN2 node: currently an HTTP+content-addressed Bridge.
 * Kept deliberately small so other subsystems (discovery, identity,
 * payments) can mount on the same entry point later.
 */
export class Gen2Node {
  readonly bridge: Bridge;
  private server?: ReturnType<Bridge['listen']>;

  constructor(opts: Gen2NodeOptions = {}) {
    this.bridge = new Bridge(opts);
  }

  listen(port = 4545): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server = this.bridge.listen(port);
      this.server.once('error', reject);
      this.server.once('listening', () => {
        const addr = this.server?.address();
        const actual =
          typeof addr === 'object' && addr !== null ? addr.port : port;
        resolve(actual);
      });
    });
  }

  async close(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve, reject) => {
      this.server!.close(err => (err ? reject(err) : resolve()));
    });
  }
}