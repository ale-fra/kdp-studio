import { mazeSettingsSchema, type MazeSettings } from './settings';

export type MazeDraft = {
  title: string; source: string; sourceName: string; bookId: string;
  sourceCandidateId: string | null; settings: MazeSettings;
  suggestedObject?: string; suggestedObjectApplied?: boolean;
  mazeId?: string; latestVersion?: number; loadedVersion?: number; dirty: boolean;
};

function openDrafts(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('kdp-maze-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function loadMazeDraft(): Promise<MazeDraft | null> {
  const db = await openDrafts();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('drafts').objectStore('drafts').get('current');
      request.onsuccess = () => {
        const value = request.result as MazeDraft | undefined;
        resolve(value && typeof value.source === 'string' && typeof value.title === 'string' && mazeSettingsSchema.safeParse(value.settings).success ? value : null);
      };
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}
export async function persistMazeDraft(draft: MazeDraft): Promise<void> {
  const db = await openDrafts();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('drafts', 'readwrite');
      tx.objectStore('drafts').put(draft, 'current');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
