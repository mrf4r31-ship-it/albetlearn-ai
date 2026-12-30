const DB_NAME = "AlbetLearnVrmStorage";
const STORE_NAME = "models";
const CUSTOM_KEY = "custom_makima_vrm";

export interface StoredVrmRecord {
  id: string;
  fileName: string;
  sizeBytes: number;
  savedAt: number;
  buffer: ArrayBuffer;
}

export interface StoredVrmMeta {
  fileName: string;
  sizeBytes: number;
  savedAt: number;
}

function openVrmDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB tidak tersedia di browser ini."));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Gagal membuka IndexedDB VRM."));
  });
}

export async function saveCustomVrmModel(file: File): Promise<StoredVrmMeta> {
  if (!file.name.toLowerCase().endsWith(".vrm")) {
    throw new Error("File harus berformat .vrm (VRM 0.x atau VRM 1.0).");
  }
  if (file.size > 60 * 1024 * 1024) {
    throw new Error("Ukuran model .vrm maksimal 60 MB agar tetap ringan di browser.");
  }
  const buffer = await file.arrayBuffer();
  const db = await openVrmDb();
  const record: StoredVrmRecord = {
    id: CUSTOM_KEY,
    fileName: file.name,
    sizeBytes: file.size,
    savedAt: Date.now(),
    buffer,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Gagal menyimpan model .vrm."));
  });
  db.close();
  return {
    fileName: record.fileName,
    sizeBytes: record.sizeBytes,
    savedAt: record.savedAt,
  };
}

export async function loadCustomVrmModel(): Promise<StoredVrmRecord | null> {
  try {
    const db = await openVrmDb();
    const record = await new Promise<StoredVrmRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(CUSTOM_KEY);
      req.onsuccess = () => resolve((req.result as StoredVrmRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function clearCustomVrmModel(): Promise<void> {
  try {
    const db = await openVrmDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(CUSTOM_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage error
  }
}
