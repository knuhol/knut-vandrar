import { directoryStore, writeAccess } from "./local-files.js";

const active = new URLSearchParams(location.search).get("job") === "1";
const key = active ? "active" : "preference";
const field = document.getElementById("status");
const choose = document.getElementById("choose");
const allow = document.getElementById("allow");
const defaultButton = document.getElementById("default");
const remembered = await directoryStore.read(key);

async function finish() {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id !== undefined) await chrome.tabs.remove(tab.id);
}

if (!globalThis.showDirectoryPicker) {
  field.textContent = "This browser does not support a destination folder. Use browser downloads.";
  choose.hidden = true;
}

if (remembered && globalThis.showDirectoryPicker) {
  if (await remembered.queryPermission(writeAccess) !== "granted") allow.hidden = false;
  choose.textContent = "Change folder";
}
if (active) choose.hidden = true;

choose.onclick = async () => {
  try {
    const handle = await showDirectoryPicker({ mode: "readwrite" });
    await directoryStore.write(key, handle);
    await finish();
  } catch (error) {
    field.textContent = error.name === "AbortError"
      ? "Folder selection cancelled. Your destination is unchanged."
      : "Folder unavailable. Choose a different folder or use browser downloads.";
  }
};

allow.onclick = async () => {
  try {
    if (await remembered.requestPermission(writeAccess) === "granted") await finish();
    else field.textContent = "Folder access was declined. You can try again or use browser downloads.";
  } catch {
    field.textContent = "Unable to renew folder access. Use browser downloads or choose a folder again.";
  }
};

defaultButton.onclick = async () => {
  if (active) {
    await chrome.runtime.sendMessage({ target: "export-worker", command: "use-default" });
  }
  await directoryStore.remove("preference");
  await finish();
};
