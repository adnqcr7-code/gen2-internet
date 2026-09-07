/** Quota that limits how much a single identity/peer may store or publish. */

export interface QuotaConfig {
  /** Hard ceiling on stored bytes for the scoped identity. */
  maxBytes: number;
  /** Max items allowed at once. */
  maxItems: number;
}

export interface QuotaStatus {
  usedBytes: number;
  itemCount: number;
  withinLimits: boolean;
}

export class Quota {
  private usedBytes = 0;
  private items = 0;
  private readonly config: QuotaConfig;

  constructor(config: QuotaConfig) {
    this.config = config;
  }

  reserve(bytes: number, extraItem = true): QuotaStatus {
    const nextBytes = this.usedBytes + bytes;
    const nextItems = this.items + (extraItem ? 1 : 0);
    if (nextBytes > this.config.maxBytes || nextItems > this.config.maxItems) {
      return {
        usedBytes: nextBytes,
        itemCount: nextItems,
        withinLimits: false,
      };
    }
    this.usedBytes = nextBytes;
    this.items = nextItems;
    return {
      usedBytes: this.usedBytes,
      itemCount: this.items,
      withinLimits: true,
    };
  }

  release(bytes: number, extraItem = true): void {
    this.usedBytes = Math.max(0, this.usedBytes - bytes);
    if (extraItem) this.items = Math.max(0, this.items - 1);
  }

  status(): QuotaStatus {
    return {
      usedBytes: this.usedBytes,
      itemCount: this.items,
      withinLimits:
        this.usedBytes <= this.config.maxBytes &&
        this.items <= this.config.maxItems,
    };
  }
}