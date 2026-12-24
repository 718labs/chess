import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

test("manifest is installable-shaped", () => {
  const m = JSON.parse(readFileSync(new URL("../manifest.webmanifest", import.meta.url)));
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, ".");
  const sizes = m.icons.map((i) => i.sizes + ":" + i.purpose);
  assert.ok(sizes.includes("192x192:any"));
  assert.ok(sizes.includes("512x512:any"));
  assert.ok(sizes.includes("512x512:maskable"));
  for (const icon of m.icons) assert.ok(existsSync(new URL("../" + icon.src.replace("./", ""), import.meta.url)), icon.src);
});

test("index wires manifest, icons, versioned assets; sw cache matches", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /rel="manifest"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /Install on your phone/);
  const v = html.match(/\?v=([\w-]+)/)[1];
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.ok(sw.includes("chess-" + v));
  assert.ok(sw.includes("?v=" + v));
  for (const f of ["favicon.ico", "favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "maskable-512.png"])
    assert.ok(existsSync(new URL("../" + f, import.meta.url)), f);
});

test("input is unified Pointer Events; hover gated to fine pointers", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(app, /pointerdown/);
  // Drag-and-drop regression: release resolves destination and moves.
  assert.match(app, /pointerup/);
  assert.match(app, /squareFromPoint/);
  assert.match(readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8"),
    /\.square \{[^}]*touch-action: none/);
  const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(css, /overflow-x: hidden/);
});

test("pieces are original in-code SVG, no chess font glyphs", () => {
  const pieces = readFileSync(new URL("../src/pieces.js", import.meta.url), "utf8");
  assert.match(pieces, /<svg/);
  assert.doesNotMatch(pieces + readFileSync(new URL("../index.html", import.meta.url), "utf8"),
    /[♔-♟]/);
});
