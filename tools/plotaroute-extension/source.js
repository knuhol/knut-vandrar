import { execute, navigate, waitFor } from "./background.js";
import { collectionPageTask } from "./collection-page.js";
import { routePageTask } from "./page.js";
import { collectionAddress, manifestFor, routeIdentifier } from "./protocol.js";
import { downloadSettings } from "./settings.js";
import { safeBasename } from "./shared/export-files.js";
import { compatibleFields, parseSourceMetric, sourceReports } from "./source-metrics.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PLOTAROUTE_ORIGIN = "https://www.plotaroute.com";
const ENDPOINT = "https://download.plotaroute.com/route";
const friendlyErrors = {
  viewerUnavailable: "The route viewer is unavailable. Open the route and wait for its map to finish loading.",
  routeNotReady: "The Plotaroute route or collection did not finish loading.",
  downloadUnavailable: "Plotaroute did not expose its download controls. Open the route and check for a site access prompt.",
  sourceExportBlocked: "Plotaroute did not submit the export form. Check the route for sign-in, a site prompt or a download limit.",
  settingsUnavailable: "Plotaroute could not apply the selected download settings.",
  collectionChanged: "The collection changed since the review. Fetch a fresh review.",
  navigationTimeout: "Plotaroute could not open the selected route. Check the source tab and retry.",
  invalidCollection: "Enter a valid Plotaroute collection ID or URL.",
  openRoute: "Open the Plotaroute route you want to download.",
};

function draftError(error) {
  return new Error(friendlyErrors[error.message] || error.message);
}

async function collectionSnapshot(tabId, address) {
  await navigate(tabId, address.url);
  return waitFor(() => execute(tabId, "list", collectionPageTask));
}

async function routeUrl(tabId) {
  for (let attempt = 0; attempt < 75; attempt++) {
    const { url } = await chrome.tabs.get(tabId);
    if (/^https:\/\/www\.plotaroute\.com\/route\/[1-9]\d*\/?$/.test(url)) return url;
    await sleep(300);
  }
  throw new Error("navigationTimeout");
}

async function selectCollectionRoute(tabId, review, item) {
  const current = await collectionSnapshot(tabId, review);
  if (JSON.stringify(current.names) !== JSON.stringify(review.names))
    throw new Error("collectionChanged");
  await execute(tabId, "select", collectionPageTask, [item.order, item.sourceName]);
  await waitFor(() => execute(tabId, "details", collectionPageTask, [item.order, item.sourceName]));
  await execute(tabId, "follow", collectionPageTask, [item.order, item.sourceName]);
  return routeUrl(tabId);
}

async function selectedRoute(tabId, review, item) {
  const url = item.url ?? (review.direct ? review.url : await selectCollectionRoute(tabId, review, item));
  await navigate(tabId, url);
  return routeIdentifier(url);
}

async function describeItem(tabId, review, item) {
  try {
    const url = review.direct ? review.url : await selectCollectionRoute(tabId, review, item);
    const sourceId = routeIdentifier(url);
    const { name, metadata } = await waitFor(() => execute(tabId, "describe"));
    if (name !== item.name && !review.direct) throw new Error("collectionChanged");
    const reports = sourceReports(metadata);
    const metrics = Object.fromEntries(Object.entries(reports).map(([key, report]) => [key, report.value]));
    metrics.distance ??= item.tableDistance ?? null;
    const fields = compatibleFields({ ...metadata, RouteName: item.sourceName ?? metadata.RouteName ?? name }, reports);
    return {
      ...item, url, name, reports, metrics, sourceId, fields,
      filename: `${safeBasename(name) || sourceId}.${review.format.toLowerCase()}`,
      metadataIssue: Object.values(reports).some(({ status }) => status === "unreadable")
        ? "Plotaroute returned a measurement this extension could not read." : null,
    };
  } catch (error) {
    if (error.message === "collectionChanged") throw error;
    return { ...item, reports: sourceReports({}, true), metadataIssue: draftError(error).message };
  }
}

export function responseFilename(disposition, fallback, format) {
  const utf8 = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(disposition);
  let name = (plain?.[1] ?? plain?.[2])?.trim();
  try {
    if (utf8) name = decodeURIComponent(utf8.trim());
    else if (name && /^[\x00-\xff]+$/.test(name)) {
      // Some HTTP servers send UTF-8 bytes in the legacy byte-valued parameter.
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(name, (character) => character.charCodeAt(0)));
      const [expected] = fallback.split(/(?=\.[^.]+$)/u);
      if (decoded.normalize("NFC").startsWith(expected)) name = decoded;
    }
  } catch { /* retain the plain filename */ }
  const extension = "." + format.toLowerCase();
  if (!name?.toLowerCase().endsWith(extension)) return fallback;
  return (safeBasename(name.slice(0, -extension.length)) || safeBasename(fallback.slice(0, -extension.length))) + extension;
}

