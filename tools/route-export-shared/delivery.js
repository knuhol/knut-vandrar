import { availableSuffix, directoryStore, fileStore, writeAccess, writeInDirectory } from "./local-files.js";
import { suffixName } from "./export-files.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const OFFSCREEN_PATH = "shared/offscreen.html";

export function filenameOnly(path) {
  return path.split(/[\\/]/).at(-1);
}

async function offscreen(command, key, requireTrack) {
  const page = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [page],
  });
  if (!contexts.length) await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH, reasons: ["BLOBS"],
    justification: "Validate GPX XML and create local download URLs for original files and ZIP archives.",
  });
  const result = await chrome.runtime.sendMessage({ target: "offscreen", command, key, requireTrack });
  if (result?.error) throw new Error(result.error);
  return result;
}

export async function validateGpx(key, requireTrack) {
  await offscreen("validate-gpx", key, requireTrack);
}

export async function closeDelivery() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (contexts.length) await chrome.offscreen.closeDocument();
}

export async function jobDirectory(job) {
  if (!job.destination) return null;
  const directory = await directoryStore.read(job.directoryKey ?? "active");
  if (!directory || await directory.queryPermission(writeAccess) !== "granted")
    throw new Error("Folder access expired. Allow access again or choose browser downloads.");
  return directory;
}

export async function saveFile(job, key, filename, signal, reservedNames = [filename], started) {
  signal?.throwIfAborted();
  const directory = await jobDirectory(job);
  if (directory) {
    const suffix = await availableSuffix(directory, reservedNames);
    const actual = suffixName(filename, suffix);
    const blob = await fileStore.read(key);
    if (!blob) throw new Error("Export data is unavailable. Retry the file.");
    signal?.throwIfAborted();
    return { filename: await writeInDirectory(directory, actual, blob), suffix };
  }
  const { url } = await offscreen("create-url", key);
  let id;
  try {
    signal?.throwIfAborted();
    id = await chrome.downloads.download({ url, filename, saveAs: false, conflictAction: "uniquify" });
    await started?.(id);
    const deadline = Date.now() + 120000;
    while (true) {
      const [item] = await chrome.downloads.search({ id });
      if (item?.state === "complete") return { filename: filenameOnly(item.filename), downloadId: id };
      if (item?.state === "interrupted") throw new Error("The browser interrupted the download.");
      if (signal?.aborted || Date.now() >= deadline) {
        await chrome.downloads.cancel(id);
        const [final] = await chrome.downloads.search({ id });
        if (final?.state === "complete") return { filename: filenameOnly(final.filename), downloadId: id };
        signal?.throwIfAborted();
        throw new Error("The browser did not complete the download in time.");
      }
      await sleep(350);
    }
  } finally {
    await offscreen("release", key).catch(() => {});
  }
}
