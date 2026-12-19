// Tiny wrapper around localStorage for the product phone apps.
//
// Every app keeps ALL of its data under ONE versioned key (for example
// "pcs-reset-v1"), so a buyer's data never leaves their browser and one app
// can never overwrite another's. No network calls, ever.

export interface LocalStore<T> {
  /** Current saved value, or the fallback if nothing valid is saved. */
  read(): T;
  /** Save a whole new value. Returns false if the browser refused (full or blocked). */
  write(value: T): boolean;
  /** Read, change, save. Returns the new value. */
  update(change: (current: T) => T): T;
  /** Forget everything this app saved. */
  clear(): void;
}

export function isStorageAvailable(): boolean {
  try {
    const probe = "__db_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function createLocalStore<T>(key: string, fallback: T): LocalStore<T> {
  if (!/^[a-z0-9-]+-v\d+$/.test(key)) {
    throw new Error(`Storage key "${key}" must look like "name-v1".`);
  }

  const read = (): T => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return structuredClone(fallback);
      return JSON.parse(raw) as T;
    } catch {
      // Corrupt or blocked storage: start fresh rather than crash the app.
      return structuredClone(fallback);
    }
  };

  const write = (value: T): boolean => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };

  return {
    read,
    write,
    update(change) {
      const next = change(read());
      write(next);
      return next;
    },
    clear() {
      try {
        window.localStorage.removeItem(key);
      } catch {
        /* nothing to clear */
      }
    },
  };
}
