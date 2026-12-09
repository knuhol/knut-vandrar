import { button, element as h, feedback, labeled, row, select } from "./shared/elements.js";
import { mountExport } from "./shared/popup.js";
import { DOWNLOAD_OPTIONS, downloadSettings } from "./settings.js";
import { collectionAddress, routeIdentifier } from "./protocol.js";
import { itemTotals, summaryText } from "./source-summary.js";

const inScope = (url) => {
  try { return new URL(url).origin === "https://www.plotaroute.com"; }
  catch { return false; }
};
const isRoute = (url) => {
  try { return Boolean(routeIdentifier(url)); }
  catch { return false; }
};

const previous = await chrome.storage.local.get(["downloadSettings", "collectionJob"]);
const legacyJob = previous.collectionJob;
const legacyResult = (await chrome.storage.session.get("result")).result;
const pendingLegacyJob = legacyJob && legacyJob.phase !== "collectionComplete" && !legacyJob.exported_at;

function legacyControls(tab) {
  const panel = h("div", { className: "stack" });
  let running = false;
  function show(result) {
    const current = result ?? legacyResult ?? { phase: legacyJob.phase };
    const write = async (type) => {
      const result = await chrome.runtime.sendMessage({ type, tabId: tab?.id, collection: legacyJob.id });
      if (result?.started) {
        running = true;
        show({ phase: "preparing" });
      }
    };
    const key = current.error ?? current.phase;
    const message = chrome.i18n.getMessage(key) || key;
    panel.replaceChildren(h("h2", {}, "Previous collection"),
      feedback(message, current.error ? "error" : "info"),
      current.progress ? h("small", {}, current.progress) : null,
      h("div", { className: "actions" },
        ...(running ? [button("Pause", () => write("pause"))] : [
          button("Resume", () => write("resume-collection"), { primary: true, disabled: !inScope(tab?.url) }),
          button("Export JSON", () => write("export-manifest"), { disabled: !legacyJob.routes?.length && !current.progress }),
        ])),
      h("small", {}, "Resume the saved collection or export its metadata before starting a new download."));
  }
  show(legacyResult);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.result?.newValue) {
      const current = changes.result.newValue;
      if (["metadataExported", "collectionComplete"].includes(current.phase)) {
        location.reload();
        return;
      }
      running = !["complete", "failed", "paused"].includes(current.phase);
      show(current);
    }
  });
  return panel;
}

if (pendingLegacyJob) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  document.querySelector("main").replaceChildren(legacyControls(tab));
} else {
  void mountExport({
    title: "Plotaroute downloader",
    inScope,
    pause: true,
    reviewTitle: "Review collection",
    emptyLabel: "The collection contains no available routes.",
    changeLabel: "Change selection",
    metadata: [["json", "Export JSON"]],
    defaultIncludeJson: true,
    zipMetadata: true,
    elevationDigits: 0,
    initialDraft(tab, preferences) {
      return {
        settings: downloadSettings(preferences.plotaroute ?? previous.downloadSettings),
        collection: /\/routecollection\/(\d+)/.exec(tab?.url ?? "")?.[1] ?? "",
      };
    },
    configure({ draft, tab, loading, preview, storePreference, individualOptions, destinationUnavailable }) {
      const invalid = h("small", { role: "status" });
      const collection = h("input", { type: "text", inputmode: "url", disabled: loading, value: draft.collection, autocomplete: "off" });
      const names = { format: "Format", type: "GPX type", waypoints: "GPX waypoints" };
      const controls = Object.entries(DOWNLOAD_OPTIONS).map(([field, options]) => {
        const input = select(options.map((option) => [option, option === "POI's" ? "POIs" : option]),
          draft.settings[field], (event) => {
            draft.settings = { ...draft.settings, [field]: event.target.value };
            storePreference("plotaroute", draft.settings);
            if (field === "format") {
              for (const other of settings.querySelectorAll("select")) {
                if (other !== input) other.disabled = event.target.value !== "GPX";
              }
            }
          });
        input.disabled = loading || (field !== "format" && draft.settings.format !== "GPX");
        return labeled(names[field], input);
      });
      const settings = h("fieldset", {}, h("legend", {}, "Download settings"), h("div", { className: "stack" }, ...controls));
      const form = h("form", { onsubmit: (event) => {
        event.preventDefault();
        try {
          collectionAddress(collection.value);
          void preview({ collection: collection.value, settings: draft.settings });
        } catch {
          collection.setAttribute("aria-invalid", "true");
          invalid.textContent = "Enter a valid Plotaroute collection ID or URL.";
          collection.focus();
        }
      } }, h("h2", {}, "Collection"), labeled("Collection ID or URL", collection), invalid,
      button(loading ? "Loading routes…" : "Review collection", () => form.requestSubmit(), {
        disabled: loading || !inScope(tab?.url),
      }));
      collection.oninput = () => {
        draft.collection = collection.value;
        collection.removeAttribute("aria-invalid");
        invalid.textContent = "";
      };
      return h("div", { className: "stack" },
        settings,
        h("h2", {}, "This route"),
        isRoute(tab?.url) ? individualOptions : null,
        button("Download this route", () => preview({ direct: true, settings: draft.settings }, true), {
          disabled: loading || destinationUnavailable || !isRoute(tab?.url) || !inScope(tab?.url), primary: true,
        }),
        form,
        !inScope(tab?.url) ? feedback("Open a Plotaroute route or collection to continue.") : null);
    },
    restoreDraft(draft, review) {
      if (!review.direct) draft.collection = review.id;
      draft.settings = review.settings;
    },
    matchCount: (review) => `${review.items.length} matching routes`,
    context(review) {
      return h("dl", { className: "stack" }, row(review.direct ? "This route" : "Collection", review.title),
        !review.direct ? row("Order", "Plotaroute collection order") : row("Format", review.format));
    },
    itemDetails(item) {
      const length = item.metrics.distance === null ? "Distance unavailable" : `${(item.metrics.distance / 1000).toFixed(2)} km`;
      const elevation = [
        item.metrics.ascent === null ? "" : `↑ ${item.metrics.ascent.toFixed(0)} m`,
        item.metrics.descent === null ? "" : `↓ ${item.metrics.descent.toFixed(0)} m`,
      ].filter(Boolean);
      return [`Stage ${item.order + 1}`, length, ...elevation].join(" · ");
    },
    totals: itemTotals,
    summary: summaryText,
  });
}
