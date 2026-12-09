import { button, element as h, feedback, labeled, row } from "./shared/elements.js";
import { mountExport } from "./shared/popup.js";
import { dateRange, gapBefore, referenceSummary, summaryText } from "./activities.js";

const inScope = (url) => {
  try { return new URL(url).origin === "https://connect.garmin.com"; }
  catch { return false; }
};

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", timeZone: "UTC",
});

function localDisplay(value) {
  const localDay = new Date(value.slice(0, 10) + "T00:00:00Z");
  return `${shortDate.format(localDay)} ${value.slice(11, 16)}`;
}

void mountExport({
  title: "Garmin Connect downloader",
  inScope,
  reviewTitle: "Review activities",
  distanceDigits: 3,
  emptyLabel: "No hiking activities matched these dates.",
  changeLabel: "Change dates",
  metadata: [["json", "Export JSON"], ["txt", "Export TXT"]],
  retryPreviewLabel: "Retry activities",
  configure({ draft, tab, preview, loading }) {
    const note = h("small", { role: "status" }, "Start and end dates are inclusive.");
    const start = h("input", { type: "date", required: true, disabled: loading, value: draft.from ?? "", "aria-label": "Start date" });
    const end = h("input", { type: "date", required: true, disabled: loading, value: draft.to ?? "", "aria-label": "End date" });
    const action = button(loading ? "Fetching activities…" : "Fetch activities", () => form.requestSubmit(), {
      primary: true, disabled: loading || !inScope(tab?.url),
    });
    const form = h("form", { onsubmit: (event) => {
      event.preventDefault();
      try {
        dateRange(start.value, end.value);
        void preview({ from: start.value, to: end.value });
      } catch (error) {
        start.setAttribute("aria-invalid", "true");
        end.setAttribute("aria-invalid", "true");
        note.textContent = error.message;
        start.focus();
      }
    } },
    h("h2", {}, "Hiking activities"), h("div", { className: "columns" }, labeled("Start date", start), labeled("End date", end)),
    note, !inScope(tab?.url) ? feedback("Open Garmin Connect and sign in to fetch activities.") : null, action);
    form.oninput = () => {
      draft.from = start.value;
      draft.to = end.value;
      start.removeAttribute("aria-invalid");
      end.removeAttribute("aria-invalid");
      note.textContent = "Start and end dates are inclusive.";
    };
    return form;
  },
  restoreDraft(draft, review) {
    draft.from = review.range.from;
    draft.to = review.range.to;
  },
  matchCount: (review) => `${review.items.length} matching activities`,
  context(review, job) {
    const first = review.items[0]?.localTime;
    const last = review.items.at(-1)?.localTime;
    return h("dl", { className: "stack" },
      row("Requested dates", `${review.range.from} to ${review.range.to}`),
      row("Matching activity times", first ? `${localDisplay(first)} → ${localDisplay(last)}` : "None"),
      job ? row("Matching activities", review.items.length) : null);
  },
  gap(review, previous, item) {
    if (!previous) {
      const date = new Date(review.range.from + "T00:00:00Z");
      date.setUTCDate(date.getUTCDate() - 1);
      return gapBefore(date.toISOString().slice(0, 10), item.localTime.slice(0, 10));
    }
    return gapBefore(previous.localTime.slice(0, 10), item?.localTime.slice(0, 10) ?? review.range.endExclusive);
  },
  itemDetails(item) {
    const { distance, ascent } = item.metrics;
    return [item.localTime, item.id, distance === null ? "Distance unavailable" : `${(distance / 1000).toFixed(3)} km`,
      ascent === null ? "Ascent unavailable" : `${ascent.toFixed(2)} m ascent`].join(" · ");
  },
  totals(items, review) {
    return referenceSummary(review, items).selected.totals;
  },
  summary(review, items, results) {
    return summaryText(referenceSummary(review, items, results));
  },
});
