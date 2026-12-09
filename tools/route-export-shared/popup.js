import { archiveBasename, archiveMember, exportMode, jsonPlacement } from "./export-files.js";
import { directoryStore, writeAccess } from "./local-files.js";
import { button, element as h, feedback, labeled, metricCards, row, select } from "./elements.js";

const jobBusy = new Set(["exporting", "packing", "saving"]);
const jsonLabel = (placement) => placement === "archive" ? "Include JSON metadata in ZIP" : "Include JSON metadata";
const statusText = {
  exporting: "Downloading files", packing: "Creating ZIP", saving: "Saving ZIP",
  "partial-choice": "Some files failed. The ZIP has not been saved.",
  paused: "Download paused", interrupted: "Download interrupted",
  cancelled: "Download cancelled", failed: "Download failed",
  complete: "Download complete", partial: "Partial download saved",
  "archive-metadata-failed": "Couldn’t create ZIP",
};

export async function mountExport(source) {
  const root = document.querySelector("main");
  const title = document.querySelector("h1");
  title.textContent = source.title;
  const step = h("small", {}, "Configure");
  title.after(step);
  const titleGroup = h("div", {}, title, step);
  document.querySelector("header").append(titleGroup);
  let tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const saved = await chrome.storage.local.get("exportPreferences");
  const preferences = { ...saved.exportPreferences };
  delete preferences.metadata;
  const draft = source.initialDraft?.(tab, preferences) ?? {};
  let chosen = new Set();
  let incoming;
  let reviewToken;
  let fallbackError;
  let showOptions = false;
  let archiveName;
  let includeJson = source.defaultIncludeJson ?? false;
  let directIncludeJson = includeJson;
  let routeOnly = false;
  let routeOnlyArchive = false;
  let localFolder;
  let folderAllowed;
  let pending = false;
  let expireCurrent = false;

  function message(command, fields = {}) {
    return chrome.runtime.sendMessage({ target: "export-worker", command, ...fields });
  }

  async function submit(command, fields = {}) {
    if (pending) return;
    pending = true;
    try {
      const result = await message(command, fields);
      fallbackError = result.error;
      if (result.started && command === "preview") expireCurrent = false;
      if (!result.error && command === "new") directIncludeJson = source.defaultIncludeJson ?? false;
    } catch (error) {
      fallbackError = error.message;
    } finally {
      pending = false;
      await refresh();
    }
  }

  function storePreference(key, value) {
    preferences[key] = value;
    void chrome.storage.local.set({ exportPreferences: preferences });
  }

  function saveReviewDraft() {
    if (!reviewToken) return;
    void chrome.storage.session.set({ reviewDraft: {
      token: reviewToken, selection: [...chosen], archiveName, includeJson, showOptions, routeOnly,
    } });
  }

  async function refresh() {
    try {
      incoming = await message("get");
      if (incoming.review?.token !== reviewToken) {
        reviewToken = incoming.review?.token;
        const { reviewDraft } = await chrome.storage.session.get("reviewDraft");
        const savedDraft = reviewToken && reviewDraft?.token === reviewToken ? reviewDraft : null;
        chosen = new Set(savedDraft?.selection ?? incoming.review?.items.map(({ id }) => id));
        showOptions = savedDraft?.showOptions ?? Boolean(incoming.review?.direct);
        archiveName = savedDraft?.archiveName ?? incoming.review?.basename;
        includeJson = savedDraft?.includeJson ?? incoming.review?.includeJson ?? source.defaultIncludeJson ?? false;
        routeOnly = savedDraft?.routeOnly ?? false;
        if (incoming.review) source.restoreDraft?.(draft, incoming.review);
      }
      localFolder = await directoryStore.read("preference");
      folderAllowed = localFolder && await localFolder.queryPermission(writeAccess) === "granted";
      render();
    } catch (error) {
      root.replaceChildren(feedback(error.message, "error"));
    }
  }

  function configure() {
    return source.configure({
      draft, tab, preferences, storePreference,
      loading: incoming.loading,
      destinationUnavailable: Boolean(localFolder && !folderAllowed),
      individualOptions: directDelivery(),
      async preview(input, direct = false) {
        tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
        await submit("preview", {
          input, tabId: tab?.id, approveIndividual: direct && exportMode(preferences.mode, 1) === "individual",
          includeJson: directIncludeJson, directory: Boolean(localFolder),
        });
      },
    });
  }

  function checkbox(text, checked, onchange, disabled = false) {
    return h("label", { className: "check-field" },
      h("input", { type: "checkbox", checked, disabled, onchange: (event) => onchange(event.target.checked) }), text);
  }

  function directDelivery() {
    const mode = exportMode(preferences.mode, 1);
    const label = h("span", {}, jsonLabel(jsonPlacement(mode, source.zipMetadata)));
    return h("div", { className: "stack" },
      checkbox(label, directIncludeJson, (value) => { directIncludeJson = value; }),
      h("details", {},
        h("summary", {}, "Export options"),
        h("div", { className: "stack" },
          labeled("File delivery", select([["zip", "ZIP archive"], ["individual", "Individual files"]],
            mode, (event) => {
              storePreference("mode", event.target.value);
              label.textContent = jsonLabel(jsonPlacement(event.target.value, source.zipMetadata));
            })),
          destination())));
  }

  async function openFolder(active = false) {
    await chrome.tabs.create({ url: chrome.runtime.getURL("shared/folder.html" + (active ? "?job=1" : "")) });
  }

  function destination(job) {
    const name = job?.destination ?? (!job && localFolder?.name);
    if (!name && !globalThis.showDirectoryPicker) return h("div", { className: "destination stack" },
      h("strong", {}, "Browser default"),
      h("small", {}, "Folder selection is unavailable in this browser."));
    const controls = [];
    if (!job) {
      controls.push(button(name ? folderAllowed ? "Change folder" : "Allow access again" : "Choose destination folder", () => openFolder(), {
        disabled: !globalThis.showDirectoryPicker, iconName: "folder-open",
      }));
    } else if (name) controls.push(button("Allow access again", () => openFolder(true), {
      disabled: !globalThis.showDirectoryPicker,
    }));
    if (name) controls.push(button("Use browser default", async () => {
      if (job) await submit("use-default");
      else {
        await directoryStore.remove("preference");
        await refresh();
      }
    }));
    return h("div", { className: "destination stack" },
      h("strong", {}, name || "Browser default"), h("div", { className: "actions" }, ...controls),
      name && !folderAllowed && !job ? feedback("Allow access again or choose browser downloads before exporting.", "warning") : null);
  }

  function copy(text) {
    const announcer = document.getElementById("announcement");
    void navigator.clipboard.writeText(text).then(() => {
      announcer.textContent = "Summary copied.";
    }).catch(() => { announcer.textContent = "Unable to copy the summary."; });
  }

  function summary(review, items, results, heading = "Source totals") {
    return h("div", { className: "totals" },
      h("strong", {}, heading), metricCards(source.totals(items, review, results), source.distanceDigits, source.elevationDigits));
  }

  function filesList(title, names) {
    return h("div", { className: "stack" }, h("strong", {}, title),
      h("ul", { className: "rows file-list", "aria-label": title, tabindex: "0" },
        ...names.map((name) => h("li", {}, name))));
  }

  function sourceOptions(review, selected, action) {
    const canExport = selected.length && !selected.some((item) => item.metadataIssue);
    const feedbackState = incoming.reviewMetadata;
    return h("section", { "aria-label": "Metadata actions" },
      feedbackState?.error ? feedback(`Couldn’t save ${feedbackState.kind.toUpperCase()}. ${feedbackState.error}`, "error") : null,
      feedbackState?.filename ? feedback(`Saved ${feedbackState.filename}`, "success") : null,
      h("div", { className: "actions" },
        button("Copy summary", () => copy(source.summary(review, selected)), { iconName: "copy", disabled: !selected.length }),
        ...source.metadata.filter(([kind]) => !action || kind === "json").map(([kind, label]) => button(
          feedbackState?.kind === kind && feedbackState.error ? `Retry ${kind.toUpperCase()}` : label,
          () => submit("review-metadata", {
            token: review.token, selected: [...chosen], kind,
            basename: archiveName ?? review.basename, directory: Boolean(localFolder),
          }),
          { disabled: !canExport || incoming.metadataLoading || feedbackState?.saving },
        )),
        action));
  }

  function options(review, selected) {
    const mode = exportMode(preferences.mode, selected.length);
    const placement = jsonPlacement(mode, source.zipMetadata);
    const impaired = selected.some((item) => item.metadataIssue);
    const approvedJson = includeJson && !routeOnly;
    const input = h("input", { type: "text", value: archiveName ?? review.basename, autocomplete: "off" });
    const error = h("small", { role: "status" });
    const filenames = h("div", { className: "stack" });
    const exportButton = button(mode === "zip" ? "Download ZIP" : `Download individual ${review.format ?? "GPX"} files`, async () => {
      const basename = archiveBasename(mode === "zip" ? input.value : review.basename);
      await submit("start", {
        token: review.token, selected: [...chosen], basename, mode,
        includeJson: approvedJson, routeOnly, directory: Boolean(localFolder),
      });
    }, { primary: true, iconName: "download" });
    function update() {
      const safe = archiveBasename(input.value);
      const invalid = mode === "zip" && !safe;
      input.setAttribute("aria-invalid", String(invalid));
      error.textContent = invalid ? "Enter a valid filename."
        : mode === "zip" && safe !== input.value ? `Will save as ${safe}.zip`
        : !selected.length ? "Select at least one file to export." : "";
      error.hidden = !error.textContent;
      exportButton.disabled = invalid || !selected.length || impaired && !routeOnly
        || Boolean(localFolder && !folderAllowed);
      const base = mode === "zip" ? safe : review.basename;
      const names = selected.map((item, index) => mode === "zip"
        ? archiveMember(item.filename, index, selected.length) : item.filename);
      const outside = mode === "zip" ? [`${base}.zip`] : names.slice();
      if (approvedJson && placement === "separate") outside.push(`${base}.json`);
      if (approvedJson && placement === "archive") names.push(`${base}.json`);
      filenames.replaceChildren(...[
        mode === "zip" && safe ? filesList(`Inside ${base}.zip`, names) : null,
        (mode === "individual" || approvedJson && placement === "separate") ? filesList("Files to save", outside) : null,
      ].filter(Boolean));
    }
    input.oninput = () => { archiveName = input.value; saveReviewDraft(); update(); };
    update();
    return h("section", { "aria-label": "Export options" },
      labeled("File delivery", select([["zip", "ZIP archive"], ["individual", "Individual files"]], mode, (event) => {
        storePreference("mode", event.target.value);
        render();
        root.querySelector("select")?.focus();
      })),
      mode === "zip" ? labeled("Archive filename", h("span", { className: "suffix" }, input, ".zip")) : null,
      error,
      checkbox(jsonLabel(placement), approvedJson, (value) => {
        includeJson = value;
        saveReviewDraft();
        render();
        root.querySelector(".check-field input")?.focus();
      }, routeOnly),
      impaired ? feedback("Route files only. Some source metadata couldn’t be read.", "warning") : null,
      filenames, destination(), exportButton);
  }

  function readyView(review) {
    const selected = review.items.filter(({ id }) => chosen.has(id));
    return [
      h("div", { className: "between" }, h("h2", {}, "Ready to export"),
        button("Back to review", () => { showOptions = false; routeOnly = false; saveReviewDraft(); render(); })),
      h("small", {}, `${selected.length} selected`), options(review, selected), sourceOptions(review, selected),
    ];
  }

  function reviewView(review) {
    const statistics = h("div", { className: "stack", "aria-live": "polite" });
    const controls = h("div", { className: "actions" });
    const exportView = h("div", { className: "stack" });
    const setSelected = (all) => {
      chosen = new Set(all ? review.items.map(({ id }) => id) : []);
      for (const [id, input] of checkboxes) input.checked = chosen.has(id);
      saveReviewDraft();
      updateSelection();
    };
    const checkboxes = new Map();
    const contents = [];
    let previous;
    for (const item of review.items) {
      const gap = source.gap?.(review, previous, item);
      if (gap) contents.push(h("li", { className: "gap" }, gap));
      previous = item;
      const check = h("input", {
        type: "checkbox", checked: chosen.has(item.id), onchange: (event) => {
          if (event.target.checked) chosen.add(item.id);
          else chosen.delete(item.id);
          saveReviewDraft();
          updateSelection();
        },
      });
      checkboxes.set(item.id, check);
      contents.push(h("li", {}, h("label", {}, check,
        h("span", {}, h("span", {}, item.name), h("small", {}, source.itemDetails(item))))));
    }
    const lastGap = contents.length && source.gap?.(review, previous, null);
    if (lastGap) contents.push(h("li", { className: "gap" }, lastGap));
    const list = h("ol", { className: "rows", "aria-label": source.reviewTitle, tabindex: "0" }, ...contents);
    controls.replaceChildren(
      button("Select all", () => setSelected(true)),
      button("Clear selection", () => setSelected(false)),
    );
    function updateSelection() {
      const selected = review.items.filter(({ id }) => chosen.has(id));
      statistics.replaceChildren(
        summary(review, selected, null, `Source totals · ${selected.length} selected`),
        h("small", {}, source.matchCount?.(review) ?? `${review.items.length} matching items`),
        ...(!selected.length && review.items.length ? [h("small", {}, "Select at least one file to export.")] : []),
      );
      const impaired = selected.some((item) => item.metadataIssue);
      exportView.replaceChildren(...[
        impaired ? feedback("Some source metadata couldn’t be retrieved or read.", "warning") : null,
        impaired ? h("div", { className: "actions" },
          button(incoming.metadataLoading ? "Retrying metadata…" : "Retry metadata", () => submit("retry-metadata", {
            token: review.token, tabId: source.inScope(tab?.url) ? tab.id : undefined,
          }), { disabled: incoming.metadataLoading })) : null,
        sourceOptions(review, selected, button(impaired ? "Review route-only export" : "Export options", () => {
          routeOnly = impaired;
          if (routeOnly) includeJson = false;
          showOptions = true;
          saveReviewDraft();
          render();
          root.querySelector("select")?.focus();
        }, { primary: true, disabled: !selected.length || incoming.metadataLoading })),
      ].filter(Boolean));
    }
    updateSelection();
    return [h("section", { className: "review-flow" },
      h("div", { className: "between" }, h("h2", {}, source.reviewTitle),
        button(source.changeLabel, async () => {
          expireCurrent = true;
          fallbackError = null;
          await submit("invalidate");
          root.querySelector("input")?.focus();
        })),
      source.context(review), statistics,
      review.items.length ? controls : feedback(source.emptyLabel),
      review.items.length ? list : null,
      review.items.length > 4 ? h("small", {}, `Scroll to review all ${review.items.length} items.`) : null,
      exportView,
    )];
  }

  function jobView(job) {
    const busy = jobBusy.has(job.phase);
    const details = job.items.map((item) => [item, job.results[item.id]]);
    const count = (predicate) => details.filter(([, entry]) => predicate(entry)).length;
    const savedCount = count((entry) => entry?.saved);
    const failed = count((entry) => entry?.error);
    const current = job.items.find(({ id }) => id === job.current);
    const actions = [];
    const archiveFailed = job.phase === "archive-metadata-failed";
    if (busy && !job.cancelling) {
      if (source.pause && job.phase === "exporting" && !job.pausing) actions.push(button("Pause", () => submit("pause")));
      actions.push(button("Cancel download", () => submit("cancel")));
    } else if (!busy) {
      if (job.phase === "partial-choice") actions.push(button("Save incomplete ZIP", () => submit("partial")));
      if (job.pendingArchive && !["cancelled", "partial-choice"].includes(job.phase))
        actions.push(button(routeOnlyArchive ? "Download route-only ZIP" : "Retry ZIP",
          () => submit("retry-zip", { excludeJson: routeOnlyArchive }), { primary: true }));
      if (!job.pendingArchive && ["paused", "partial-choice", "partial", "failed", "cancelled", "interrupted"].includes(job.phase)
        && savedCount < job.items.length) {
        actions.push(button(job.phase === "paused" ? "Resume" : failed ? "Retry failed files" : "Retry export",
          () => submit("retry", { tabId: source.inScope(tab?.url) ? tab.id : undefined }), { primary: true }));
      }
      actions.push(button("New download", () => submit("new")));
    }
    const failedItems = details.filter(([, entry]) => entry?.error).map(([item, entry]) =>
      h("li", { className: "failure" }, h("strong", {}, `${item.name} · ${item.id}`), h("small", {}, entry.error)));
    return [
      feedback(job.cancelling ? "Cancelling export" : job.pausing ? "Pausing after the current file" : statusText[job.phase] ?? "Preparing export", busy ? "info" : job.phase === "complete" ? "success" : "warning"),
      archiveFailed ? feedback("The JSON couldn’t be added. The archive was not saved.", "error") : null,
      job.error ? feedback(job.error, "error") : null,
      archiveFailed ? checkbox("Include JSON metadata in ZIP", !routeOnlyArchive, (value) => {
        routeOnlyArchive = !value;
        render();
        root.querySelector(".check-field input")?.focus();
      }) : null,
      archiveFailed ? h("small", {}, "Clear the checkbox and approve the export again to save a route-only archive.") : null,
      source.context(job.review, job),
      busy ? h("progress", { "aria-label": "Export progress", value: count((entry) => entry?.ready || entry?.saved || entry?.error), max: job.items.length }) : null,
      current ? h("small", {}, current.name) : null,
      h("dl", { className: "stack" }, row("Selected", job.items.length), row("Exported", savedCount),
        row("Failed", failed), row("Destination", job.destination ?? "Browser default"),
        ...(job.archives ?? []).map(({ filename }) => row("Archive", filename))),
      !busy && job.mode === "individual" && savedCount
        ? filesList("Files saved", details.filter(([, entry]) => entry?.saved).map(([, entry]) => entry.filename)) : null,
      !busy ? (job.archives ?? []).flatMap(({ filename, filenames, jsonMember }) => [
        ...(filenames?.length ? [filesList(`Inside ${filename}`, filenames)] : []),
        ...(jsonMember ? [h("small", {}, `JSON included in ZIP · ${jsonMember}`)] : []),
      ]) : null,
      job.phase === "cancelled"
        ? h("small", {}, job.mode === "zip" ? job.archive ? "The previously saved ZIP is still on disk." : "No ZIP was saved." : "Completed individual files remain on disk.")
        : null,
      !busy && failedItems.length ? h("ol", { className: "rows", tabindex: "0", "aria-label": "Failed files" }, ...failedItems) : null,
      !busy ? summary(job.review, job.items, job.results, "Selected source totals") : null,
      !busy && savedCount > 0 && savedCount < job.items.length
        ? summary(job.review, job.items.filter(({ id }) => job.results[id]?.saved), null, "Exported source totals")
        : null,
      !busy && (job.error || job.metadataError) && job.destination ? destination(job) : null,
      job.metadataError ? feedback(`Metadata could not be saved. ${job.metadataError.error}`, "warning") : null,
      !busy ? h("div", { className: "actions" },
        button("Copy summary", () => copy(source.summary(job.review, job.items, job.results)), { iconName: "copy" }),
        ...source.metadata.map(([kind, label]) =>
          button(job.metadataError?.kind === kind ? `Retry ${kind.toUpperCase()}` : label,
            () => submit("metadata", { kind }), { disabled: job.metadataSaving })),
      ) : null,
      !busy ? Object.entries(job.metadataFiles ?? {}).map(([kind, value]) => h("small", {}, `${kind.toUpperCase()} saved separately · ${value.filename}`)) : null,
      h("div", { className: "actions" }, ...actions),
    ].flat();
  }

  function render() {
    const { job, review, error } = incoming;
    step.textContent = job ? jobBusy.has(job.phase) ? "Export" : "Results"
      : review && !expireCurrent && !incoming.loading ? "Review" : "Configure";
    const current = job ? jobView(job)
      : review && !expireCurrent && !incoming.loading ? showOptions ? readyView(review) : reviewView(review)
      : [configure()];
    const action = !job && !review && error && incoming.request?.input && source.retryPreviewLabel
      ? button(source.retryPreviewLabel, () => submit("preview", incoming.request)) : null;
    root.replaceChildren(
      h("small", { id: "announcement", role: "status" }),
      ...current.filter(Boolean), ...(fallbackError || error ? [feedback(fallbackError ?? error, "error")] : []),
      ...(action ? [action] : []),
    );
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.exportState || changes.activeExport) void refresh();
  });
  await refresh();
}
