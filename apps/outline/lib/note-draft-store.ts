import type { SavePatch } from "./notes-view.ts";

export type DraftOwner = { ownerId: string; receipt: string };

export type NoteDraft = {
  ownerId: string;
  noteId: string;
  baseRevision: number;
  writerId: string;
  version: string;
  updatedAt: number;
  patch: SavePatch;
  title: string;
  body: string;
};

const draftKey = (draft: NoteDraft) => [draft.ownerId, draft.noteId, draft.baseRevision, draft.writerId];

function resultOf<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createNoteDraftStore() {
  let connection: Promise<IDBDatabase> | undefined;

  function open() {
    connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("openoutline-drafts", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        const drafts = db.createObjectStore("drafts", {
          keyPath: ["ownerId", "noteId", "baseRevision", "writerId"],
        });
        drafts.createIndex("note", ["ownerId", "noteId"]);
        drafts.createIndex("owner", "ownerId");
        db.createObjectStore("owners", { keyPath: "ownerId" });
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Local draft storage is blocked."));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = undefined;
        };
        resolve(db);
      };
    }).catch((error) => {
      connection = undefined;
      throw error;
    });
    return connection;
  }

  async function write(apply: (drafts: IDBObjectStore, owners: IDBObjectStore) => void) {
    const db = await open();
    const tx = db.transaction(["drafts", "owners"], "readwrite");
    return new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Could not write local drafts."));
      try {
        apply(tx.objectStore("drafts"), tx.objectStore("owners"));
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }

  return {
    async readNote(ownerId: string, noteId: string): Promise<NoteDraft | undefined> {
      const db = await open();
      const drafts: NoteDraft[] = await resultOf(db.transaction("drafts").objectStore("drafts")
        .index("note").getAll([ownerId, noteId]));
      return drafts.sort((a, b) => b.updatedAt - a.updatedAt || b.version.localeCompare(a.version))[0];
    },

    async listOwners(): Promise<DraftOwner[]> {
      const db = await open();
      return resultOf(db.transaction("owners").objectStore("owners").getAll());
    },

    // Update the revision key and retire the old record in the same transaction.
    // Another tab may have recovered that record. Its newer draft must survive.
    replace(owner: DraftOwner, previous: NoteDraft | undefined, next: NoteDraft | undefined) {
      return write((drafts, owners) => {
        if (previous) {
          const key = draftKey(previous);
          const request = drafts.get(key);
          request.onsuccess = () => {
            if (request.result?.version === previous.version) drafts.delete(key);
            // Put after the version check in case the revision key stays the same.
            if (next) drafts.put(next);
          };
        } else if (next) {
          drafts.put(next);
        }
        if (next) owners.put(owner);
      });
    },

    removeOwners(ownerIds: string[]) {
      return write((drafts, owners) => {
        for (const ownerId of ownerIds) {
          owners.delete(ownerId);
          const request = drafts.index("owner").openCursor(IDBKeyRange.only(ownerId));
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            cursor.delete();
            cursor.continue();
          };
        }
      });
    },
  };
}

export function unacknowledgedPatch(patch: SavePatch, sent: SavePatch): SavePatch {
  const remaining = { ...patch };
  if (remaining.title === sent.title) delete remaining.title;
  if (remaining.body === sent.body) delete remaining.body;
  if (remaining.color === sent.color) delete remaining.color;
  return remaining;
}
