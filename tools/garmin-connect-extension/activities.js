import { metricTotals } from "./shared/export-files.js";

export const metrics = ["distance", "ascent", "descent"];

function isoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value) ? date : null;
}

export function dateRange(from, to) {
  const end = isoDate(to);
  if (!isoDate(from) || !end || from > to)
    throw new Error("Enter a valid start and end date. The end date must be on or after the start date.");
  end.setUTCDate(end.getUTCDate() + 1);
  const endExclusive = end.toISOString().slice(0, 10);
  if (!isoDate(endExclusive)) throw new Error("Choose an earlier end date.");
  return { from, to, endExclusive };
}

function sourceNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export async function collectActivities(range, getPage, wait) {
  const activities = new Map();
  let start = 0;
  while (true) {
    const page = await getPage({
      start, limit: 100, startDate: range.from, endDate: range.endExclusive,
    });
    if (!Array.isArray(page)) throw new Error("Garmin returned an unexpected activity list.");
    if (!page.length) break;
    const previousSize = activities.size;
    for (const activity of page) {
      const id = String(activity?.activityId ?? "");
      if (!/^[1-9]\d*$/.test(id)) throw new Error("Garmin returned an activity without a valid ID.");
      activities.set(id, activity);
    }
    if (activities.size === previousSize)
      throw new Error("Garmin repeated an activity page. Try fetching the range again.");
    start += page.length;
    await wait(500);
  }
  return [...activities].flatMap(([id, activity]) => {
    if (activity.activityType?.typeKey !== "hiking") return [];
    const localDate = activity.startTimeLocal?.slice(0, 10);
    if (!isoDate(localDate)) throw new Error(`Garmin did not return a local date for hiking activity ${id}.`);
    if (localDate < range.from || localDate > range.to) return [];
    return [{
      id,
      name: activity.activityName?.trim() || `Activity ${id}`,
      localTime: activity.startTimeLocal,
      filename: `activity_${id}.gpx`,
      metrics: {
        distance: sourceNumber(activity.distance),
        ascent: sourceNumber(activity.elevationGain),
        descent: sourceNumber(activity.elevationLoss),
      },
    }];
  }).sort((a, b) => a.localTime.localeCompare(b.localTime) || a.id.localeCompare(b.id, "en", { numeric: true }));
}

export function gapBefore(previous, next) {
  const first = isoDate(previous);
  const last = isoDate(next);
  const days = (last - first) / 86400000 - 1;
  if (days < 1) return null;
  first.setUTCDate(first.getUTCDate() + 1);
  last.setUTCDate(last.getUTCDate() - 1);
  const from = first.toISOString().slice(0, 10);
  const to = last.toISOString().slice(0, 10);
  return days === 1 ? `No hiking activities on ${from}` : `No hiking activities · ${from} to ${to}`;
}

export function referenceSummary(review, selected, results) {
  const exported = results ? selected.filter((item) => results[item.id]?.saved) : [];
  return {
    date_range: { start: review.range.from, end: review.range.to },
    first_local: review.items[0]?.localTime ?? null,
    last_local: review.items.at(-1)?.localTime ?? null,
    matched: { count: review.items.length, totals: metricTotals(review.items, metrics) },
    selected: { count: selected.length, totals: metricTotals(selected, metrics) },
    activities: selected,
    ...(results ? {
      exported: { count: exported.length, totals: metricTotals(exported, metrics) },
      failed: selected.flatMap(({ id }) => results[id]?.error ? [{ id, error: results[id].error }] : []),
      unsaved: selected.filter(({ id }) => !results[id]?.error && !results[id]?.saved).map(({ id }) => id),
    } : {}),
  };
}

export function metricLines(group) {
  return metrics.map((key) => {
    const { value, missing } = group.totals[key];
    const label = key[0].toUpperCase() + key.slice(1);
    const display = value === null ? "Unavailable"
      : key === "distance" ? `${(value / 1000).toFixed(3)} km` : `${value.toFixed(2)} m`;
    return `${label}: ${display} · ${missing} missing`;
  });
}

export function summaryText(summary) {
  const range = summary.date_range;
  return [
    "Garmin Connect hiking activity summary",
    `Requested dates: ${range.start} to ${range.end} inclusive`,
    `Matching local times: ${summary.first_local ?? "None"} to ${summary.last_local ?? "None"}`,
    "",
    `Matching activities: ${summary.matched.count}`,
    ...metricLines(summary.matched),
    "",
    `Selected activities: ${summary.selected.count}`,
    ...metricLines(summary.selected),
    ...(summary.exported ? [
      "", `Exported GPX files: ${summary.exported.count}`, ...metricLines(summary.exported),
      `Failed: ${summary.failed.length}`, ...summary.failed.map(({ id, error }) => `${id}: ${error}`),
      `Unsaved: ${summary.unsaved.length}`,
    ] : []),
    "", ...summary.activities.map(({ id, name, localTime }) => `${localTime} · ${name} · ${id}`), "",
  ].join("\n");
}
