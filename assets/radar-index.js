function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("viho-industry-radar", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("entities", {keyPath: "id"});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact(mode, work) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("entities", mode);
      const request = work(transaction.objectStore("entities"));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const readIndex = () => transact("readonly", store => store.getAll());
export const saveEntry = entry => transact("readwrite", store => store.put(entry));
export const deleteEntry = id => transact("readwrite", store => store.delete(id));
export const mergeIndex = entries => transact("readwrite", store => {
  for (const entry of entries) {
    const existing = store.get(entry.id);
    existing.onsuccess = () => {
      if (!existing.result || existing.result.updatedAt < entry.updatedAt) store.put(entry);
    };
  }
});