export const plotaroute = {
  source: "plotaroute",
  zipMetadata: true,
  pause: true,
  resumeAfterRestart: true,
  metadataKinds: ["json"],
  async preview(tabId, input, previous) {
    try {
      const url = new URL((await chrome.tabs.get(tabId)).url);
      if (url.origin !== PLOTAROUTE_ORIGIN)
        throw new Error("Open a www.plotaroute.com route or collection to continue.");
      const settings = previous?.settings ?? downloadSettings(input.settings);
      const format = settings.format;
      if (input.direct || previous?.direct) {
        const route = previous?.url ?? url.href;
        const id = routeIdentifier(route);
        await navigate(tabId, route);
        const { name } = await waitFor(() => execute(tabId, "ready"));
        const review = { id, url: route, direct: true, settings, format, title: name, basename: safeBasename(name) || `plotaroute-${id}` };
        const item = await describeItem(tabId, review, {
          id, order: 0, name, metrics: { distance: null, ascent: null, descent: null },
          filename: `${review.basename}.${format.toLowerCase()}`,
        });
        return { ...review, items: [item] };
      }
      const address = previous ? { id: previous.id, url: previous.url } : collectionAddress(input.collection);
      const { names, lengths, units, title, combined } = await collectionSnapshot(tabId, address);
      if (previous && JSON.stringify(names) !== JSON.stringify(previous.names)) throw new Error("collectionChanged");
      const review = {
        ...address, title, names, settings, format, collectionReports: sourceReports(combined ?? {}),
        basename: safeBasename(title) || `plotaroute-${address.id}`,
      };
      const items = [];
      for (const [index, sourceName] of names.entries()) {
        const existing = previous?.items[index];
        if (existing && !existing.metadataIssue) {
          items.push(existing);
          continue;
        }
        const name = sourceName.replace(/\s*[←→]\s*$/, "").trim();
        const tableDistance = parseSourceMetric(lengths?.[index], "distance", units).value;
        const item = existing ?? {
          id: String(index), order: index, name, sourceName, tableDistance,
          metrics: { distance: tableDistance, ascent: null, descent: null },
          filename: `${safeBasename(name) || `route-${index + 1}`}.${format.toLowerCase()}`,
        };
        items.push(await describeItem(tabId, review, item));
      }
      await navigate(tabId, review.url);
      return { ...review, items };
    } catch (error) {
      throw draftError(error);
    }
  },
  async verify(tabId, review) {
    if (review.direct) return;
    const current = await collectionSnapshot(tabId, review);
    if (JSON.stringify(current.names) !== JSON.stringify(review.names))
      throw draftError(new Error("collectionChanged"));
  },
  async fetch(tabId, item, job) {
    try {
      const sourceId = await selectedRoute(tabId, job.review, item);
      await waitFor(() => execute(tabId, "ready"));
      await execute(tabId, "open");
      await waitFor(() => execute(tabId, "configure", routePageTask, [job.review.settings]));
      const { body, metadata } = await execute(tabId, "capture", routePageTask, [job.review.settings]);
      const response = await globalThis.fetch(ENDPOINT, {
        method: "POST",
        credentials: "include",
        redirect: "error",
        body: new URLSearchParams(body),
        signal: AbortSignal.timeout(22000),
      });
      if ([401, 403, 429].includes(response.status))
        throw new Error("Plotaroute blocked the download. Check the source tab and any usage limits before retrying.");
      if (!response.ok) throw new Error(`Plotaroute returned HTTP ${response.status}.`);
      const disposition = response.headers.get("content-disposition") ?? "";
      const blob = await response.blob();
      if (!blob.size || /(?:text\/html|application\/json)/i.test(blob.type))
        throw new Error("Plotaroute returned a page instead of the selected file. Check the source tab.");
      const filename = responseFilename(disposition, item.filename, job.review.format);
      const replacement = item.metadataIssue || !item.fields ? sourceReports(metadata) : null;
      const fields = replacement
        ? compatibleFields({ ...metadata, RouteName: item.sourceName ?? metadata.RouteName }, replacement) : item.fields;
      const metadataIssue = replacement ? Object.values(replacement).some(({ status }) => status === "unreadable") : false;
      return {
        blob, filename, gpx: job.review.format === "GPX" ? job.review.settings.type.toLowerCase() : undefined,
        metadata: { sourceId, sourceOrder: item.order, fields, metadataIssue },
      };
    } catch (error) {
      throw draftError(error);
    }
  },
  metadata(_kind, { review, items, results, archive }) {
    const records = items.flatMap((item) => {
      const result = results?.[item.id];
      if (results && !result?.saved && !archive) return [];
      const source = result?.source;
      if (archive ? item.metadataIssue : (source?.metadataIssue ?? item.metadataIssue))
        throw new Error("Plotaroute metadata is incomplete. Retry the source metadata before exporting JSON.");
      const sourceId = source?.sourceId ?? item.sourceId;
      const fields = source?.fields ?? item.fields;
      if (!sourceId || !fields?.RouteName)
        throw new Error("Plotaroute did not provide a route ID and name for this selection.");
      return [{ source_id: sourceId, source_order: item.order, filename: archive ? result.member : result?.filename ?? item.filename, metadata: fields }];
    });
    if (!records.length) throw new Error("Select at least one route before exporting JSON.");
    const { id, url, title, names, direct } = review;
    if (direct) return JSON.stringify(records[0], null, 2) + "\n";
    // A KV-55 bundle needs one file per listed stage. A selection keeps
    // the original order while indexing only the stages in this archive.
    const included = archive ? records.map((record, index) => ({ ...record, source_order: index })) : records;
    const membership = archive ? records.map((record) => names[record.source_order]) : names;
    return JSON.stringify(manifestFor({ id, url, title, names: membership, routes: included }), null, 2) + "\n";
  },
};
