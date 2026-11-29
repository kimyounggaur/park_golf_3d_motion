export interface VersionedProgress {
  schemaVersion: number;
  revision: number;
}
export type ProgressTransition<T> = (saved: Readonly<T>) => T | null;
export type WriteResult<T> = { state: T; status: 'saved' | 'unchanged' | 'conflict'; temporary: boolean };
export interface ProgressStore<T> {
  readonly current: T;
  readonly temporary: boolean;
  update(revision: number, change: ProgressTransition<T>): Promise<WriteResult<T>>;
  refresh(): Promise<T>;
}
const DB_NAME = 'first-hole-parkgolf';
const STORAGE = 'progress';
const ACTIVE = 'active';

function connect(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORAGE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('progress database blocked'));
  });
}

function read(db: IDBDatabase): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORAGE, 'readonly');
    const request = transaction.objectStore(STORAGE).get(ACTIVE);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function openProgress<T extends VersionedProgress>(
  initial: () => T,
  validate: (saved: unknown) => saved is T,
): Promise<ProgressStore<T>> {
  let db: IDBDatabase | undefined;
  let current = initial();
  const stateFrom = (raw: unknown): T => {
    if (raw === undefined) return initial();
    if (!validate(raw)) throw new Error('invalid progress schema');
    return raw;
  };
  const close = () => {
    db?.close();
    db = undefined;
  };

  try {
    db = await connect();
    current = stateFrom(await read(db));
    db.onversionchange = close;
  } catch {
    close();
  }

  function apply(
    before: T,
    expect: number,
    change: ProgressTransition<T>,
  ): Pick<WriteResult<T>, 'state' | 'status'> {
    if (before.revision !== expect) return { state: before, status: 'conflict' };
    const next = change(structuredClone(before));
    if (!next) return { state: before, status: 'unchanged' };
    return { state: { ...next, revision: before.revision + 1 }, status: 'saved' };
  }

  async function update(revision: number, change: ProgressTransition<T>): Promise<WriteResult<T>> {
    if (db) {
      try {
        const result = await new Promise<Pick<WriteResult<T>, 'state' | 'status'>>((resolve, reject) => {
          const transaction = db!.transaction(STORAGE, 'readwrite');
          const records = transaction.objectStore(STORAGE);
          const request = records.get(ACTIVE);
          let result: Pick<WriteResult<T>, 'state' | 'status'>;
          let transitionError: unknown;
          request.onsuccess = () => {
            try {
              result = apply(stateFrom(request.result), revision, change);
              if (result.status === 'saved') records.put(result.state, ACTIVE);
            } catch (error) {
              transitionError = error;
              transaction.abort();
            }
          };
          transaction.oncomplete = () => resolve(result);
          transaction.onabort = () => reject(transitionError ?? transaction.error);
        });
        current = result.state;
        return { ...result, temporary: false };
      } catch {
        close();
      }
    }
    const result = apply(current, revision, change);
    current = result.state;
    return { ...result, temporary: true };
  }

  return {
    get current() { return current; },
    get temporary() { return !db; },
    update,
    async refresh() {
      if (db) {
        try {
          current = stateFrom(await read(db));
        } catch {
          close();
        }
      }
      return current;
    },
  };
}
