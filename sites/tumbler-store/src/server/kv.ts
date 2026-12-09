// Order storage. Production uses Netlify Blobs (built into Netlify, free tier,
// no extra account or secret). Tests and the local server use the in-memory store.
// Chosen over Supabase for the MVP because it needs nothing beyond the Netlify site;
// the interface is small so Supabase can replace it later without touching handlers.
import { getStore } from '@netlify/blobs';

export interface KV {
  getJSON<T>(key: string): Promise<T | null>;
  /** onlyIfNew: write only if the key does not exist; returns modified=false otherwise. */
  setJSON(key: string, value: unknown, opts?: { onlyIfNew?: boolean }): Promise<{ modified: boolean }>;
  delete(key: string): Promise<void>;
}

export function createMemoryKV(): KV & { dump(): Record<string, unknown> } {
  const data = new Map<string, string>();
  return {
    async getJSON<T>(key: string) {
      const v = data.get(key);
      return v === undefined ? null : (JSON.parse(v) as T);
    },
    async setJSON(key, value, opts) {
      if (opts?.onlyIfNew && data.has(key)) return { modified: false };
      data.set(key, JSON.stringify(value));
      return { modified: true };
    },
    async delete(key) {
      data.delete(key);
    },
    dump() {
      return Object.fromEntries([...data].map(([k, v]) => [k, JSON.parse(v)]));
    },
  };
}

export function createBlobsKV(name = 'orders'): KV {
  const store = getStore({ name, consistency: 'strong' });
  return {
    async getJSON<T>(key: string) {
      return ((await store.get(key, { type: 'json' })) as T | null) ?? null;
    },
    async setJSON(key, value, opts) {
      const r = await store.setJSON(key, value, opts?.onlyIfNew ? { onlyIfNew: true } : undefined);
      return { modified: r.modified };
    },
    async delete(key) {
      await store.delete(key);
    },
  };
}
