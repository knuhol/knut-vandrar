import { archiveBasename, archiveMember, jsonPlacement } from "./export-files.js";
import { directoryStore, fileStore, writeAccess } from "./local-files.js";
import { closeDelivery, filenameOnly, jobDirectory, saveFile, validateGpx } from "./delivery.js";
import { makeZip } from "./zip.js";

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const working = new Set(["exporting", "packing", "saving"]);
const ARCHIVE_KEY = "archive";
const METADATA_KEY = "metadata";
const keyFor = (id) => "source:" + id;
const getState = async () => (await chrome.storage.session.get("exportState")).exportState ?? {};
const setState = (exportState) => chrome.storage.session.set({ exportState });

export function installExportWorker(adapter) {
  let operation;
  let controller;
  let pauseRequested = false;
  let lastFetch = 0;
  const jobStorage = adapter.resumeAfterRestart ? chrome.storage.local : chrome.storage.session;
  const readJob = async () => (await jobStorage.get("activeExport")).activeExport;
  const writeJob = (activeExport) => jobStorage.set({ activeExport });

  async function mark(job, values) {
    Object.assign(job, values);
    await writeJob(job);
  }

  function metadataBlob(kind, context) {
    return new Blob([adapter.metadata(kind, context)], {
      type: kind === "json" ? "application/json" : "text/plain;charset=utf-8",
    });
  }

  async function saveMetadata(job, kind, context, signal) {
    try {
      const base = job.archive?.filename ? archiveBasename(job.archive.filename) : job.basename;
      const filename = `${base}.${kind}`;
      await fileStore.write(METADATA_KEY, metadataBlob(kind, context));
      return { kind, ...(await saveFile(job, METADATA_KEY, filename, signal)) };
    } catch (error) {
      return { kind, error: error.message };
    } finally {
      await fileStore.remove(METADATA_KEY);
    }
  }

  async function jobMetadata(job, kind, signal) {
    const canReferenceFiles = job.items.some(({ id }) => job.results[id]?.saved);
    const context = { ...job, results: canReferenceFiles ? job.results : undefined };
    await mark(job, { metadataSaving: true });
    const output = await saveMetadata(job, kind, context, signal);
    const metadataFiles = { ...job.metadataFiles };
    if (output.filename) metadataFiles[kind] = output;
    await mark(job, { metadataFiles, metadataError: output.error ? output : null, metadataSaving: false });
  }

  async function recordArchive(job, saved, { members, filenames, jsonMember }) {
    const archive = { ...saved, filenames, jsonMember };
    job.archives ??= [];
    job.archives.push(archive);
    job.archive = archive;
    job.archiveDelivery = null;
    job.pendingArchive = null;
    for (const id of members) {
      const result = job.results[id];
      Object.assign(result, { saved: true, filename: result.member, ready: false });
      delete result.error;
    }
    const phase = job.items.every(({ id }) => job.results[id]?.saved) ? "complete" : "partial";
    await mark(job, { phase });
    await Promise.all(members.map((id) => fileStore.remove(keyFor(id))));
  }

  async function reconcile(job) {
    if (job.archiveDelivery) {
      const { id } = job.archiveDelivery;
      const [download] = await chrome.downloads.search({ id });
      if (download?.state === "in_progress")
        throw new Error("The browser is still saving the ZIP. Finish or cancel it in Downloads before trying again.");
      if (download?.state === "complete" && download.exists !== false) {
        await recordArchive(job, { filename: filenameOnly(download.filename), downloadId: id }, job.archiveDelivery);
      } else {
        await mark(job, { archiveDelivery: null });
      }
    }
    if (job.mode !== "individual") return;
    for (const { id } of job.items) {
      const outcome = job.results[id];
      if (!outcome?.downloadId) continue;
      const [download] = await chrome.downloads.search({ id: outcome.downloadId });
      if (download?.state === "in_progress")
        throw new Error("A previous file is still downloading. Finish or cancel it in Downloads before trying again.");
      if (download?.state === "complete" && download.exists !== false) {
        outcome.saved = true;
        outcome.ready = false;
        outcome.filename = filenameOnly(download.filename);
        delete outcome.error;
        await fileStore.remove(keyFor(id));
      } else {
        outcome.saved = false;
        delete outcome.downloadId;
      }
    }
    await writeJob(job);
  }

  async function archive(job, signal, partial) {
    const candidates = job.items.filter(({ id }) => job.results[id]?.ready);
    if (!candidates.length) return;
    await mark(job, { phase: "packing", error: null, pendingArchive: { partial } });
    const entries = [];
    for (const { id } of candidates) {
      const blob = await fileStore.read(keyFor(id));
      if (!blob) throw new Error("A retained file is unavailable. Retry the affected items.");
      entries.push({ blob, filename: job.results[id].member });
    }
    const filename = `${job.basename}${job.archive ? "-retry" : partial ? "-partial" : ""}.zip`;
    const base = archiveBasename(filename);
    const placement = job.includeJson && jsonPlacement(job.mode, adapter.zipMetadata);
    const jsonName = `${base}.json`;
    const jsonMember = placement === "archive" ? jsonName : null;
    let zipped;
    try {
      if (jsonMember) entries.push({
        filename: jsonMember,
        blob: metadataBlob("json", { ...job, items: candidates, archive: true }),
      });
      zipped = await makeZip(entries, signal);
    } catch (error) {
      if (!jsonMember || signal.aborted) throw error;
      await mark(job, { phase: "archive-metadata-failed", error: error.message });
      return;
    }
    const delivery = { members: candidates.map(({ id }) => id), filenames: entries.map((entry) => entry.filename), jsonMember };
    const reserved = placement === "separate" ? [filename, jsonName] : [filename];
    await fileStore.write(ARCHIVE_KEY, zipped);
    try {
      await mark(job, { phase: "saving" });
      const saved = await saveFile(job, ARCHIVE_KEY, filename, signal, reserved, async (id) => {
        await mark(job, { archiveDelivery: { ...delivery, id } });
      });
      await recordArchive(job, saved, delivery);
    } finally {
      await fileStore.remove(ARCHIVE_KEY);
    }
  }

  async function fetchItem(job, item, signal, index) {
    const key = keyFor(item.id);
    const prior = job.results[item.id];
    let result = prior?.ready && await fileStore.read(key) ? prior : null;
    if (!result) {
      const wait = (adapter.interval ?? 0) - (Date.now() - lastFetch);
      if (wait > 0) await sleep(wait);
      signal.throwIfAborted();
      try {
        const source = await adapter.fetch(job.tabId, item, job);
        signal.throwIfAborted();
        const filename = source.filename ?? item.filename;
        result = {
          filename, ready: true, source: source.metadata,
          member: archiveMember(filename, index, job.items.length),
        };
        await fileStore.write(key, source.blob);
        if (source.gpx) await validateGpx(key, source.gpx === "track");
      } catch (error) {
        await fileStore.remove(key);
        throw error;
      } finally {
        lastFetch = Date.now();
      }
    }
    job.results[item.id] = result;
    await writeJob(job);
    if (job.mode === "individual") {
      const saved = await saveFile(job, key, result.filename, signal, [result.filename], async (downloadId) => {
        result.downloadId = downloadId;
        await writeJob(job);
      });
      job.results[item.id] = { ...result, ...saved, ready: false, saved: true, error: null };
      await writeJob(job);
      await fileStore.remove(key);
    } else {
      delete result.error;
      await writeJob(job);
    }
  }

  async function run(job, signal, { partial = false, repack = false } = {}) {
    try {
      await jobDirectory(job);
      await reconcile(job);
      if (job.items.every(({ id }) => job.results[id]?.saved)) {
        await mark(job, { phase: "complete", error: null });
      } else if (partial || repack) {
        await archive(job, signal, partial || Boolean(job.pendingArchive?.partial));
      } else {
        await mark(job, { phase: "exporting", error: null });
        if (job.items.some(({ id }) => !job.results[id]?.saved && !job.results[id]?.ready))
          await adapter.verify?.(job.tabId, job.review);
        for (const [index, item] of job.items.entries()) {
          if (job.results[item.id]?.saved) continue;
          if (pauseRequested) {
            await mark(job, { phase: "paused", current: null, pausing: false });
            return;
          }
          signal.throwIfAborted();
          await mark(job, { current: item.id });
          try {
            await fetchItem(job, item, signal, index);
          } catch (error) {
            if (signal.aborted) throw error;
            job.results[item.id] = { ...job.results[item.id], error: error.message };
            await writeJob(job);
            if (error.stop) throw error;
          }
        }
        signal.throwIfAborted();
        if (pauseRequested) {
          await mark(job, { phase: "paused", current: null, pausing: false });
          return;
        }
        const outcomes = Object.values(job.results);
        const failures = outcomes.filter((entry) => entry.error).length;
        if (job.mode === "zip" && (!failures || outcomes.some((entry) => entry.ready))) {
          if (failures) await mark(job, { phase: "partial-choice" });
          else await archive(job, signal, Boolean(job.archive));
        } else {
          const saved = outcomes.some((entry) => entry.saved);
          await mark(job, { phase: failures ? saved ? "partial" : "failed" : "complete" });
        }
      }
      if (job.includeJson && jsonPlacement(job.mode, adapter.zipMetadata) === "separate"
        && ["complete", "partial"].includes(job.phase)) {
        await jobMetadata(job, "json", signal);
      }
    } catch (error) {
      await mark(job, {
        phase: signal.aborted ? "cancelled" : "failed",
        error: signal.aborted ? null : error.message,
      });
    } finally {
      await mark(job, { current: null, pausing: false });
      await closeDelivery();
    }
  }

  function start(action) {
    if (operation) throw new Error("An operation is already running.");
    controller = new AbortController();
    pauseRequested = false;
    operation = Promise.resolve().then(() => action(controller.signal)).catch(async (error) => {
      const job = await readJob();
      if (job) await mark(job, { phase: "failed", error: error.message, current: null });
      else await setState({ ...(await getState()), loading: false, error: error.message });
    }).finally(() => {
      controller = null;
      operation = null;
    });
    return { started: true };
  }

  async function clear() {
    await jobStorage.remove("activeExport");
    await setState({});
    await fileStore.clear();
    await directoryStore.remove("active");
    return {};
  }

  async function begin(review, message, signal) {
    const selected = new Set(message.selected);
    const items = review.items.filter(({ id }) => selected.has(id));
    const basename = archiveBasename(message.basename);
    if (!items.length || !basename || !["zip", "individual"].includes(message.mode))
      throw new Error("Select at least one file and enter a valid filename.");
    const includeJson = message.includeJson === true;
    if (!includeJson && items.some((item) => item.metadataIssue) && !message.routeOnly)
      throw new Error("Review and approve a route-only export to continue with unavailable metadata.");
    if (includeJson && items.some((item) => item.metadataIssue))
      throw new Error("Retry the source metadata before including JSON.");
    await fileStore.clear();
    let destination = null;
    if (message.directory) {
      const directory = await directoryStore.read("preference");
      if (!directory || await directory.queryPermission(writeAccess) !== "granted")
        throw new Error("Allow access to the selected folder or choose browser downloads.");
      destination = directory.name;
      await directoryStore.write("active", directory);
    } else await directoryStore.remove("active");
    const active = {
      tabId: review.tabId, review, items, destination, basename,
      mode: message.mode, includeJson, results: {}, phase: "exporting",
    };
    await writeJob(active);
    await run(active, signal);
  }

  async function handle(message) {
    const job = await readJob();
    if (message.command === "get") {
      if (job && !operation && (working.has(job.phase) || job.metadataSaving)) {
        const update = working.has(job.phase) ? { phase: "interrupted", current: null } : {};
        await mark(job, { ...update, metadataSaving: false });
      }
      return { ...(await getState()), job: job && { ...job, pausing: pauseRequested && job.phase === "exporting", cancelling: Boolean(controller?.signal.aborted) } };
    }
    if (message.command === "cancel" && job && controller && working.has(job.phase)) {
      controller.abort();
      return {};
    }
    if (message.command === "pause" && adapter.pause && job?.phase === "exporting") {
      pauseRequested = true;
      return {};
    }
    if (operation) throw new Error("An operation is already running.");
    if (message.command === "new") return clear();
    if (message.command === "invalidate" && !job) {
      await setState({});
      return {};
    }
    if (message.command === "preview" && !job) {
      return start(async (signal) => {
        const request = { tabId: message.tabId, input: message.input };
        await setState({ loading: true, request });
        const source = await adapter.preview(request.tabId, request.input);
        const review = { ...source, token: crypto.randomUUID(), tabId: request.tabId, input: request.input };
        if (source.direct) review.includeJson = message.includeJson;
        await setState({ review });
        if (message.approveIndividual && source.direct && source.items.length === 1
          && !source.items[0].metadataIssue) {
          await begin(review, {
            selected: [source.items[0].id], basename: source.basename, mode: "individual",
            includeJson: message.includeJson, directory: message.directory,
          }, signal);
        }
      });
    }
    if (message.command === "retry-metadata" && !job && adapter.zipMetadata) {
      const state = await getState();
      if (!state.review || state.review.token !== message.token) throw new Error("Fetch a fresh preview first.");
      return start(async () => {
        const { review } = state;
        await setState({ ...state, metadataLoading: true, error: null });
        try {
          const tabId = message.tabId ?? review.tabId;
          const source = await adapter.preview(tabId, review.input, review);
          await setState({ review: { ...review, ...source, tabId } });
        } catch (error) {
          await setState({ ...state, metadataLoading: false, error: error.message });
        }
      });
    }
    if (message.command === "review-metadata" && !job && adapter.metadataKinds.includes(message.kind)) {
      const state = await getState();
      const { review } = state;
      if (!review || review.token !== message.token) throw new Error("Fetch a fresh preview first.");
      const selected = new Set(message.selected);
      const items = review.items.filter(({ id }) => selected.has(id));
      if (!items.length) throw new Error("Select at least one item to export.");
      return start(async (signal) => {
        await setState({ ...state, reviewMetadata: { kind: message.kind, saving: true } });
        const directory = message.directory && await directoryStore.read("preference");
        const destination = directory?.name ?? (message.directory ? "Selected folder" : null);
        const file = {
          basename: archiveBasename(message.basename) || review.basename,
          destination, directoryKey: "preference",
        };
        try {
          const output = await saveMetadata(file, message.kind, { review, items }, signal);
          await setState({ ...state, reviewMetadata: output });
        } finally {
          await closeDelivery();
        }
      });
    }
    if (message.command === "start" && !job) {
      const { review } = await getState();
      if (!review || review.token !== message.token) throw new Error("Fetch a fresh preview first.");
      return start((signal) => begin(review, message, signal));
    }
    if (job && message.command === "use-default" && !working.has(job.phase)) {
      await mark(job, { destination: null });
      await directoryStore.remove("active");
      return {};
    }
    if (job && message.command === "partial" && job.phase === "partial-choice")
      return start((signal) => run(job, signal, { partial: true }));
    if (job && message.command === "retry-zip" && job.pendingArchive && !working.has(job.phase)) {
      if (message.excludeJson && job.phase !== "archive-metadata-failed")
        throw new Error("Review the current ZIP options before retrying.");
      return start(async (signal) => {
        if (message.excludeJson) await mark(job, { includeJson: false });
        await run(job, signal, { repack: true });
      });
    }
    if (job && message.command === "retry" && ["partial-choice", "partial", "paused", "failed", "cancelled", "interrupted"].includes(job.phase)) {
      return start(async (signal) => {
        if (message.tabId !== undefined) job.tabId = message.tabId;
        await run(job, signal);
      });
    }
    if (job && message.command === "metadata" && adapter.metadataKinds.includes(message.kind)
      && !working.has(job.phase)) return start(async (signal) => {
        await jobMetadata(job, message.kind, signal);
        await closeDelivery();
      });
    return {};
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message.target !== "export-worker") return;
    handle(message).then(respond, (error) => respond({ error: error.message }));
    return true;
  });
}
