// Small in-memory cache for GA4 reports. No Redis, no database: a warm Netlify
// function instance keeps it between requests, a cold one starts empty. It
//  - serves a fresh entry without calling GA4,
//  - shares one in-flight promise between identical concurrent requests,
//  - falls back to an expired entry (flagged stale) when GA4 fails.

interface Entry<T> {
  value: T;
  storedAt: number;
  expiresAt: number;
}

export interface CacheResult<T> {
  value: T;
  stale: boolean;
  staleReason?: string;
  storedAt: number;
}

export interface CacheOptions {
  ttlMs: number;
  // Ignore a fresh entry younger than this? Used by the manual refresh:
  // entries newer than `minAgeMs` are still served, so a refresh button
  // cannot be used to hammer the GA4 quota.
  forceRefresh?: boolean;
  minAgeMs?: number;
}

export class ReportCache {
  private entries = new Map<string, Entry<unknown>>();
  private inFlight = new Map<string, Promise<unknown>>();

  private readonly maxEntries: number;
  // How long an expired entry may still rescue a failed request.
  private readonly maxStaleMs: number;
  private readonly now: () => number;

  constructor(
    maxEntries = 300,
    maxStaleMs = 6 * 60 * 60 * 1000,
    now: () => number = Date.now,
  ) {
    this.maxEntries = maxEntries;
    this.maxStaleMs = maxStaleMs;
    this.now = now;
  }

  async get<T>(
    key: string,
    load: () => Promise<T>,
    options: CacheOptions,
    // Error -> user-facing reason when an expired entry is served instead.
    describeError: (error: unknown) => string = () => "Google Analytics failed",
  ): Promise<CacheResult<T>> {
    const now = this.now();
    const entry = this.entries.get(key) as Entry<T> | undefined;
    const minAge = options.minAgeMs ?? 0;
    const skipFresh = options.forceRefresh && entry && now - entry.storedAt >= minAge;
    if (entry && entry.expiresAt > now && !skipFresh) {
      return { value: entry.value, stale: false, storedAt: entry.storedAt };
    }

    let pending = this.inFlight.get(key) as Promise<T> | undefined;
    if (!pending) {
      pending = load().then((value) => {
        this.set(key, value, options.ttlMs);
        return value;
      });
      this.inFlight.set(key, pending);
      const clear = () => this.inFlight.delete(key);
      pending.then(clear, clear);
    }

    try {
      const value = await pending;
      return { value, stale: false, storedAt: this.now() };
    } catch (error) {
      if (entry && now - entry.storedAt <= this.maxStaleMs) {
        return {
          value: entry.value,
          stale: true,
          staleReason: describeError(error),
          storedAt: entry.storedAt,
        };
      }
      throw error;
    }
  }

  private set(key: string, value: unknown, ttlMs: number) {
    const now = this.now();
    this.entries.delete(key);
    this.entries.set(key, { value, storedAt: now, expiresAt: now + ttlMs });
    // Map keeps insertion order: the first key is the oldest.
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  clear() {
    this.entries.clear();
    this.inFlight.clear();
  }
}
