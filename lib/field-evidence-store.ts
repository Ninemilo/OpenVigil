export type FieldEvidenceKey = [subject: string, workOrderId: string, taskId: string];

export interface FieldEvidenceInput {
  readonly measurement: Readonly<Record<string, unknown>>;
  readonly result: string;
  readonly file: Blob | null;
  readonly originalByteLength?: number;
  readonly fileName: string;
  readonly contentType: string;
  readonly digest: string;
}

export interface FieldEvidenceEntry {
  readonly key: FieldEvidenceKey;
  readonly schemaVersion: string;
  readonly revision: number;
  readonly input?: FieldEvidenceInput;
  readonly command?: {
    readonly uploadKey: string;
    readonly completeKey: string;
    readonly artifactUri: string | null;
  };
  readonly receipt?: { readonly digest: string } | { readonly conflict: true };
  readonly issue?: { readonly message: string; readonly blocked: boolean };
  readonly lease?: { readonly owner: string; readonly expiresAt: number };
}

const databaseName = "openvigil-field-evidence";
const storeName = "field-tasks";
const originalsStoreName = "field-task-originals";

interface StoredFieldOriginal {
  readonly key: FieldEvidenceKey;
  readonly digest: string;
  readonly bytes: ArrayBuffer;
}

interface LegacyFieldOriginal {
  readonly revision: number | undefined;
  readonly digest: string;
  readonly file: Blob;
}

type PreparedFieldOriginal = LegacyFieldOriginal & ({ bytes: ArrayBuffer } | { error: unknown });
type FieldEvidenceChange = (
  entry: FieldEvidenceEntry | undefined,
) => FieldEvidenceEntry | null | undefined;

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function openDatabase(onBlocked?: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2);
    request.onblocked = onBlocked ?? null;
    request.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) request.result.createObjectStore(storeName, { keyPath: "key" });
      request.result.createObjectStore(originalsStoreName, { keyPath: "key" });
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () =>
      reject(request.error ?? new Error("Cannot open the field draft database."));
  });
}

export async function loadFieldEvidence(
  subject: string,
  workOrderId: string,
  onBlocked?: () => void,
) {
  const database = await openDatabase(onBlocked);
  try {
    return await new Promise<FieldEvidenceEntry[]>((resolve, reject) => {
      const store = database.transaction(storeName).objectStore(storeName);
      const range = IDBKeyRange.bound([subject, workOrderId], [subject, workOrderId, []]);
      const request = store.getAll(range);
      request.onsuccess = () => resolve(request.result as FieldEvidenceEntry[]);
      request.onerror = () => reject(request.error ?? new Error("Cannot read field drafts."));
    });
  } finally {
    database.close();
  }
}

export function hasFieldOriginal(input: FieldEvidenceInput | undefined): boolean {
  return Boolean(input?.file || input?.originalByteLength !== undefined);
}

export async function readFieldOriginal(key: FieldEvidenceKey, input: FieldEvidenceInput) {
  if (input.originalByteLength === undefined) return input.file;
  const database = await openDatabase();
  try {
    const original = await new Promise<StoredFieldOriginal | undefined>((resolve, reject) => {
      const store = database.transaction(originalsStoreName).objectStore(originalsStoreName);
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result as StoredFieldOriginal | undefined);
      request.onerror = () => reject(request.error ?? new Error("Cannot read the field original."));
    });
    if (
      original?.digest !== input.digest ||
      !(original.bytes instanceof ArrayBuffer) ||
      original.bytes.byteLength !== input.originalByteLength
    ) {
      throw new Error("现场原件与本机草稿记录不匹配。");
    }
    return new Blob([original.bytes], { type: input.contentType });
  } finally {
    database.close();
  }
}

function writeFieldEvidence(
  database: IDBDatabase,
  key: FieldEvidenceKey,
  change: FieldEvidenceChange,
  original: ArrayBuffer | undefined,
  prepared: PreparedFieldOriginal | undefined,
) {
  return new Promise<{
    next: FieldEvidenceEntry | null | undefined;
    legacy?: LegacyFieldOriginal;
  }>((resolve, reject) => {
    const transaction = database.transaction([storeName, originalsStoreName], "readwrite");
    const store = transaction.objectStore(storeName);
    const originals = transaction.objectStore(originalsStoreName);
    const request = store.get(key);
    let next: FieldEvidenceEntry | null | undefined;
    let legacy: LegacyFieldOriginal | undefined;
    request.onsuccess = () => {
      try {
        const current = request.result as FieldEvidenceEntry | undefined;
        next = change(current);
        if (next === undefined) return;
        let bytes = original;
        if (!bytes && next?.input?.file) {
          const file = next.input.file;
          const { digest } = next.input;
          const revision = current?.revision;
          if (
            !prepared ||
            prepared.revision !== revision ||
            prepared.digest !== digest ||
            prepared.file.size !== file.size
          ) {
            // Materialize the old Blob outside the transaction before rewriting its metadata.
            legacy = { revision, digest, file };
            return;
          }
          if ("error" in prepared) throw prepared.error;
          bytes = prepared.bytes;
          next = {
            ...next,
            input: { ...next.input, file: null, originalByteLength: bytes.byteLength },
          };
        }
        const length = next?.input?.originalByteLength;
        if (bytes) {
          if (!next?.input || length !== bytes.byteLength || length === 0) {
            throw new Error("The field original does not match the draft.");
          }
          originals.put({ key, digest: next.input.digest, bytes } satisfies StoredFieldOriginal);
        } else if (length !== undefined) {
          if (
            length !== current?.input?.originalByteLength ||
            next?.input?.digest !== current.input.digest
          ) {
            throw new Error("The field draft does not have its original bytes.");
          }
        } else if (current?.input?.originalByteLength !== undefined) {
          originals.delete(key);
        }
        if (next === null) store.delete(key);
        else if (next) store.put(next);
      } catch (error) {
        reject(error instanceof Error ? error : new Error("Cannot update the field draft."));
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve({ next, legacy });
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Field draft update was aborted."));
  });
}

export async function changeFieldEvidence(
  key: FieldEvidenceKey,
  change: FieldEvidenceChange,
  original?: ArrayBuffer,
): Promise<FieldEvidenceEntry | null | undefined> {
  const database = await openDatabase();
  try {
    let prepared: PreparedFieldOriginal | undefined;
    for (;;) {
      const { next, legacy } = await writeFieldEvidence(database, key, change, original, prepared);
      if (!legacy) return next;
      try {
        const bytes = await legacy.file.arrayBuffer();
        if (bytes.byteLength !== legacy.file.size || (await sha256Hex(bytes)) !== legacy.digest) {
          throw new Error("现场原件与本机草稿记录不匹配。");
        }
        prepared = { ...legacy, bytes };
      } catch (error) {
        // Another tab may have replaced the legacy row while we were reading its bytes.
        prepared = { ...legacy, error };
      }
    }
  } finally {
    database.close();
  }
}

export function compactFieldEvidenceConflict(key: FieldEvidenceKey, revision: number) {
  return changeFieldEvidence(key, (entry) => {
    if (
      entry?.revision !== revision ||
      !entry.receipt ||
      !("conflict" in entry.receipt) ||
      !entry.input
    ) {
      return undefined;
    }
    return {
      key,
      schemaVersion: entry.schemaVersion,
      revision: revision + 1,
      receipt: entry.receipt,
    };
  });
}
