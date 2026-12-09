const units = new Map([
  ["km", ["km", 1000]], ["mi", ["mi", 1609.344]], ["mile", ["mi", 1609.344]],
  ["miles", ["mi", 1609.344]], ["m", ["m", 1]], ["metres", ["m", 1]],
  ["meters", ["m", 1]], ["ft", ["ft", 0.3048]], ["feet", ["ft", 0.3048]],
]);
export const metricFields = { distance: "Distance", ascent: "Ascent", descent: "Descent" };

export function parseSourceMetric(value, type, defaultUnit) {
  const raw = String(value ?? "").trim();
  if (!raw || /^(?:[-–—]+|n\/a|not reported|unavailable)$/i.test(raw))
    return { status: "unreported", value: null };
  // The viewer displays rates after the total, e.g. "1050 feet (113 per mile)".
  const match = raw.match(/^((?:\d{1,3}(?:[,\u00a0\u202f ]\d{3})+|\d+)(?:\.\d+)?)\s*([a-z]+)?(?:\s*\([^)]+\))?$/i);
  const unit = units.get((match?.[2] ?? defaultUnit)?.toLowerCase());
  if (!match || !unit || !(
    type === "distance" ? ["km", "mi"].includes(unit[0]) : ["m", "ft"].includes(unit[0])
  )) return { status: "unreadable", value: null, raw };
  const quantity = match[1].replace(/[,\s]/g, "");
  const metres = Number(quantity) * unit[1];
  if (!Number.isFinite(metres)) return { status: "unreadable", value: null, raw };
  return { status: "reported", value: metres, quantity, unit: unit[0], raw };
}

export function sourceReports(metadata, failure) {
  return Object.fromEntries(Object.entries(metricFields).map(([key, field]) =>
    [key, failure ? { status: "failed", value: null } : parseSourceMetric(metadata[field], key)]));
}

export function compatibleFields(metadata, reports) {
  const fields = { ...metadata };
  for (const [key, field] of Object.entries(metricFields)) {
    const report = reports[key];
    // KV-55 expects km, mi, m and ft. Keep the source quantity and its precision.
    if (report.status === "reported") fields[field] = `${report.quantity} ${report.unit}`;
    else delete fields[field];
  }
  return fields;
}

export function reviewTotals(items, review) {
  const full = items.length > 0 && items.length === review.items.length;
  return Object.fromEntries(Object.keys(metricFields).map((key) => {
    const counts = { missing: 0, unreadable: 0, failed: 0, approximate: 0 };
    let value = 0;
    let known = 0;
    for (const item of items) {
      const reading = item.reports?.[key];
      if (reading?.status === "unreadable") counts.unreadable++;
      else if (reading?.status === "failed") counts.failed++;
      else if (!Number.isFinite(item.metrics[key])) counts.missing++;
      if (Number.isFinite(item.metrics[key])) {
        if (reading?.status !== "reported") counts.approximate++;
        value += item.metrics[key];
        known++;
      }
    }
    const combined = full ? review.collectionReports?.[key] : null;
    // The collection display rounds miles to two decimals. When converting to
    // kilometres, complete three-decimal route values retain more precision.
    const useCombined = combined?.status === "reported" && (
      known !== items.length || Object.values(counts).some(Boolean)
      || key !== "distance" || combined.unit === "km"
    );
    return [key, {
      value: useCombined ? combined.value : known ? value : null,
      ...counts,
      ...(useCombined ? { basis: "Collection total" } : {}),
    }];
  }));
}
