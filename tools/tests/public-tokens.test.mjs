import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { readPublicTokens } from "../../frontend/src/styles/publicTokens.mjs";

const require = createRequire(
  new URL("../../frontend/package.json", import.meta.url),
);
const sass = require("sass");
const root = new URL("../../", import.meta.url);
const tokenFile = new URL("frontend/src/styles/tokens.css", root);
const tokens = readPublicTokens()
process.env.NEXT_PUBLIC_API_URL = 'http://127.0.0.1:1';

test("actual Sass breakpoint rules and browser image sizes share the public tokens", async () => {
  process.env.NEXT_PUBLIC_API_URL = "http://127.0.0.1:1";
  const { default: config } = await import("../../frontend/next.config.mjs");
  const browserBreakpoints = JSON.parse(config.env.NEXT_PUBLIC_BREAKPOINTS);
  assert.deepEqual(browserBreakpoints, tokens.breakpoints);
  assert.deepEqual(JSON.parse(config.env.NEXT_PUBLIC_FEATURED_COVER_SIZES), {
    home: "(min-width: 1001px) min(620px, calc(50vw - 40px)), min(620px, calc(50vw - 32px))",
    collection: "calc(min(50vw, 620px) - 36px)",
  });

  const { additionalData, loadPaths } = config.sassOptions;
  const url = new URL(
    "frontend/src/components/HikeCard/HikeCard.module.scss",
    root,
  );
  const { css } = sass.compileString(
    additionalData + "\n" + readFileSync(url, "utf8"),
    {
      url,
      loadPaths,
    },
  );
  for (const name of ["tablet", "desktop"]) {
    assert.ok(
      css.includes("@media (width >= " + browserBreakpoints[name] + ")"),
    );
    assert.ok(
      css.includes("@media (width < " + browserBreakpoints[name] + ")"),
    );
  }
  assert.throws(
    () =>
      sass.compileString(
        additionalData +
          "\n@include viewport.from(absent) { a { color: red } }",
        {
          loadPaths,
        },
      ),
    /Unknown public breakpoint: absent/,
  );
});

test("named container queries compile using the canonical layout token", async () => {
  const { default: config } = await import("../../frontend/next.config.mjs");
  const { additionalData, loadPaths } = config.sassOptions;
  const url = new URL(
    "frontend/src/app/[locale]/components/FeaturedFilm/FeaturedFilm.module.scss",
    root,
  );
  const { css } = sass.compileString(
    additionalData + "\n" + readFileSync(url, "utf8"),
    {
      url,
      loadPaths,
    },
  );
  assert.ok(
    css.includes(
      "@container film-actions (width >= " +
        tokens.values.get("container-feature-actions") +
        ")",
    ),
  );
  assert.throws(
    () =>
      sass.compileString(
        additionalData +
          "\n@include viewport.container(film-actions, absent) { a { display: flex } }",
        { loadPaths },
      ),
    /Unknown public container size: absent/,
  );
});

test("malformed public layout tokens fail before rendering", () => {
  const css = readFileSync(tokenFile, "utf8");
  assert.throws(
    () => readPublicTokens(css.replace("--breakpoint-tablet:", "--removed:")),
    /--breakpoint-tablet/,
  );
  assert.throws(
    () =>
      readPublicTokens(
        css.replace("--container-page: 1240px", "--container-page: auto"),
      ),
    /--container-page/,
  );
});

test("map and artwork readers resolve the same palette from outside the repository", () => {
  const colors = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        "import json; from knut_vandrar_backend.maps.config import load_config; print(json.dumps(load_config()[2]))",
      ],
      {
        cwd: tmpdir(),
        env: {
          PATH: process.env.PATH,
          PYTHONPATH: fileURLToPath(new URL("backend/src", root)),
        },
        encoding: "utf8",
      },
    ),
  );
  const overlay = JSON.parse(
    readFileSync(new URL("maps/config.json", root), "utf8"),
  ).overlay;
  for (const [name, value] of Object.entries(overlay)) {
    if (name.endsWith("Token") && value !== "paper") {
      assert.equal(colors[value], tokens.values.get("color-" + value), name);
    }
  }
  assert.equal(colors.cream, tokens.values.get("color-cream"));
  assert.equal(colors.paper, "#fefcf9"); // 25% cream in white, using sRGB channels.
});
