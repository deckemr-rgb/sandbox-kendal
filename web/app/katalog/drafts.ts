import type { Polygon } from "geojson";
import type { SitePatch } from "../kabupaten/site-editor-model";
import type { BuildingPlacement } from "./model";
import type { Allocation } from "./spatial";

export type SpatialReview = {
  status: "available" | "unavailable";
  snapshotId: string | null;
  counts: Record<string, number | null>;
};

export type DraftRevision = {
  draftId: string; version: number; parentVersion: number | null; savedAt: string;
  name: string; placement: BuildingPlacement; templateHash: string; geographyVersion: string | null;
  boundaryDetail: "atlas" | "simplified" | "unavailable";
  review: SpatialReview; allocation: Allocation | null; footprint: Polygon; patch?: SitePatch;
};

const storeName = "revisions";

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("sandbox-kendal-katalog", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, {keyPath: ["draftId", "version"]});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readRevisions() {
  const db = await openDatabase();
  try {
    return await new Promise<DraftRevision[]>((resolve, reject) => {
      const request = db.transaction(storeName).objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result as DraftRevision[]);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveRevision(value: Omit<DraftRevision, "savedAt" | "parentVersion" | "version">, parent: number | null) {
  const db = await openDatabase();
  try {
    return await new Promise<DraftRevision>((resolve, reject) => {
      const transaction = db.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const range = IDBKeyRange.bound([value.draftId, 1], [value.draftId, Number.MAX_SAFE_INTEGER]);
      const previous = store.openKeyCursor(range, "prev");
      const saved = {...value, savedAt: new Date().toISOString(), parentVersion: parent, version: (parent ?? 0) + 1};
      previous.onsuccess = () => {
        const key = previous.result?.key as [string, number] | undefined;
        if ((key?.[1] ?? null) !== parent) {
          reject(new Error("Versi terbaru berubah. Buka versi terakhir sebelum menyimpan kembali."));
          transaction.abort();
          return;
        }
        store.add(saved);
      };
      transaction.oncomplete = () => resolve(saved);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
