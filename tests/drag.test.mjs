// Simulated pointer-sequence regression test for drag input.
//
// Root cause of the live drag failure (chess01–03): pointerdown called
// render(), which replaced every square button — including the pressed one.
// Disconnecting the active pointer's target strands the pointer: move/up
// are dispatched to the detached node and never bubble to board/window, and
// setPointerCapture on the board (called after the mutation, inside
// try/catch) could not rescue it. Click-click worked because every press
// is a fresh hit test. Fix: squares are persistent nodes updated in place,
// capture is taken before any DOM mutation, and move/up/cancel listeners
// live on window. This test drives the real app.js through a minimal DOM
// shim and asserts node identity survives pickup, the ghost appears, and a
// window-dispatched move/up completes the move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

class El {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parent = null;
    this.dataset = {};
    this.style = {};
    this._classes = new Set();
    this._listeners = new Map();
    this._html = "";
    this.textContent = "";
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.scrollTop = 0;
    this.scrollHeight = 0;
    const self = this;
    this.classList = {
      add: (...c) => c.forEach((x) => self._classes.add(x)),
      remove: (...c) => c.forEach((x) => self._classes.delete(x)),
      toggle: (c, force) => (force ? self._classes.add(c) : self._classes.delete(c)),
      contains: (c) => self._classes.has(c),
    };
  }
  get className() { return [...this._classes].join(" "); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); if (!v) this.children = []; }
  appendChild(child) {
    if (child.parent) child.parent.children = child.parent.children.filter((c) => c !== child);
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  contains(el) { for (let n = el; n; n = n.parent) if (n === this) return true; return false; }
  closest(sel) { for (let n = this; n; n = n.parent) if (matches(n, sel)) return n; return null; }
  setAttribute(k, v) { this[k] = v; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 800 }; }
  setPointerCapture() {}
  focus() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (el) => { for (const c of el.children) { if (matches(c, sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}
function matches(el, sel) {
  return sel.split(",").some((part) => {
    part = part.trim();
    const attr = part.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
    if (attr) {
      const key = attr[1].startsWith("data-")
        ? el.dataset[attr[1].slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())]
        : el[attr[1]];
      return attr[2] === undefined ? key !== undefined : String(key) === attr[2];
    }
    return part.split(".").filter(Boolean).every((c) => el._classes.has(c));
  });
}

// Build the document from the real index.html ids.
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const byId = new Map();
const body = new El("body");
for (const m of html.matchAll(/ id="([\w-]+)"/g)) {
  const el = new El(m[1].endsWith("dialog") ? "dialog" : "div");
  el.id = m[1];
  byId.set(m[1], el);
  body.appendChild(el);
}
const windowListeners = new Map();
globalThis.window = globalThis;
globalThis.addEventListener = (type, fn) => {
  if (!windowListeners.has(type)) windowListeners.set(type, []);
  windowListeners.get(type).push(fn);
};
globalThis.document = {
  body,
  documentElement: new El("html"),
  activeElement: null,
  getElementById: (id) => byId.get(id),
  createElement: (tag) => new El(tag),
  querySelectorAll: (sel) => body.querySelectorAll(sel),
};
globalThis.localStorage = {
  _m: new Map(),
  getItem(k) { return this._m.get(k) ?? null; },
  setItem(k, v) { this._m.set(k, String(v)); },
};

await import("../src/app.js");

const board = byId.get("board");
const sqEl = (s) => board.querySelector(`[data-sq="${s}"]`);
function dispatch(type, x, y, target) {
  const e = {
    type, clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: "mouse",
    target, preventDefault() {},
  };
  for (let n = target; n; n = n.parent)
    for (const fn of n._listeners.get(type) || []) fn(e);
  for (const fn of windowListeners.get(type) || []) fn(e);
}

test("drag e2->e4: persistent square, ghost on move, window up completes move", () => {
  const e2 = sqEl(52);
  dispatch("pointerdown", 450, 650, e2);
  // Regression: pickup must not replace the pressed square node.
  assert.equal(sqEl(52), e2, "pressed square node replaced during pointerdown");
  assert.ok(e2.classList.contains("selected"));
  const ghost = body.querySelector(".drag-ghost");
  assert.ok(ghost, "ghost created on pickup");
  assert.equal(ghost.hidden, true);
  // Move/up dispatched on window (capture retargeting / outside board path).
  dispatch("pointermove", 450, 550, body);
  assert.equal(ghost.hidden, false, "ghost visible during drag");
  assert.match(ghost.style.transform, /translate\(450px, 550px\)/);
  dispatch("pointermove", 450, 450, body);
  dispatch("pointerup", 450, 450, body);
  assert.equal(body.querySelector(".drag-ghost"), null, "ghost removed on drop");
  assert.match(byId.get("history").children[0].innerHTML, /e4/);
  assert.equal(byId.get("turn-label").textContent, "Black to move");
});

test("click-click still works after drag (e7->e5)", () => {
  dispatch("pointerdown", 450, 150, sqEl(12));
  dispatch("pointerup", 450, 150, body);
  assert.ok(sqEl(12).classList.contains("selected"));
  dispatch("pointerdown", 450, 350, sqEl(28));
  dispatch("pointerup", 450, 350, body);
  assert.match(byId.get("history").children[0].innerHTML, /e5/);
  assert.equal(byId.get("turn-label").textContent, "White to move");
});

test("illegal drag snaps back, selection kept", () => {
  dispatch("pointerdown", 350, 650, sqEl(51)); // d2
  dispatch("pointermove", 350, 350, body);     // d5, illegal for a pawn
  dispatch("pointerup", 350, 350, body);
  assert.equal(byId.get("turn-label").textContent, "White to move");
  assert.ok(sqEl(51).classList.contains("selected"));
});
