// B4 shim: a small IndexedDB-backed PrivateStateProvider (midnight-js 6 interface subset that the contracts package
// uses: forContract().get/set/remove/clear, signing keys). Values are stored by structured clone (Uint8Array, bigint
// survive). NOT encrypted — a test stand-in for level-private-state-provider, which is Node-oriented (see B4 log).
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });

export function idbPrivateStateProvider(dbName: string) {
  let dbp: Promise<IDBDatabase> | undefined;
  const db = () => (dbp ??= new Promise((ok, bad) => {
    const o = indexedDB.open(dbName, 1);
    o.onupgradeneeded = () => { o.result.createObjectStore('ps'); o.result.createObjectStore('sk'); };
    o.onsuccess = () => ok(o.result); o.onerror = () => bad(o.error);
  }));
  const tx = async (store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<any>) => {
    const t = (await db()).transaction(store, mode); const r = await req(f(t.objectStore(store)));
    if (mode === 'readwrite') await new Promise<void>((ok, bad) => { t.oncomplete = () => ok(); t.onerror = () => bad(t.error); t.onabort = () => bad(t.error); });
    return r;
  };
  const key = (a: string, id: string) => `${a.toLowerCase()}/${id}`;
  return {
    forContract(address: string) {
      return {
        get: async (id: string) => (await tx('ps', 'readonly', (s) => s.get(key(address, id)))) ?? null,
        set: async (id: string, v: unknown) => { await tx('ps', 'readwrite', (s) => s.put(v, key(address, id))); },
        remove: async (id: string) => { await tx('ps', 'readwrite', (s) => s.delete(key(address, id))); },
        clear: async () => { await tx('ps', 'readwrite', (s) => s.delete(IDBKeyRange.bound(address.toLowerCase() + '/', address.toLowerCase() + '/\uffff'))); },
        exportPrivateStates: async () => { throw new Error('not in test shim'); },
        importPrivateStates: async () => { throw new Error('not in test shim'); },
      };
    },
    clearAll: async () => { await tx('ps', 'readwrite', (s) => s.clear()); },
    setSigningKey: async (a: string, k: unknown) => { await tx('sk', 'readwrite', (s) => s.put(k, a.toLowerCase())); },
    getSigningKey: async (a: string) => (await tx('sk', 'readonly', (s) => s.get(a.toLowerCase()))) ?? null,
    removeSigningKey: async (a: string) => { await tx('sk', 'readwrite', (s) => s.delete(a.toLowerCase())); },
    clearSigningKeys: async () => { await tx('sk', 'readwrite', (s) => s.clear()); },
    exportSigningKeys: async () => { throw new Error('not in test shim'); },
    importSigningKeys: async () => { throw new Error('not in test shim'); },
  };
}
