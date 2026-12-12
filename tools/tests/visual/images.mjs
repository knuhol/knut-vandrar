import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const hike = "/en/hikes/juniper";
const cover = "header[data-header-backdrop] picture img";

function measure(image) {
  const { x, y, width, height } = image.getBoundingClientRect();
  return {
    bounds: { x: x + scrollX, y: y + scrollY, width, height },
    scrollY,
    opacity: Number(getComputedStyle(image).opacity),
    decodedWidth: image.naturalWidth,
  };
}

async function trial(page, { navigate, expected, initialScroll, animates }) {
  const requests = [];
  const selected = new URL(expected);
  const isCover = (url) =>
    url.origin === selected.origin && url.pathname === selected.pathname;
  const gate = Promise.withResolvers();
  // Routing also disables Chromium's HTTP cache, giving reloads a real, delayed transfer.
  await page.route(isCover, async (route) => {
    requests.push(route.request().url());
    await gate.promise;
    await route.continue();
  });

  try {
    const [navigation] = await Promise.all([
      navigate(),
      page.waitForRequest((request) => isCover(new URL(request.url()))),
    ]);
    assert.equal(navigation?.status(), 200, "hike navigation");
    const image = page.locator(cover);
    // With scripting disabled, Chromium does not run animation frame callbacks.
    if (animates) {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      });
    }
    const before = await image.evaluate(measure);
    assert.equal(before.decodedWidth, 0, "cover bytes must still be held");
    assert.ok(
      before.bounds.width > 0 && before.bounds.height > 0,
      "reserve masthead space",
    );
    assert.equal(
      before.opacity,
      animates ? 0 : 1,
      "cover opacity before bytes arrive",
    );
    assert.ok(
      Math.abs(before.scrollY - initialScroll) <= 1,
      `scroll before bytes: ${JSON.stringify(before)}; expected ${initialScroll}`,
    );
    const picture = await image.evaluate((img) => {
      const source = [
        ...img.closest("picture").querySelectorAll("source"),
      ].find((item) => matchMedia(item.media).matches);
      return {
        selected: new URL(source?.srcset || img.src, document.baseURI).href,
        priority: img.fetchPriority,
        loading: img.loading,
      };
    });
    assert.equal(
      picture.selected,
      expected,
      "picture markup must select the API variant",
    );
    assert.equal(picture.priority, "high", "cover fetch priority");
    assert.equal(picture.loading, "eager", "cover loading");

    const transferred = page.waitForResponse(
      (response) => response.url() === expected,
    );
    gate.resolve();
    const response = await transferred;
    assert.equal(response.status(), 200, "selected cover transfer");
    const bytes = await response.body();
    const digest = createHash("sha256").update(bytes).digest("hex");
    assert.equal(
      digest,
      selected.searchParams.get("v"),
      "version must identify the served bytes",
    );
    assert.equal(
      await response.headerValue("etag"),
      '"' + digest + '"',
      "versioned cover ETag",
    );
    await page.waitForLoadState("load");
    if (animates) {
      await page.waitForFunction((selector) => {
        const image = document.querySelector(selector);
        return image && getComputedStyle(image).opacity === "1";
      }, cover);
    }
    const after = await image.evaluate(measure);
    assert.ok(after.decodedWidth > 0, "selected image must decode");
    assert.equal(
      await image.evaluate((img) => img.currentSrc),
      expected,
      "browser-selected cover",
    );
    assert.deepEqual(
      requests,
      [expected],
      "one selected cover request, including preloads",
    );
    for (const [dimension, value] of Object.entries(before.bounds)) {
      assert.ok(
        Math.abs(after.bounds[dimension] - value) <= 1,
        "cover bounds changed: " + dimension,
      );
    }
    assert.ok(
      Math.abs(after.scrollY - initialScroll) <= 1,
      "scroll moved during image delivery",
    );
    assert.equal(after.opacity, 1, "completed cover opacity");
    return {
      picture,
      requests,
      bytes: bytes.length,
      sha256: digest,
      cacheControl: await response.headerValue("cache-control"),
      initialScroll,
      before,
      after,
    };
  } finally {
    gate.resolve();
    await page.unroute(isCover);
  }
}

export async function checkImages(browser, origin, api) {
  const metadata = await fetch(new URL("/api/hikes/en/juniper", api));
  assert.equal(metadata.status, 200, "synthetic Juniper metadata");
  const { cover_sources: sources } = await metadata.json();
  assert.ok(
    sources?.mobile && sources.desktop,
    "synthetic Juniper needs both cover variants",
  );
  const results = {};
  for (const [name, variant] of [
    ["desktop", "desktop"],
    ["mobile", "mobile"],
    ["reduced-motion", "mobile"],
    ["no-script", "mobile"],
  ]) {
    const mobile = variant === "mobile";
    const animates = name === "desktop" || name === "mobile";
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1600, height: 900 },
      deviceScaleFactor: 1,
      hasTouch: mobile,
      javaScriptEnabled: name !== "no-script",
      reducedMotion: name === "reduced-motion" ? "reduce" : "no-preference",
      serviceWorkers: "block",
    });
    console.log("Checking cover delivery", name);
    let stage = "cold";
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const url = new URL(sources[variant], api);
      const expected = new URL(url.pathname + url.search, api).href;
      // Measure the scriptless document itself with caching disabled. The canonical
      // no-script navigation is exercised separately, with normal browser caching.
      const target = new URL(hike, origin);
      if (name === "no-script") target.searchParams.set("render", "complete");
      const navigation = { waitUntil: "domcontentloaded" };
      const run = (navigate, initialScroll) =>
        trial(page, { navigate, expected, initialScroll, animates });
      const evidence = {
        cold: await run(() => page.goto(target.href, navigation), 0),
      };
      if (animates) {
        stage = "reload from top";
        evidence.reloadTop = await run(() => page.reload(navigation), 0);
        stage = "reload from a saved scroll position";
        const saved = await page.evaluate(() => {
          window.scrollTo({ top: 320, behavior: "instant" });
          return window.scrollY;
        });
        assert.ok(saved > 0, "fixture must allow scrolling");
        evidence.reloadScrolled = await run(
          () => page.reload(navigation),
          saved,
        );
      }
      results[name] = evidence;
    } catch (error) {
      throw new Error(`Hike cover, ${name}, ${stage}: ${error.message}`, {
        cause: error,
      });
    } finally {
      await context.close();
    }
  }
  return results;
}
