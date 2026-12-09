import { fileStore } from "./local-files.js";

const urls = new Map();

async function action({ command, key, requireTrack }) {
  if (command === "release") {
    URL.revokeObjectURL(urls.get(key));
    urls.delete(key);
    return {};
  }
  const blob = await fileStore.read(key);
  if (!blob) throw new Error("Export data is unavailable. Retry the file.");
  if (command === "validate-gpx") {
    const xml = new DOMParser().parseFromString(await blob.text(), "application/xml");
    if (xml.querySelector("parsererror") || xml.documentElement.localName !== "gpx")
      throw new Error("The source did not return valid GPX.");
    if (requireTrack && !xml.getElementsByTagNameNS("*", "trkpt").length)
      throw new Error("The GPX file contains no trackpoints.");
    return {};
  }
  const url = URL.createObjectURL(blob);
  urls.set(key, url);
  return { url };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message.target !== "offscreen") return;
  action(message).then(respond, (error) => respond({ error: error.message }));
  return true;
});
