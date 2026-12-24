// Calipers: two lines you drag over an ECG to measure an interval (and its rate) or a height.
// Positions are kept in picture units (pixels of a scan, millimetres of a drawn ECG) and drawn as percentages of
// the picture, so a measurement stays the same at every zoom level and in full screen.
// A scan has no known scale: grid.js suggests one large square, and nothing is measured until the user has said that it is one.
// Runs in the browser (window.ECGCalipers); the sums also run in Node (require).
(function (root) {
  const LARGE = 5; // millimetres in a large square
  const SPEEDS = [25, 50, 12.5], GAINS = [10, 5, 20];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  /* ---------- the sums ---------- */
  // scale: { w, h } one large square in picture units, { speed } in mm/s, { gain } in mm/mV.
  const msPer = s => LARGE / s.speed * 1000 / s.w, mvPer = s => LARGE / s.gain / s.h;
  const roundTo = (x, step) => Math.round(Math.round(x / step) * step * 1000) / 1000;
  // No finer than the picture allows: 10 ms and 0.05 mV at best, less where one pixel is already worth more than that.
  // A drawn ECG is sharp at any size; its samples are 10 ms apart.
  const steps = (s, drawn) => ({ ms: drawn || msPer(s) * 1.5 <= 10 ? 10 : 20, mv: drawn || mvPer(s) * 1.5 <= .05 ? .05 : .1 });
  function measure(scale, mode, a, b, drawn) {
    const d = Math.abs(b - a), st = steps(scale, drawn);
    if (mode === "volt") { const mv = roundTo(d * mvPer(scale), st.mv); return { mv, mm: roundTo(d / scale.h * LARGE, .5) }; }
    const ms = roundTo(d * msPer(scale), st.ms); return { ms, rate: ms >= 150 ? Math.round(60000 / ms) : null, mm: roundTo(d / scale.w * LARGE, .5) };
  }
  // A short print of a picture's bytes, so a saved scale is never used on a different picture.
  function printOf(bytes) { let h = 2166136261; for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619); return bytes.length.toString(36) + "-" + (h >>> 0).toString(36); }
  // How far a hand-marked square is from the size the grid lines show: null when they agree, or the ratio.
  const disagree = (box, det) => { const r = Math.sqrt(box.w * box.h / (det.w * det.h)); return Math.abs(r - 1) > .15 ? r : null; };

  /* ---------- on the page ---------- */
  const node = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const num = x => String(x).replace("-", "−");
  // The pixels of a picture on the page, made smaller if it's huge. f turns their positions back into the picture's own.
  function pixels(img) {
    const f = Math.min(1, 2600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    const x = c.getContext("2d", { willReadFrequently: true }); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return { data: x.getImageData(0, 0, c.width, c.height), fx: img.naturalWidth / c.width, fy: img.naturalHeight / c.height };
  }
  async function find(img) {
    try {
      await img.decode(); await new Promise(r => setTimeout(r, 30)); // let "Looking for the grid" show first
      const p = pixels(img), d = root.ECGGrid.detect(p.data); if (d.status === "none") return d;
      return { ...d, w: d.w * p.fx, h: d.h * p.fy, box: { x: d.box.x * p.fx, y: d.box.y * p.fy, w: d.box.w * p.fx, h: d.box.h * p.fy } };
    } catch (e) { console.error(e); return { status: "none", why: "error" }; }
  }

  // Puts calipers on an ECG that's on the page.
  //   view: the element the picture fills; scroller: what scrolls it; panel: where the controls go
  //   size: { w, h } in picture units; st: kept by the caller, so zooming or full screen carries on where you were
  //   scale: { get(), set(scale) }; drawn: true for an ECG drawn to scale, whose scale never needs setting
  function attach({ view, scroller, panel, size, st, scale, drawn }) {
    const img = view.querySelector("img"), layer = node("div", "cal"); view.append(layer);
    const stop = new AbortController(), on = (el, ev, fn) => el.addEventListener(ev, fn, { signal: stop.signal });
    const alive = () => !stop.signal.aborted && view.isConnected;
    const point = e => { const r = view.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1) * size.w, y: clamp((e.clientY - r.top) / r.height, 0, 1) * size.h, px: size.w / r.width }; };
    // Follows one pointer from press to release. move(point, start) runs on every step.
    const follow = (e, el, move, end) => {
      if (e.button) return; e.preventDefault(); e.stopPropagation();
      const s = point(e), id = e.pointerId, go = v => { if (v.pointerId === id) move(point(v), s, v); };
      const done = v => { if (v.pointerId !== id) return; el.removeEventListener("pointermove", go); el.removeEventListener("pointerup", done); el.removeEventListener("pointercancel", done); if (end) end(); };
      try { el.setPointerCapture(id); } catch (x) {}
      el.addEventListener("pointermove", go); el.addEventListener("pointerup", done); el.addEventListener("pointercancel", done);
    };
    const seen = () => { // the part of the picture now in view
      const v = view.getBoundingClientRect(), s = scroller.getBoundingClientRect(), W = innerWidth, H = innerHeight;
      const l = Math.max(v.left, s.left, 0), r = Math.min(v.right, s.right, W), t = Math.max(v.top, s.top, 0), b = Math.min(v.bottom, s.bottom, H);
      return r > l && b > t ? { x: (l - v.left) / v.width * size.w, y: (t - v.top) / v.height * size.h, w: (r - l) / v.width * size.w, h: (b - t) / v.height * size.h } : { x: 0, y: 0, ...size };
    };

    // Brings the lines, or the box, to the middle where the ECG is larger than what's in view.
    function show() {
      const b = st.set && st.set.box, m = !b && st.marks && st.marks[st.mode], t = st.mode !== "volt"; if (!b && !m) return;
      const mid = m && (m.a + m.b) / 2, x = b ? b.x + b.w / 2 : t ? mid : m.at, y = b ? b.y + b.h / 2 : t ? m.at : mid, r = view.getBoundingClientRect(), s = scroller.getBoundingClientRect();
      scroller.scrollLeft += r.left + x / size.w * r.width - s.left - s.width / 2; scroller.scrollTop += r.top + y / size.h * r.height - s.top - s.height / 2;
    }

    /* the lines */
    function calipers() {
      const S = scale.get(); layer.innerHTML = ""; st.mode = st.mode || "time"; st.marks = st.marks || {};
      const time = () => st.mode === "time", max = () => time() ? size.w : size.h, across = () => time() ? size.h : size.w;
      if (!st.marks[st.mode]) { const v = seen(), t = time(), mid = t ? v.x + v.w / 2 : v.y + v.h / 2, half = Math.min((t ? 2 * S.w : S.h), (t ? v.w : v.h) * .3); st.marks[st.mode] = { a: mid - half, b: mid + half, at: t ? v.y + v.h * .5 : v.x + v.w / 2 }; }
      layer.className = "cal " + (time() ? "time" : "volt");
      const bar = node("div", "cbar"), label = node("div", "clab"), L = {}, K = {};
      for (const k of ["a", "b"]) {
        L[k] = node("div", "cline " + k); K[k] = node("button", "cknob " + k, "<span></span>"); K[k].type = "button"; K[k].setAttribute("role", "slider"); K[k].setAttribute("aria-orientation", time() ? "horizontal" : "vertical");
        K[k].setAttribute("aria-label", time() ? (k === "a" ? "Left caliper line" : "Right caliper line") : (k === "a" ? "Upper caliper line" : "Lower caliper line")); K[k].setAttribute("aria-valuemin", "0");
      }
      layer.append(bar, L.a, L.b, K.a, K.b, label);
      panel.innerHTML = `<div class="calrow"><div class="seg" role="group" aria-label="What to measure"><button type="button" data-m="time" aria-pressed="${time()}">Interval</button><button type="button" data-m="volt" aria-pressed="${!time()}">Height</button></div>
        <output class="calout" aria-live="polite"></output></div>
        <p class="small muted calnote">Drag the lines. ${matchMedia("(pointer:coarse)").matches ? "Tap" : "Click"} the ECG to move them there. Zoom in for a finer reading. Assumes ${S.speed} mm/s and ${S.gain} mm/mV.${drawn ? "" : ` <button type="button" class="linkb" data-rescale>Set the scale again</button>`}</p>`;
      const out = panel.querySelector(".calout"), M = () => st.marks[st.mode], pc = (x, n) => (x / n * 100) + "%";
      const paint = () => {
        const m = M(), t = time(), r = measure(S, st.mode, m.a, m.b, drawn), lead = t ? "left" : "top", side = t ? "top" : "left";
        for (const k of ["a", "b"]) {
          L[k].style[lead] = pc(m[k], max()); K[k].style.setProperty("--p", pc(m[k], max())); K[k].style[side] = pc(m.at, across());
          const u = t ? Math.round(m[k] * msPer(S)) : Math.round(m[k] * mvPer(S) * 100) / 100; K[k].setAttribute("aria-valuenow", u); K[k].setAttribute("aria-valuemax", t ? Math.round(max() * msPer(S)) : Math.round(max() * mvPer(S) * 100) / 100);
          K[k].setAttribute("aria-valuetext", t ? `${r.ms} milliseconds between the lines` : `${r.mv} millivolts between the lines`);
        }
        bar.style[lead] = pc(m.a, max()); bar.style[t ? "width" : "height"] = pc(m.b - m.a, max()); bar.style[side] = pc(m.at, across());
        label.style.setProperty("--p", pc((m.a + m.b) / 2, max())); label.style.setProperty("--q", pc(m.at, across())); label.classList.toggle("flip", t ? m.at < size.h * .15 : m.at > size.w * .7);
        label.textContent = t ? `${r.ms} ms` + (r.rate ? ` · ${r.rate}/min` : "") : `${num(r.mv)} mV`;
        out.innerHTML = t ? `<b>${r.ms} ms</b>${r.rate ? ` <span>${r.rate}/min if this is one beat to the next</span>` : ""} <span>${r.mm} small squares</span>` : `<b>${num(r.mv)} mV</b> <span>${r.mm} mm (small squares)</span>`;
      };
      const least = () => max() / 2000;
      const set = (k, x, at) => { const m = M(); m[k] = k === "a" ? clamp(x, 0, m.b - least()) : clamp(x, m.a + least(), max()); if (at != null) m.at = clamp(at, 0, across()); paint(); };
      const move = (a, at) => { const m = M(), d = m.b - m.a; m.a = clamp(a, 0, max() - d); m.b = m.a + d; m.at = clamp(at, 0, across()); paint(); };
      const P = p => time() ? [p.x, p.y] : [p.y, p.x];
      for (const k of ["a", "b"]) {
        L[k].onpointerdown = e => { const m0 = M()[k]; follow(e, L[k], (p, s) => set(k, m0 + P(p)[0] - P(s)[0])); };
        K[k].onpointerdown = e => { const m0 = M()[k], q0 = M().at; follow(e, K[k], (p, s) => set(k, m0 + P(p)[0] - P(s)[0], q0 + P(p)[1] - P(s)[1])); K[k].focus({ preventScroll: true }); };
        K[k].onkeydown = e => { const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!d) return; e.preventDefault(); const u = steps(S, drawn); set(k, M()[k] + d * (e.shiftKey ? 4 : 1) * (time() ? u.ms / msPer(S) : u.mv / mvPer(S))); };
      }
      bar.onpointerdown = e => { const m0 = { ...M() }; follow(e, bar, (p, s) => move(m0.a + P(p)[0] - P(s)[0], m0.at + P(p)[1] - P(s)[1])); };
      // Elsewhere on the ECG: a mouse drag draws new lines; a click or tap brings the lines there. A finger drag scrolls.
      st.blank = e => {
        if (e.type === "click") { if (st.drew) { st.drew = false; return; } const [x, at] = P(point(e)), m = M(); return move(x - (m.b - m.a) / 2, at); }
        st.drew = false; if (e.pointerType !== "mouse") return;
        follow(e, view, (p, s) => { const [x, at] = P(p), [x0] = P(s); if (!st.drew && Math.abs(x - x0) < 4 * p.px) return; st.drew = true; const m = M(); m.a = Math.min(x, x0); m.b = Math.max(x, x0, m.a + least()); m.at = at; paint(); });
      };
      panel.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { st.mode = b.dataset.m; calipers(); panel.querySelector(`[data-m="${st.mode}"]`).focus({ preventScroll: true }); });
      const rs = panel.querySelector("[data-rescale]"); if (rs) rs.onclick = () => { st.set = null; settle(); };
      paint();
    }

    /* the scale of a scan: one large square, suggested where the grid can be read, always confirmed by the user */
    async function settle() {
      const old = scale.get(); layer.innerHTML = ""; layer.className = "cal"; st.blank = null;
      panel.innerHTML = `<p class="small" role="status" style="margin:0">Looking for the grid…</p>`;
      if (!st.det) st.det = find(img);
      const det = await st.det; if (!alive() || !st.on) return;
      const Q = st.set || (st.set = { how: det.status, box: det.box ? { ...det.box } : null, speed: old ? old.speed : 25, gain: old ? old.gain : 10, moved: false });
      if (!Q.box) { const v = seen(), s = Math.min(v.w, v.h, size.w / 6) / 3; Q.box = { x: v.x + v.w / 2 - s / 2, y: v.y + v.h / 2 - s / 2, w: s, h: s }; }
      const zoomTo = () => Math.min(Math.max(Q.box.w, Q.box.h) * 3, Math.max(size.w, size.h)); let span = zoomTo(), cx, cy; const centre = () => { cx = Q.box.x + Q.box.w / 2; cy = Q.box.y + Q.box.h / 2; }; centre();
      const words = {
        sure: ["Is this one large square?", "The blue box should cover exactly one large square: 5 small squares each way."],
        check: ["Is this one large square? Check with care", det.small ? "The grid is hard to read in this picture, so the box may be the wrong size. It should cover one large square: 5 small squares each way." : "Only one set of lines shows in this picture, so it's hard to tell large squares from small ones. The box should cover one large square (5 mm), not one small one."],
        hand: ["Mark one large square", "Drag the corners until the blue box covers exactly one large square: 5 small squares each way."],
        none: ["Mark one large square", `The grid couldn't be read in this picture, so there's no suggestion. ${matchMedia("(pointer:coarse)").matches ? "Tap" : "Click"} the ECG where the grid is clearest, then drag the corners until the blue box covers one large square: 5 small squares each way.`],
      };
      const pick = (name, list, unit, v) => `<label class="small">${name} <select data-${unit}>${list.map(x => `<option value="${x}"${x === v ? " selected" : ""}>${x} mm/${unit === "speed" ? "s" : "mV"}</option>`).join("")}</select></label>`;
      panel.innerHTML = `<div class="calset"><div class="loupe"><canvas tabindex="0" role="application" aria-label="Enlarged view. Arrow keys move the box, Shift and arrow keys change its size."></canvas><div class="lzoom"><button type="button" data-z="1.4" aria-label="Show more around the box">−</button><button type="button" data-z="0.714" aria-label="Show the box larger">+</button></div></div>
        <div class="calask"><h3></h3><p class="small asktext"></p><p class="small muted wide"></p><div class="calrow">${pick("Paper speed", SPEEDS, "speed", Q.speed)}${pick("Gain", GAINS, "gain", Q.gain)}</div><div class="warn" role="alert"></div><div class="calrow btns"></div></div></div>`;
      const $ = s => panel.querySelector(s), cv = $("canvas"), box = node("div", "cbox"); layer.append(box);
      const btn = (text, cls, fn) => { const b = node("button", cls); b.type = "button"; b.textContent = text; b.onclick = fn; return b; };
      const ask = () => {
        $(".calask h3").textContent = words[Q.how][0]; $(".asktext").textContent = words[Q.how][1]; $(".warn").innerHTML = ""; const suggested = (Q.how === "sure" || Q.how === "check") && !Q.moved;
        $(".btns").replaceChildren(btn(suggested ? "Yes, one large square" : "Use this square", "pri", () => use(false)), ...(suggested ? [btn("No, I'll mark it", "", () => { Q.how = "hand"; Q.moved = true; ask(); paint(); cv.focus({ preventScroll: true }); })] : []),
          btn("Cancel", "ghost", () => { st.set = null; if (old) calipers(); else api.off(); }));
      };
      const C = 240, dpr = Math.min(3, devicePixelRatio || 1); cv.width = cv.height = C * dpr;
      const paint = () => {
        const g = cv.getContext("2d"), k = C / span, X = x => (x - cx) * k + C / 2, Y = y => (y - cy) * k + C / 2, b = Q.box;
        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#fff"; g.fillRect(0, 0, C, C); g.imageSmoothingEnabled = k < 4;
        g.drawImage(img, X(0), Y(0), size.w * k, size.h * k);
        g.fillStyle = "rgba(21,101,192,.12)"; g.fillRect(X(b.x), Y(b.y), b.w * k, b.h * k); g.strokeStyle = "#1565c0"; g.lineWidth = 2; g.strokeRect(X(b.x), Y(b.y), b.w * k, b.h * k);
        g.fillStyle = "#1565c0"; for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) { g.beginPath(); g.arc(X(x), Y(y), 6, 0, 7); g.fill(); }
        box.style.cssText = `left:${b.x / size.w * 100}%;top:${b.y / size.h * 100}%;width:${b.w / size.w * 100}%;height:${b.h / size.h * 100}%`;
        const s = size.w / b.w * LARGE / Q.speed; $(".wide").textContent = `At this size the whole picture is ${s < 10 ? s.toFixed(1) : Math.round(s)} seconds wide. A full 12-lead ECG is usually about 10.`;
      };
      const touched = () => { if (!Q.moved || Q.how !== "hand") { Q.moved = true; if (Q.how !== "none") Q.how = "hand"; ask(); } else $(".warn").innerHTML = ""; paint(); };
      const fit = b => { const least = 4; b.w = clamp(b.w, least, size.w); b.h = clamp(b.h, least, size.h); b.x = clamp(b.x, 0, size.w - b.w); b.y = clamp(b.y, 0, size.h - b.h); };
      cv.onpointerdown = e => {
        const r = cv.getBoundingClientRect(), k = span / r.width, q = v => [(v.clientX - r.left) * k + cx - span / 2, (v.clientY - r.top) * k + cy - span / 2], [x, y] = q(e), b0 = { ...Q.box }, c0 = [cx, cy], b = Q.box, reach = (e.pointerType === "mouse" ? 14 : 26) * k;
        let corner = null, near = reach; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const d = Math.hypot(b.x + i * b.w - x, b.y + j * b.h - y); if (d < near) { near = d; corner = [i, j]; } }
        const inside = x > b.x && y > b.y && x < b.x + b.w && y < b.y + b.h;
        follow(e, cv, (_, __, v) => {
          const dx = (v.clientX - e.clientX) * k, dy = (v.clientY - e.clientY) * k;
          if (corner) { const [i, j] = corner, l = b0.x, t = b0.y, R = l + b0.w, B = t + b0.h, nx = clamp((i ? R : l) + dx, i ? l + 4 : 0, i ? size.w : R - 4), ny = clamp((j ? B : t) + dy, j ? t + 4 : 0, j ? size.h : B - 4); Q.box = { x: i ? l : nx, y: j ? t : ny, w: i ? nx - l : R - nx, h: j ? ny - t : B - ny }; touched(); }
          else if (inside) { Q.box = { ...b0, x: b0.x + dx, y: b0.y + dy }; fit(Q.box); touched(); }
          else { cx = clamp(c0[0] - dx, 0, size.w); cy = clamp(c0[1] - dy, 0, size.h); paint(); }
        });
      };
      cv.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); const u = span / C; if (e.shiftKey) { Q.box.w += d[0] * u; Q.box.h += d[1] * u; } else { Q.box.x += d[0] * u; Q.box.y += d[1] * u; } fit(Q.box); touched(); };
      panel.querySelectorAll("[data-z]").forEach(b => b.onclick = () => { span = clamp(span * b.dataset.z, 12, Math.max(size.w, size.h)); centre(); paint(); });
      $("[data-speed]").onchange = e => { Q.speed = +e.target.value; paint(); }; $("[data-gain]").onchange = e => { Q.gain = +e.target.value; };
      st.blank = e => { if (e.type !== "click") return; const p = point(e); Q.box.x = p.x - Q.box.w / 2; Q.box.y = p.y - Q.box.h / 2; fit(Q.box); centre(); if (Q.how === "check" || Q.how === "sure") Q.how = "hand"; touched(); };
      function use(anyway) {
        let size1 = { w: Q.box.w, h: Q.box.h }, by = "you";
        if (!Q.moved) by = "grid";
        else {
          const r = det.status === "sure" ? disagree(Q.box, det) : null, uneven = Math.abs(Q.box.w / Q.box.h - 1) > .2;
          if ((r || uneven) && !anyway) {
            const x = r && 1 / r, times = x && (x >= 1 ? `${roundTo(x, x > 3 ? 1 : .5)} times as wide as your box` : `only ${Math.round(x * 100)}% as wide as your box`);
            $(".warn").innerHTML = `<p class="small">${r ? `The grid lines in this picture suggest a large square is ${times}. ${Math.abs(x - 5) < 1 ? "You may have marked a small square. " : ""}A wrong square makes every measurement wrong.` : "Your box isn't square. Large squares are as tall as they are wide."}</p>`;
            $(".warn").append(...(r ? [btn("Use the suggested square", "pri", () => { Q.box = { ...det.box }; Q.moved = false; Q.how = "sure"; span = zoomTo(); centre(); ask(); paint(); })] : []), btn("Keep mine", "", () => use(true)));
            $(".btns").replaceChildren(); return;
          }
          // The size the grid lines give is averaged over the whole picture, so it is more exact than a hand-drawn box.
          if (det.w && !disagree(Q.box, det)) size1 = { w: det.w, h: det.h };
          else if (!uneven) try { const p = pixels(img), f = root.ECGGrid.refine(p.data, { w: Q.box.w / p.fx, h: Q.box.h / p.fy }); if (f) size1 = { w: f.w * p.fx, h: f.h * p.fy }; } catch (e) { console.error(e); }
        }
        scale.set({ ...size1, speed: Q.speed, gain: Q.gain, by }); st.set = null; st.marks = null; calipers();
      }
      ask(); paint(); panel.scrollIntoView({ block: "nearest" });
      show();
    }

    on(view, "pointerdown", e => { if (st.blank) st.blank(e); }); on(view, "click", e => { if (e.target.closest(".cal *")) return; if (st.blank) st.blank(e); });
    const api = { off() { stop.abort(); layer.remove(); panel.innerHTML = ""; panel.hidden = true; st.blank = null; st.on = false; if (api.onoff) api.onoff(); }, show, onoff: null };
    st.on = true; panel.hidden = false;
    if (drawn || (scale.get() && !st.set)) { const had = st.marks; calipers(); if (had) show(); } else settle();
    return api;
  }

  const out = { measure, printOf, disagree, msPer, mvPer, attach };
  if (typeof module !== "undefined" && module.exports) module.exports = out; else root.ECGCalipers = out;
})(this);
