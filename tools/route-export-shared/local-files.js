import { suffixName } from "./export-files.js";

const databaseName = "route-export";
const files = "active-files";
const directories = "directories";
let opening;

function openDatabase() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(files);
      request.result.createObjectStore(directories);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

async function transaction(store, mode, perform) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const operation = db.transaction(store, mode);
    const request = perform(operation.objectStore(store));
    operation.oncomplete = () => resolve(request.result);
    operation.onabort = () => reject(operation.error ?? new Error("Local storage operation was interrupted."));
  });
}

export const fileStore = {
  read: (key) => transaction(files, "readonly", (store) => store.get(key)),
  write: (key, blob) => transaction(files, "readwrite", (store) => store.put(blob, key)),
  remove: (key) => transaction(files, "readwrite", (store) => store.delete(key)),
  clear: () => transaction(files, "readwrite", (store) => store.clear()),
};

export const directoryStore = {
  read: (key) => transaction(directories, "readonly", (store) => store.get(key)),
  write: (key, handle) => transaction(directories, "readwrite", (store) => store.put(handle, key)),
  remove: (key) => transaction(directories, "readwrite", (store) => store.delete(key)),
};

export const writeAccess = { mode: "readwrite" };

export async function availableSuffix(directory, names, minimum = 0) {
  const existing = new Set();
  const key = (name) => name.normalize("NFC").toLowerCase();
  for await (const name of directory.keys()) existing.add(key(name));
  let suffix = minimum;
  while (names.some((name) => existing.has(key(suffixName(name, suffix))))) suffix++;
  return suffix;
}

export async function writeInDirectory(directory, filename, blob) {
  if (await directory.queryPermission(writeAccess) !== "granted")
    throw new Error("Folder access expired. Allow access again or use browser downloads.");
  try {
    await directory.getFileHandle(filename);
    throw new Error("A file already uses this name. Retry to keep both files.");
  } catch (error) {
    if (error.name !== "NotFoundError") throw error;
  }
  const file = await directory.getFileHandle(filename, { create: true });
  const stream = await file.createWritable({ mode: "exclusive" });
  try {
    await stream.write(blob);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
  return filename;
}
