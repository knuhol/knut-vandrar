import test from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { mkdtemp, cp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const stage = await mkdtemp(join(tmpdir(), "kv63-unit-"));
await mkdir(join(stage, "garmin"));
await cp(new URL("../garmin-connect-extension/activities.js", import.meta.url), join(stage, "garmin", "activities.js"));
await cp(new URL("../route-export-shared/", import.meta.url), join(stage, "garmin", "shared"), { recursive: true });
const activityUrl = pathToFileURL(join(stage, "garmin", "activities.js"));
const { collectActivities, dateRange, gapBefore, referenceSummary, summaryText } = await import(activityUrl);
const { archiveBasename, archiveMember, exportMode, jsonPlacement, metricTotals, suffixName } = await import(new URL("./shared/export-files.js", activityUrl));
const { makeZip } = await import(new URL("./shared/zip.js", activityUrl));
const { availableSuffix, directoryStore, writeInDirectory } = await import(new URL("./shared/local-files.js", activityUrl));
const { mountExport } = await import(new URL("./shared/popup.js", activityUrl));
const plotPath = join(stage, "plotaroute");
await cp(new URL("../plotaroute-extension/", import.meta.url), plotPath, { recursive: true });
await cp(new URL("../route-export-shared/", import.meta.url), join(plotPath, "shared"), { recursive: true });
const { compatibleFields, parseSourceMetric, reviewTotals, sourceReports } =
  await import(pathToFileURL(join(plotPath, "source-metrics.js")));
globalThis.chrome = { runtime: { onMessage: { addListener() {} } } };
const { plotaroute, responseFilename } = await import(pathToFileURL(join(plotPath, "source.js")));
delete globalThis.chrome;
await rm(stage, { recursive: true });

function hike(activityId, startTimeLocal, fields = {}) {
  return {
    activityId, startTimeLocal, activityName: "Hike " + activityId,
    activityType: { typeKey: "hiking" }, distance: 1000, elevationGain: 12.5,
    ...fields,
  };
}

test("Review renders the selection hint only while the selection is empty", async (t) => {
  function node() {
    return {
      children: [], events: {}, content: "",
      append(...children) {
        // The DOM converts non-node children, including null, to text.
        this.children.push(...children.map((child) => typeof child === "object" && child !== null ? child : String(child)));
      },
      replaceChildren(...children) { this.children = []; this.append(...children); },
      setAttribute(key, value) { this[key] = value; },
      addEventListener(event, callback) { this.events[event] = callback; },
      after() {},
      get textContent() { return this.content + this.children.map((child) => child.textContent ?? child).join(""); },
      set textContent(value) { this.content = value; },
    };
  }
  function find(root, matches) {
    if (typeof root !== "object") return undefined;
    if (matches(root)) return root;
    return root.children.map((child) => find(child, matches)).find(Boolean);
  }

  const elements = { main: node(), header: node(), h1: node() };
  const review = { token: "preview", items: [{ id: "1", name: "Hike" }] };
  const previousDocument = globalThis.document;
  const previousChrome = globalThis.chrome;
  globalThis.document = { querySelector: (name) => elements[name], createElement: node };
  globalThis.chrome = {
    tabs: { query: async () => [] },
    runtime: { sendMessage: async () => ({ review }) },
    storage: {
      local: { get: async () => ({}) },
      session: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener() {} },
    },
  };
  t.after(() => {
    globalThis.document = previousDocument;
    globalThis.chrome = previousChrome;
  });
  t.mock.method(directoryStore, "read", async () => null);
  await mountExport({
    title: "Downloader", reviewTitle: "Review", itemDetails: () => "",
    context: () => null, totals: () => ({}), metadata: [],
  });

  const stats = find(elements.main, (element) => element["aria-live"] === "polite");
  const click = (label) => find(elements.main, (element) => element.events.click && element.textContent === label).events.click();
  const hint = "Select at least one file to export.";
  assert.equal(stats.children.length, 2);
  assert.doesNotMatch(stats.textContent, /null|undefined/);
  click("Clear selection");
  assert.equal(stats.children.at(-1).textContent, hint);
  click("Select all");
  assert.equal(stats.children.length, 2);
  assert.doesNotMatch(stats.textContent, /null|undefined|Select at least one/);
});

