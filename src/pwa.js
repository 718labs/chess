// PWA: service-worker registration + install affordance (718labs games).
const GAME = "chess";
const DISMISS_KEY = GAME + "-pwa-install-dismissed";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

const standalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;
let deferredPrompt = null;

function dismissed() {
  try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
}
function rememberDismissed() {
  try { localStorage.setItem(DISMISS_KEY, "1"); } catch {}
}

function showHint(mode) {
  if (standalone || dismissed() || document.getElementById("pwa-install-hint")) return;
  const bar = document.createElement("div");
  bar.id = "pwa-install-hint";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Install app");
  bar.style.cssText =
    "position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;max-width:480px;margin:0 auto;" +
    "display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:16px;" +
    "background:rgba(15,23,42,.96);color:#F8FAFC;border:1px solid rgba(52,211,153,.45);" +
    "box-shadow:0 12px 32px rgba(0,0,0,.35);font:500 14px/1.35 Inter,system-ui,sans-serif";
  const text = document.createElement("span");
  text.style.flex = "1";
  text.textContent =
    mode === "ios"
      ? "Install Chess: tap Share, then Add to Home Screen."
      : "Install Chess for full-screen, offline play.";
  bar.appendChild(text);
  if (mode === "prompt") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Install app";
    btn.style.cssText =
      "border:0;border-radius:999px;padding:8px 14px;background:#10B981;color:#06281c;" +
      "font:700 14px Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap";
    btn.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch {}
      deferredPrompt = null;
      bar.remove();
    });
    bar.appendChild(btn);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Dismiss install hint");
  close.textContent = "\u00d7";
  close.style.cssText =
    "border:0;background:transparent;color:#94A3B8;font-size:20px;line-height:1;cursor:pointer;padding:4px";
  close.addEventListener("click", () => { rememberDismissed(); bar.remove(); });
  bar.appendChild(close);
  document.body.appendChild(bar);
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredPrompt = event;
  showHint("prompt");
});
window.addEventListener("appinstalled", () => {
  rememberDismissed();
  document.getElementById("pwa-install-hint")?.remove();
});
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
if (isIOS && !standalone) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => showHint("ios"));
  } else {
    showHint("ios");
  }
}
