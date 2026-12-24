/* Offline use, page side: starts sw.js, brings in new versions, and fills the "Use it offline" card.
   Kept apart from index.html's own script, so a fault there can't stop a fixed version from arriving. */
(() => {
const $ = id => document.getElementById(id), ua = navigator.userAgent;
const IOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const MACSAFARI = !IOS && /Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrom|Edg|Firefox/.test(ua);
const FIREFOX = /Firefox\//.test(ua);
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
// On a developer's own machine the kept copy would hide edits, so it's off there unless a test asks for it.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !window.ECGAINZ_OFFLINE_ON_LOCALHOST;
const CAN = "serviceWorker" in navigator && window.isSecureContext && !LOCAL;

let reg = null, ready = false, failed = false, prompt = null, touched = false, applying = false, others = 0, tries = 0;
for (const t of ["pointerdown", "keydown", "wheel", "touchstart", "drop"]) addEventListener(t, () => { touched = true; }, { capture: true, passive: true });
const busy = () => { try { return !!(window.ECGainzBusy && window.ECGainzBusy()); } catch (e) { return false; } };

/* ---------- new versions ---------- */
// A new version waits until it's safe. Untouched page: switch at once. Otherwise offer it, and never during a workout or unsaved work.
// The very first copy also passes through "waiting" for a moment; with no version in use yet, there is nothing to replace.
const newer = () => (reg && reg.active && reg.waiting) || null;
function useNew() {
  const w = newer(); if (!w || applying) return;
  applying = true;
  const again = setTimeout(() => { applying = false; }, 10000); // no answer: let the learner press again
  w.addEventListener("statechange", () => { if (w.state === "activated") location.reload(); });
  const ch = new MessageChannel();
  ch.port1.onmessage = e => { others = e.data.others; if (others) { clearTimeout(again); applying = false; } bar(); };
  w.postMessage({ type: "use-new-version" }, [ch.port2]);
}
function offer() { if (!newer()) return; if (!touched && !busy()) useNew(); bar(); }
function bar() {
  let b = $("newv");
  if (!newer() || busy() || !(touched || others)) { if (b) b.hidden = true; return; }
  if (!b) {
    b = document.createElement("div"); b.id = "newv"; b.setAttribute("role", "status");
    b.innerHTML = `<span></span><button class="pri">Update now</button>`; b.querySelector("button").onclick = useNew;
    document.body.appendChild(b);
  }
  const text = others ? "A new version is ready. Close your other ECGainz tabs, then update." : "A new version is ready.";
  if (b.firstChild.textContent !== text) b.firstChild.textContent = text;
  b.hidden = false;
}
const seen = w => w && w.addEventListener("statechange", () => {
  if (w.state === "activated") { ready = true; failed = false; }
  if (w.state === "redundant") { if (!ready) failed = true; if (tries++ < 5) setTimeout(check, 60e3); } // e.g. opened while an update was half published
  card(); offer();
});
// Registering again is harmless when it's already done, and is the retry when the first copy failed (no connection, a half-published update).
async function check() {
  if (!CAN) return;
  try {
    const r = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
    if (r !== reg) { reg = r; seen(r.installing); r.addEventListener("updatefound", () => seen(r.installing)); }
    if (r.active) ready = true;
  } catch (e) { if (!ready) failed = true; } // offline before the first copy, private window, or storage blocked
  card(); offer();
  // Not while the very first copy is being made: some browsers would make it twice and see the second as a new version.
  if (reg && reg.active && navigator.onLine !== false) reg.update().catch(() => {});
}

/* ---------- the "Use it offline" card ---------- */
const APART = where => `The installed app keeps its own packs and progress, apart from ${where}, so it starts empty. To move yours: on the Packs tab choose <b>Download backup</b> with your packs included, then in the installed app choose <b>Restore from a backup</b>. After that, use only the installed app, because the two don't update each other.`;
function card() {
  const c = $("offl"); if (!c) return;
  const status = ready ? "Ready. ECGainz opens and runs on this device without internet." :
    LOCAL ? "Off on this computer's test address." : !CAN || failed ? "Not available right now. ECGainz still works as usual while you're online." : "Getting ready. Keep this page open and stay online for a moment.";
  let how;
  if (installed()) how = IOS || MACSAFARI ? "You're using the installed app. It keeps its own packs and progress, apart from the browser. Used ECGainz in the browser first? Download a backup there, then restore it here on the Packs tab." : "You're using the installed app.";
  else if (IOS) how = `<b>Install it:</b> open the Share menu, then <b>Add to Home Screen</b>. ${APART("Safari")}`;
  else if (MACSAFARI) how = `<b>Install it:</b> in the menu bar choose File, then <b>Add to Dock</b>. ${APART("Safari")}`;
  else if (FIREFOX) how = "There's nothing to install: open this same address without internet.";
  else how = `${prompt ? "" : "<b>Install it:</b> look for Install or Add to Home screen in the browser's menu. "}The installed app shares packs and progress with this browser.`;
  const lose = (IOS || MACSAFARI) && !installed() ? "Safari can delete a website's data, including your packs and progress, after 7 days of using Safari without opening the site. Apple says it doesn't expect this to happen to an app on the Home Screen. Either way, keep a backup." : "Clearing this browser's data also clears your packs and progress, so keep a backup.";
  c.innerHTML = `<h3 style="margin:0 0 8px;font-size:19px">Use it offline</h3><p id="offs" role="status"><b>${status}</b></p>
   ${prompt && !installed() ? `<p><button class="pri" id="offi">Install the app</button></p>` : ""}
   <p class="small">${how}</p><p class="small muted">${lose}</p>
   <p class="small muted">New versions arrive when you open the app online. They never interrupt a workout.</p>`;
  if ($("offi")) $("offi").onclick = async () => { const p = prompt; prompt = null; try { await p.prompt(); } catch (e) {} card(); };
}
addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; card(); });
addEventListener("appinstalled", () => { prompt = null; card(); });

/* ---------- start ---------- */
// For the workout page's "No packs yet": an installed app on Apple devices starts empty even if Safari has your packs.
window.ECGainzStartsEmpty = () => installed() && (IOS || MACSAFARI);
function start() {
  card();
  if (installed() && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the browser not to clear packs when space runs low
  if (!CAN) return;
  check();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  addEventListener("online", check);
  setInterval(check, 30 * 60e3);
  setInterval(offer, 1000); // waits for a workout or unsaved work to finish, or for another tab to close
}
if (document.readyState === "complete") start(); else addEventListener("load", start);
})();