test("filters and deduplicates all pages by Garmin's inclusive local calendar dates", async () => {
  const calls = [];
  const waits = [];
  const pages = [
    [hike(90, "2026-04-29 23:59:59"), hike(30, "2026-05-31 23:59:59"), hike(2, "2026-04-30 00:01:00")],
    [hike(2, "2026-04-30 00:01:00"), hike(7, "2026-05-01 10:00:00", { activityType: { typeKey: "walking" } }),
      hike(22, "2026-05-01 09:00:00", { distance: 0, elevationGain: null }), hike(60, "2026-06-01 00:00:00")],
    [],
  ];
  const range = dateRange("2026-04-30", "2026-05-31");
  const items = await collectActivities(range, async (parameters) => {
    calls.push(parameters);
    return pages.shift();
  }, async (ms) => waits.push(ms));
  assert.deepEqual(calls.map(({ start }) => start), [0, 3, 7]);
  assert.ok(calls.every(({ endDate }) => endDate === "2026-06-01"));
  assert.deepEqual(waits, [500, 500]);
  assert.deepEqual(items.map(({ id }) => id), ["2", "22", "30"]);
  assert.equal(items[0].filename, "activity_2.gpx");
  assert.deepEqual(metricTotals(items, ["distance", "ascent", "descent"]), {
    distance: { value: 2000, missing: 0 },
    ascent: { value: 25, missing: 1 },
    descent: { value: null, missing: 3 },
  });
  assert.equal(gapBefore("2026-04-30", "2026-05-02"), "No hiking activities on 2026-05-01");
  const summary = referenceSummary({ range, items }, items.slice(0, 2), {
    2: { saved: true }, 22: { error: "Expired" },
  });
  assert.equal(summary.matched.count, 3);
  assert.equal(summary.selected.count, 2);
  assert.equal(summary.exported.count, 1);
  assert.deepEqual(summary.failed, [{ id: "22", error: "Expired" }]);
  assert.match(summaryText(summary), /Exported GPX files: 1/);
});

test("supports one-day and leap-day ranges, rejects invalid dates and duplicate-only pages", async () => {
  assert.equal(dateRange("2024-02-29", "2024-02-29").endExclusive, "2024-03-01");
  assert.throws(() => dateRange("2026-02-29", "2026-03-01"), /valid start and end date/);
  assert.throws(() => dateRange("2026-08-29", "2026-08-28"), /valid start and end date/);
  const range = dateRange("2026-08-29", "2026-08-29");
  await assert.rejects(collectActivities(range, async () => [hike(1, "2026-08-29 00:00:00")], async () => {}), /repeated/);
});

test("assigns safe distinct root filenames and retains explicit delivery preference", () => {
  assert.equal(archiveBasename(" ../NUL.zip "), "_NUL");
  assert.equal(archiveBasename("Treparksmötet : // Åäö län.zip"), "Treparksmötet Åäö län");
  assert.equal(archiveMember("Activity Ö.gpx", 1, 1200), "0002_Activity Ö.gpx");
  assert.equal(suffixName("Activity Ö.gpx", 2), "Activity Ö (2).gpx");
  assert.equal(exportMode(undefined, 1), "individual");
  assert.equal(exportMode(undefined, 2), "zip");
  assert.equal(exportMode("individual", 2), "individual");
});

