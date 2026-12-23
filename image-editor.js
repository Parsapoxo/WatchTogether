// Picture editor shown before an avatar is uploaded (crop, zoom, rotate, flip, adjustments).
// openImageEditor(file, { shape: "circle" | "square", title, onSave(blob), errorText(e) })
// Nothing leaves the browser until onSave is called with the finished picture.
(function () {
  const S = 360;              // logical size of the square editing stage
  const PX = 2;               // stage pixels per logical unit
  const MIN_CROP = 60;
  const MAX_ZOOM = 5;
  const WORK_SIDE = 1600;     // big photos are shrunk to this before editing
  const OUT_SIDE = 512;       // longest side of the uploaded picture
  const MAX_BYTES = 1024 * 1024; // bucket limit
  const MAX_PIXELS = 50e6;
  const RATIOS = { "1:1": 1, "4:3": 4 / 3, "16:9": 16 / 9, "Free": 0 };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ---------- pure geometry (all in stage units) ----------
  // st: { iw, ih, zoom, x, y, crop: {x,y,w,h} }; x,y = top-left of the drawn image
  const scaleOf = (st) => (S / Math.max(st.iw, st.ih)) * st.zoom;
  const imageRect = (st) => ({ x: st.x, y: st.y, w: st.iw * scaleOf(st), h: st.ih * scaleOf(st) });
  // the part of the stage that has picture on it
  function visible(st) {
    const r = imageRect(st);
    const x = Math.max(0, r.x), y = Math.max(0, r.y);
    return { x, y, r: Math.min(S, r.x + r.w), b: Math.min(S, r.y + r.h) };
  }
  // keep the crop inside the stage and the picture covering the crop
  function settle(st) {
    const r = imageRect(st), c = st.crop;
    const k = Math.min(1, Math.min(r.w, S) / c.w, Math.min(r.h, S) / c.h);
    if (k < 1) { c.x += (c.w * (1 - k)) / 2; c.y += (c.h * (1 - k)) / 2; c.w *= k; c.h *= k; }
    c.x = clamp(c.x, 0, S - c.w); c.y = clamp(c.y, 0, S - c.h);
    st.x = clamp(st.x, c.x + c.w - r.w, c.x);
    st.y = clamp(st.y, c.y + c.h - r.h, c.y);
  }
  // fit the whole picture and take the biggest centered crop of the given ratio
  function fit(st, ratio) {
    st.zoom = 1;
    const k = scaleOf(st), w = st.iw * k, h = st.ih * k;
    st.x = (S - w) / 2; st.y = (S - h) / 2;
    let cw = w, ch = h;
    if (ratio) { if (w / h > ratio) cw = h * ratio; else ch = w / ratio; }
    st.crop = { x: (S - cw) / 2, y: (S - ch) / 2, w: cw, h: ch };
  }
  function zoomTo(st, zoom) {
    const c = st.crop, cx = c.x + c.w / 2, cy = c.y + c.h / 2, old = scaleOf(st);
    st.zoom = clamp(zoom, 1, MAX_ZOOM);
    const k = scaleOf(st) / old;
    st.x = cx - (cx - st.x) * k; st.y = cy - (cy - st.y) * k;
    settle(st);
  }
  function moveCrop(st, x, y) {
    const v = visible(st), c = st.crop;
    c.x = clamp(x, v.x, Math.max(v.x, v.r - c.w));
    c.y = clamp(y, v.y, Math.max(v.y, v.b - c.h));
  }
  // drag one corner ("nw","ne","sw","se") to (px,py); the opposite corner stays put
  function resizeCrop(st, corner, px, py, ratio) {
    const c = st.crop, v = visible(st);
    const left = corner[1] === "w", top = corner[0] === "n";
    const ax = left ? c.x + c.w : c.x, ay = top ? c.y + c.h : c.y;
    const maxW = left ? ax - v.x : v.r - ax, maxH = top ? ay - v.y : v.b - ay;
    let w = left ? ax - px : px - ax, h = top ? ay - py : py - ay;
    if (ratio) {
      const top_ = Math.min(maxW, maxH * ratio);
      w = clamp(Math.max(w, h * ratio), Math.min(MIN_CROP * Math.max(1, ratio), top_), top_);
      h = w / ratio;
    } else {
      w = clamp(w, Math.min(MIN_CROP, maxW), maxW);
      h = clamp(h, Math.min(MIN_CROP, maxH), maxH);
    }
    st.crop = { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
  }
  function sourceRect(st) {
    const k = scaleOf(st), c = st.crop;
    return { sx: (c.x - st.x) / k, sy: (c.y - st.y) / k, sw: c.w / k, sh: c.h / k };
  }
  // brightness / contrast / saturation in percent (100 = unchanged); done by hand because
  // canvas filters are missing in some browsers (Safari)
  function adjustPixels(d, b, c, s) {
    const bk = b / 100, ck = c / 100, sk = s / 100;
    for (let i = 0; i < d.length; i += 4) {
      let r = (d[i] * bk - 128) * ck + 128, g = (d[i + 1] * bk - 128) * ck + 128, bl = (d[i + 2] * bk - 128) * ck + 128;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      d[i] = l + (r - l) * sk; d[i + 1] = l + (g - l) * sk; d[i + 2] = l + (bl - l) * sk;
    }
  }

  // ---------- helpers ----------
  const makeCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const toBlob = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      const fail = (m) => reject(new Error(m));
      img.onload = () => {
        URL.revokeObjectURL(url);
        const w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) return fail("could not read the picture");
        if (w * h > MAX_PIXELS) return fail("too large");
        const k = Math.min(1, WORK_SIDE / Math.max(w, h));
        const c = makeCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c);
      };
      img.onerror = () => { URL.revokeObjectURL(url); fail("could not read the picture"); };
      img.src = url;
    });
  }
  // WebP when the browser can make it, else JPEG; shrinks until it fits the bucket
  async function encode(src, rect) {
    let side = Math.min(OUT_SIDE, Math.max(rect.sw, rect.sh));
    for (let i = 0; i < 4; i++, side *= 0.75) {
      const k = side / Math.max(rect.sw, rect.sh);
      const c = makeCanvas(Math.max(1, Math.round(rect.sw * k)), Math.max(1, Math.round(rect.sh * k)));
      const g = c.getContext("2d");
      const draw = () => g.drawImage(src, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, c.width, c.height);
      draw();
      let blob = await toBlob(c, "image/webp", 0.88);
      if (!blob || blob.type !== "image/webp") {
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); draw(); // JPEG has no transparency
        blob = await toBlob(c, "image/jpeg", 0.88);
      }
      if (blob && blob.size <= MAX_BYTES) return blob;
    }
    throw new Error("could not read the picture");
  }

  // ---------- the dialog ----------
  const BTN = (act, label, title) => '<button type="button" class="ie-tool" data-act="' + act + '" title="' + title + '" aria-label="' + title + '">' + label + "</button>";
  const SLIDER = (key, label, min, max) => '<label class="ie-slider"><span>' + label + '</span><input type="range" data-adj="' + key + '" min="' + min + '" max="' + max + '" value="100"></label>';
  const HTML =
    '<h2 class="ie-title"></h2>' +
    '<div class="ie-tabs"><button type="button" data-act="edit" class="on">Edit</button><button type="button" data-act="preview">Preview</button></div>' +
    '<div class="ie-body"><div class="ie-main">' +
      '<div class="ie-stage" tabindex="0" aria-label="Drag to move the picture. Arrow keys move it, plus and minus zoom.">' +
        '<canvas class="ie-canvas"></canvas>' +
        '<div class="ie-crop"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div>' +
      "</div>" +
      '<div class="ie-big" hidden><canvas class="ie-thumb"></canvas><p>How it will look. Wider crops are trimmed at the sides here.</p></div>' +
    "</div>" +
    '<div class="ie-side">' +
      '<div class="ie-live"><canvas class="ie-thumb"></canvas><span>Live preview</span></div>' +
      '<div class="ie-group ie-ratios">' + Object.keys(RATIOS).map((r) => '<button type="button" class="ie-tool" data-ratio="' + r + '">' + r + "</button>").join("") + "</div>" +
      '<div class="ie-group">' + BTN("ccw", "⟲", "Rotate left") + BTN("cw", "⟳", "Rotate right") + BTN("fliph", "⇋", "Flip horizontally") + BTN("flipv", "⥯", "Flip vertically") + "</div>" +
      '<div class="ie-zoom">' + BTN("zoomout", "−", "Zoom out") + '<input type="range" class="ie-zoomrange" aria-label="Zoom" min="1" max="' + MAX_ZOOM + '" step="0.01" value="1">' + BTN("zoomin", "+", "Zoom in") + BTN("zoomreset", "1×", "Reset zoom") + "</div>" +
      "<details><summary>Adjustments</summary>" + SLIDER("b", "Brightness", 50, 150) + SLIDER("c", "Contrast", 50, 150) + SLIDER("s", "Saturation", 0, 200) +
        '<button type="button" class="link-btn" data-act="adjreset">Reset adjustments</button></details>' +
    "</div></div>" +
    '<p class="form-error" role="alert" hidden></p>' +
    '<div class="confirm-actions"><button type="button" class="btn btn-ghost" data-act="cancel">Cancel</button>' +
    '<button type="button" class="btn btn-ghost" data-act="reset">Reset</button>' +
    '<button type="button" class="btn btn-primary" data-act="save">Save changes</button></div>';

  let open = false;

  async function openImageEditor(file, opts) {
    if (open) return false;
    open = true;
    let src;
    try {
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("file type");
      if (file.size > 12 * 1024 * 1024) throw new Error("too large");
      src = await loadImage(file);
    } catch (e) { open = false; throw e; }

    const dlg = document.createElement("dialog");
    dlg.className = "dash-dialog glass-card ie-dialog ie-" + (opts.shape === "circle" ? "circle" : "square");
    dlg.innerHTML = HTML;
    const $ = (s) => dlg.querySelector(s);
    $(".ie-title").textContent = opts.title || "Edit picture";
    const stage = $(".ie-stage"), canvas = $(".ie-canvas"), box = $(".ie-crop"), errBox = $(".form-error");
    canvas.width = canvas.height = S * PX;
    const shown = makeCanvas(1, 1); // rotated, flipped and adjusted picture
    let rot, fh, fv, adj, ratioName, st, busy = false, frame = 0, dirty = true;

    function bake() {
      const turned = rot % 2 === 1;
      shown.width = turned ? src.height : src.width;
      shown.height = turned ? src.width : src.height;
      const g = shown.getContext("2d");
      g.translate(shown.width / 2, shown.height / 2);
      g.scale(fh, fv);
      g.rotate((rot * Math.PI) / 2);
      g.drawImage(src, -src.width / 2, -src.height / 2);
      if (adj.b !== 100 || adj.c !== 100 || adj.s !== 100) {
        const data = g.getImageData(0, 0, shown.width, shown.height);
        adjustPixels(data.data, adj.b, adj.c, adj.s);
        g.putImageData(data, 0, 0);
      }
      dirty = false;
    }
    function paint() {
      frame = 0;
      if (!open) return;
      if (dirty) bake();
      const g = canvas.getContext("2d"), r = imageRect(st), c = st.crop;
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.drawImage(shown, r.x * PX, r.y * PX, r.w * PX, r.h * PX);
      Object.assign(box.style, { left: (c.x / S) * 100 + "%", top: (c.y / S) * 100 + "%", width: (c.w / S) * 100 + "%", height: (c.h / S) * 100 + "%" });
      // previews: cover a square, exactly like the site shows avatars
      const s = sourceRect(st), side = Math.min(s.sw, s.sh);
      dlg.querySelectorAll(".ie-thumb").forEach((t) => {
        t.width = t.height = 320;
        t.getContext("2d").drawImage(shown, s.sx + (s.sw - side) / 2, s.sy + (s.sh - side) / 2, side, side, 0, 0, 320, 320);
      });
      $(".ie-zoomrange").value = st.zoom;
    }
    const redraw = () => { if (!frame) frame = requestAnimationFrame(paint); };

    function setRatio(name) {
      ratioName = name;
      fit(st, RATIOS[name]);
      dlg.querySelectorAll("[data-ratio]").forEach((b) => b.classList.toggle("on", b.dataset.ratio === name));
      redraw();
    }
    function setAdjust(values) {
      adj = values; dirty = true;
      dlg.querySelectorAll("[data-adj]").forEach((i) => { i.value = adj[i.dataset.adj]; });
      redraw();
    }
    function showTab(preview) {
      stage.hidden = preview; $(".ie-big").hidden = !preview;
      dlg.querySelector('[data-act="edit"]').classList.toggle("on", !preview);
      dlg.querySelector('[data-act="preview"]').classList.toggle("on", preview);
    }
    function rotate(dir) {
      rot = (rot + dir + 4) % 4;
      [fh, fv] = [fv, fh]; // keeps the flips meaning "what you see"
      [st.iw, st.ih] = [st.ih, st.iw];
      dirty = true;
      setRatio(ratioName);
    }
    function flip(horizontal) {
      const r = imageRect(st), c = st.crop;
      if (horizontal) { fh = -fh; st.x = S - r.x - r.w; c.x = S - c.x - c.w; }
      else { fv = -fv; st.y = S - r.y - r.h; c.y = S - c.y - c.h; }
      dirty = true; redraw();
    }
    const zoom = (z) => { zoomTo(st, z); redraw(); };
    function reset() {
      rot = 0; fh = fv = 1;
      st = { iw: src.width, ih: src.height };
      errBox.hidden = true;
      setRatio("1:1");
      setAdjust({ b: 100, c: 100, s: 100 });
    }

    function close() {
      open = false;
      if (frame) cancelAnimationFrame(frame);
      src.width = src.height = shown.width = shown.height = 0;
      if (dlg.close) dlg.close();
      dlg.remove();
    }
    function setBusy(on) {
      busy = on;
      dlg.querySelectorAll("button, input").forEach((b) => { b.disabled = on; });
      $('[data-act="save"]').textContent = on ? "Saving…" : "Save changes";
    }
    async function save() {
      if (busy) return;
      setBusy(true); errBox.hidden = true;
      try {
        if (dirty) bake();
        await opts.onSave(await encode(shown, sourceRect(st)));
        close();
      } catch (e) {
        console.error(e);
        errBox.textContent = opts.errorText ? opts.errorText(e) : "Couldn't save the picture. Try again.";
        errBox.hidden = false;
        setBusy(false);
      }
    }

    const ACTS = {
      cancel: close, reset, save,
      edit: () => showTab(false), preview: () => showTab(true),
      cw: () => rotate(1), ccw: () => rotate(-1),
      fliph: () => flip(true), flipv: () => flip(false),
      zoomin: () => zoom(st.zoom * 1.2), zoomout: () => zoom(st.zoom / 1.2), zoomreset: () => zoom(1),
      adjreset: () => setAdjust({ b: 100, c: 100, s: 100 })
    };
    dlg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || busy) return;
      if (b.dataset.ratio) setRatio(b.dataset.ratio);
      else if (ACTS[b.dataset.act]) ACTS[b.dataset.act]();
    });
    dlg.addEventListener("input", (e) => {
      if (e.target.dataset.adj) setAdjust(Object.assign({}, adj, { [e.target.dataset.adj]: Number(e.target.value) }));
      else if (e.target.classList.contains("ie-zoomrange")) zoom(Number(e.target.value));
    });
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); if (!busy) close(); }); // Esc

    // ---------- mouse and touch: move picture, move/resize crop, pinch ----------
    const pointers = new Map();
    let drag = null;
    const at = (e) => {
      const r = stage.getBoundingClientRect(), k = S / (r.width || S);
      return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
    };
    const gap = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    stage.addEventListener("pointerdown", (e) => {
      if (busy) return;
      e.preventDefault();
      if (stage.setPointerCapture) stage.setPointerCapture(e.pointerId);
      const p = at(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) drag = { kind: "pinch", gap: gap(), zoom: st.zoom };
      else if (e.target.dataset.h) {
        const h = e.target.dataset.h, c = st.crop; // keep the grab offset so the corner doesn't jump
        drag = { kind: "size", corner: h, dx: (h[1] === "w" ? c.x : c.x + c.w) - p.x, dy: (h[0] === "n" ? c.y : c.y + c.h) - p.y };
      }
      else {
        // inside the frame moves the frame, outside it moves the picture
        const kind = e.target === box ? "crop" : "image";
        const o = kind === "crop" ? st.crop : st;
        drag = { kind, dx: o.x - p.x, dy: o.y - p.y };
      }
    });
    stage.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId) || !drag || busy) return;
      const p = at(e);
      pointers.set(e.pointerId, p);
      if (drag.kind === "pinch") { if (pointers.size === 2) zoomTo(st, (drag.zoom * gap()) / drag.gap); }
      else if (drag.kind === "size") resizeCrop(st, drag.corner, p.x + drag.dx, p.y + drag.dy, RATIOS[ratioName]);
      else if (drag.kind === "crop") moveCrop(st, p.x + drag.dx, p.y + drag.dy);
      else { st.x = p.x + drag.dx; st.y = p.y + drag.dy; settle(st); }
      redraw();
    });
    const end = (e) => { pointers.delete(e.pointerId); drag = null; };
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
    stage.addEventListener("wheel", (e) => { e.preventDefault(); if (!busy) zoom(st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
    stage.addEventListener("keydown", (e) => {
      const move = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
      if (busy) return;
      if (move) { st.x += move[0]; st.y += move[1]; settle(st); redraw(); }
      else if (e.key === "+" || e.key === "=") zoom(st.zoom * 1.1);
      else if (e.key === "-") zoom(st.zoom / 1.1);
      else return;
      e.preventDefault();
    });

    document.body.append(dlg);
    reset();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
    return true;
  }

  window.openImageEditor = openImageEditor;
  window.ImageEditorMath = { S, fit, settle, zoomTo, moveCrop, resizeCrop, sourceRect, imageRect, adjustPixels };
})();
