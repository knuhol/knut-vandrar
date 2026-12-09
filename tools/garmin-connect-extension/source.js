import { collectActivities, dateRange, referenceSummary, summaryText } from "./activities.js";

export const garminOrigin = "https://connect.garmin.com";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs once per user-authorised request in the Connect tab. Only activity data
// or export bytes cross the extension boundary.
export async function garminPageRequest(operation, parameters) {
  if (location.origin !== "https://connect.garmin.com")
    return { error: "Open Garmin Connect and sign in first." };
  const token = document.querySelector('meta[name="csrf-token"]')?.content;
  if (!token) return { error: "Sign in to Garmin Connect or refresh the signed-in tab." };

  const listing = operation === "list";
  const path = listing
    ? "/activitylist-service/activities/search/activities?" + new URLSearchParams(parameters)
    : "/download-service/export/gpx/activity/" + parameters.id;
  try {
    const response = await fetch("/gc-api" + path, {
      credentials: "same-origin",
      headers: { "connect-csrf-token": token, Accept: listing ? "application/json" : "*/*" },
      signal: AbortSignal.timeout(22000),
    });
    if ([401, 403].includes(response.status) || new URL(response.url).origin !== location.origin)
      return { error: "The Garmin Connect session is unavailable. Refresh or sign in again." };
    if (response.status === 429)
      return { error: "Garmin is limiting requests. Wait before retrying.", stop: true };
    if (!response.ok) return { error: `Garmin returned HTTP ${response.status}.` };
    if (listing) {
      const activities = await response.json();
      return { activities: Array.isArray(activities) ? activities.map((activity) => ({
        activityId: activity.activityId,
        activityType: { typeKey: activity.activityType?.typeKey },
        activityName: activity.activityName,
        startTimeLocal: activity.startTimeLocal,
        distance: activity.distance,
        elevationGain: activity.elevationGain,
        elevationLoss: activity.elevationLoss,
      })) : null };
    }
    const blob = await response.blob();
    if (blob.size > 25_000_000) return { error: "The GPX file is too large to export." };
    const source = new Uint8Array(await blob.arrayBuffer());
    return { bytes: source.toBase64() };
  } catch {
    return { error: "The Garmin request failed. Check the connection and signed-in tab." };
  }
}

async function request(tabId, operation, parameters) {
  let response;
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId }, func: garminPageRequest, args: [operation, parameters],
    });
    response = frame?.result;
  } catch {
    throw new Error("Open an existing Garmin Connect session and invoke the extension from that tab.");
  }
  if (!response || response.error) {
    const error = new Error(response?.error ?? "The Garmin Connect tab is no longer available.");
    error.stop = response?.stop ?? false;
    throw error;
  }
  return response;
}

export const garmin = {
  source: "garmin",
  interval: 3000,
  async preview(tabId, input) {
    const range = dateRange(input.from, input.to);
    const items = await collectActivities(range, async (parameters) => {
      const { activities } = await request(tabId, "list", parameters);
      return activities;
    }, sleep);
    return { range, items, basename: `Garmin hikes ${range.from} to ${range.to}` };
  },
  async fetch(tabId, item) {
    const { bytes } = await request(tabId, "gpx", { id: item.id });
    return { blob: new Blob([Uint8Array.fromBase64(bytes)], { type: "application/gpx+xml" }), gpx: "track" };
  },
  metadata(format, job) {
    const summary = referenceSummary(job.review, job.items, job.results);
    return format === "txt" ? summaryText(summary) : JSON.stringify(summary, null, 2) + "\n";
  },
};