test("writes ordered UTF-8 ZIP entries with original GPX bytes, compression and no sidecars", async () => {
  const first = Buffer.from('<?xml version="1.0"?>\r\n<gpx>' + '<trkpt lat="59" lon="18"/>'.repeat(80) + '</gpx>');
  const second = Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from("<gpx/>")]);
  const entries = [
    { filename: "001_Early Ö.gpx", blob: new Blob([first]) },
    { filename: "002_Late.gpx", blob: new Blob([second]) },
  ];
  const contents = Buffer.from(await (await makeZip(entries)).arrayBuffer());
  let offset = 0;
  for (const [index, original] of [first, second].entries()) {
    assert.equal(contents.readUInt32LE(offset), 0x04034b50);
    assert.ok(contents.readUInt16LE(offset + 6) & 0x800);
    const method = contents.readUInt16LE(offset + 8);
    const packed = contents.readUInt32LE(offset + 18);
    const nameSize = contents.readUInt16LE(offset + 26);
    const dataStart = offset + 30 + nameSize;
    assert.equal(contents.toString("utf8", offset + 30, dataStart), entries[index].filename);
    const raw = contents.subarray(dataStart, dataStart + packed);
    assert.deepEqual(method === 8 ? inflateRawSync(raw) : raw, original);
    offset = dataStart + packed;
  }
  assert.equal(contents.readUInt32LE(offset), 0x02014b50);
  assert.equal(contents.readUInt8(offset + 5), 3);
  assert.equal(contents.readUInt32LE(offset + 38), (0o100644 << 16) >>> 0);
  assert.ok(contents.readUInt16LE(offset + 8) & 0x800);
  assert.equal(contents.readUInt16LE(contents.length - 12), entries.length);
  assert.deepEqual(Buffer.from(await (await makeZip(entries)).arrayBuffer()), contents);
  await assert.rejects(makeZip([entries[0], entries[0]]), /unique/);
});


test("finds a shared collision suffix and rejects revoked or occupied destinations", async () => {
  const blob = new Blob(["route"]);
  const directory = {
    async *keys() { yield "WIld.zip"; yield "wild (1).txt"; },
    async queryPermission() { return "granted"; },
    async getFileHandle() { return {}; },
  };
  assert.equal(await availableSuffix(directory, ["wild.zip", "wild.txt"]), 2);
  await assert.rejects(writeInDirectory(directory, "wild.zip", blob), /already uses this name/);
  const revoked = { queryPermission: async () => "denied" };
  await assert.rejects(writeInDirectory(revoked, "wild.zip", blob), /Folder access expired/);
});


test("chooses source-specific locations for explicitly approved JSON", () => {
  assert.equal(jsonPlacement("zip", false), "separate");
  assert.equal(jsonPlacement("individual", false), "separate");
  assert.equal(jsonPlacement("individual", true), "separate");
  assert.equal(jsonPlacement("zip", true), "archive");
});

test("parses Plotaroute detail fields without losing source precision or treating failures as blanks", () => {
  const fields = { Distance: "10.684 miles", Ascent: "1,050 feet (113 per mile)", Descent: "358m (22 per km)" };
  const reports = sourceReports(fields);
  assert.equal(reports.distance.value, 10.684 * 1609.344);
  assert.equal(reports.ascent.value, 1050 * 0.3048);
  assert.equal(reports.descent.value, 358);
  assert.deepEqual(compatibleFields(fields, reports), {
    Distance: "10.684 mi", Ascent: "1050 ft", Descent: "358 m",
  });
  assert.equal(parseSourceMetric("—", "ascent").status, "unreported");
  assert.equal(parseSourceMetric("1050 metres?", "ascent").status, "unreadable");
  assert.equal(sourceReports({}, true).ascent.status, "failed");
});

