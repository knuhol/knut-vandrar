import { reviewTotals } from "./source-metrics.js";

export function itemTotals(items, review) {
  return reviewTotals(items, review);
}

function metricLines(items, review) {
  return Object.entries(itemTotals(items, review)).map(([key, reading]) => {
    const { value, missing, unreadable, failed, approximate, basis } = reading;
    const formatted = value === null ? "Unavailable"
      : key === "distance" ? `${(value / 1000).toFixed(2)} km` : `${value.toFixed(0)} m`;
    const coverage = [
      missing && `${missing} unreported`, unreadable && `${unreadable} unreadable`,
      failed && `${failed} retrieval failures`, approximate && `${approximate} rounded route-list values`, basis,
    ].filter(Boolean);
    return `${key}: ${[formatted, ...coverage].join(" · ")}`;
  });
}

export function summaryText(review, items, results) {
  const exported = results && items.filter((item) => results[item.id]?.saved);
  return [
    review.title, `${review.format} · ${items.length} of ${review.items.length} selected`,
    ...metricLines(items, review),
    ...(exported ? [`Exported: ${exported.length}`, ...metricLines(exported, review),
      ...items.flatMap((item) => results[item.id]?.error ? [`${item.name}: ${results[item.id].error}`] : [])] : []),
    ...items.map((item) => `${item.order + 1}. ${item.name}`),
  ].join("\n");
}
