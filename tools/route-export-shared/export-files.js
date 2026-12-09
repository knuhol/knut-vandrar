const encoder = new TextEncoder();
const unsafe = /\s*(?:[<>:"/\\|?*\p{Cc}]\s*)+/gu;
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function safeBasename(value) {
  let name = String(value).normalize("NFC").replace(unsafe, " ").trim();
  name = name.replace(/^[. ]+|[. ]+$/g, "");
  if (reserved.test(name)) name = "_" + name;

  // Keep the byte length below filesystem limits, with room for a suffix.
  const characters = [];
  let size = 0;
  for (const character of name) {
    size += encoder.encode(character).length;
    if (size > 190) break;
    characters.push(character);
  }
  return characters.join("").replace(/[. ]+$/g, "");
}

export function archiveBasename(value) {
  return safeBasename(String(value).trim().replace(/\.zip$/i, ""));
}

export function splitFilename(filename) {
  const offset = filename.lastIndexOf(".");
  return offset > 0
    ? [filename.slice(0, offset), filename.slice(offset)]
    : [filename, ""];
}

export function archiveMember(filename, position, count) {
  const [base, extension] = splitFilename(filename);
  const number = String(position + 1).padStart(Math.max(3, String(count).length), "0");
  return `${number}_${safeBasename(base) || "route"}${extension.toLowerCase()}`;
}

export function suffixName(filename, suffix) {
  if (!suffix) return filename;
  const [base, extension] = splitFilename(filename);
  return `${base} (${suffix})${extension}`;
}

export function exportMode(preference, count) {
  return preference ?? (count > 1 ? "zip" : "individual");
}

export function jsonPlacement(mode, zipMetadata) {
  return mode === "zip" && zipMetadata ? "archive" : "separate";
}

export function metricTotals(items, keys) {
  return Object.fromEntries(keys.map((key) => {
    let count = 0;
    let sum = 0;
    for (const item of items) {
      const value = item.metrics[key];
      if (!Number.isFinite(value)) continue;
      count++;
      sum += value;
    }
    return [key, { value: count ? sum : null, missing: items.length - count }];
  }));
}