test("uses precise route distances, matched collection ascent and safe subset coverage", () => {
  const fields = [
    { Distance: "9.270 miles", Ascent: "1050 feet (113 per mile)", Descent: "604 feet (65 per mile)" },
    { Distance: "10.684 miles", Ascent: "705 feet (66 per mile)", Descent: "794 feet (74 per mile)" },
    { Distance: "10.545 miles", Ascent: "1289 feet (122 per mile)", Descent: "1611 feet (153 per mile)" },
  ];
  const items = fields.map((fields) => {
    const reports = sourceReports(fields);
    return { reports, metrics: Object.fromEntries(Object.entries(reports).map(([key, r]) => [key, r.value])) };
  });
  const review = { items, collectionReports: sourceReports({ Distance: "30.50 miles", Ascent: "3044 ft" }) };
  const all = reviewTotals(items, review);
  assert.equal((all.distance.value / 1000).toFixed(2), "49.08");
  assert.equal(all.ascent.value.toFixed(0), "928");
  assert.equal(all.ascent.basis, "Collection total");
  assert.equal(all.descent.value.toFixed(0), "917");
  const subset = reviewTotals([items[1]], review);
  assert.equal(subset.distance.value, 10.684 * 1609.344);
  assert.equal(subset.ascent.value, 705 * 0.3048);
  const unreadable = { reports: sourceReports({ Ascent: "unknown unit" }), metrics: { distance: null, ascent: null } };
  const subsetFailure = reviewTotals([unreadable], review);
  assert.deepEqual(subsetFailure.ascent, { value: null, missing: 0, unreadable: 1, failed: 0, approximate: 0 });
});

test("preserves Unicode in source filenames and in the embedded manifest for a selected subset", () => {
  assert.equal(responseFilename("attachment; filename*=UTF-8''Treparksm%C3%B6tet%20%C3%A5%C3%A4%C3%B6.gpx",
    "Treparksmötet åäö.gpx", "GPX"), "Treparksmötet åäö.gpx");
  assert.equal(responseFilename('attachment; filename="TreparksmÃ¶tet.gpx"', "Treparksmötet.gpx", "GPX"), "Treparksmötet.gpx");
  const items = [1, 2, 3].map((stage) => ({
    id: String(stage), order: stage - 1, sourceId: String(100 + stage),
    filename: `Treparksmötet ${stage}.gpx`,
    fields: { RouteName: `Treparksmötet ${stage}`, Distance: "10.50 mi", Ascent: "705 ft" },
  }));
  const review = {
    id: "20887", url: "https://www.plotaroute.com/routecollection/20887", title: "Treparksmötet",
    names: items.map((item) => item.fields.RouteName),
  };
  const selected = [items[0], items[2]];
  const results = { 1: { member: "001_Treparksmötet 1.gpx" }, 3: { member: "002_Treparksmötet 3.gpx" } };
  const zip = JSON.parse(plotaroute.metadata("json", { review, items: selected, results, archive: true }));
  assert.deepEqual(zip.collection.route_names, ["Treparksmötet 1", "Treparksmötet 3"]);
  assert.deepEqual(zip.routes.map((route) => [route.source_id, route.source_order, route.filename]), [
    ["101", 0, "001_Treparksmötet 1.gpx"], ["103", 1, "002_Treparksmötet 3.gpx"],
  ]);
  const preview = JSON.parse(plotaroute.metadata("json", { review, items: selected }));
  assert.deepEqual(preview.collection.route_names, review.names);
  assert.deepEqual(preview.routes.map((route) => route.filename), selected.map((item) => item.filename));
  assert.deepEqual(preview.routes.map((route) => route.source_order), [0, 2]);
  assert.throws(() => plotaroute.metadata("json", { review, items: [{ ...items[0], metadataIssue: "Failed" }] }), /Retry/);
});

test("embeds a single route reference using the exact ZIP member name", () => {
  const review = { direct: true };
  const item = {
    id: "101", order: 0, sourceId: "101", filename: "Åsöleden.gpx",
    fields: { RouteName: "Åsöleden", Distance: "10.50 mi", Ascent: "705 ft" },
  };
  const member = archiveMember(item.filename, 0, 1);
  const results = { 101: { member } };
  const embedded = JSON.parse(plotaroute.metadata("json", { review, items: [item], results, archive: true }));
  assert.deepEqual(embedded, { source_id: "101", source_order: 0, filename: member, metadata: item.fields });
  const standalone = JSON.parse(plotaroute.metadata("json", { review, items: [item] }));
  assert.equal(standalone.filename, item.filename);
});
