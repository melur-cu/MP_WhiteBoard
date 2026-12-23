'use strict';
(() => {
  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = (n) => Math.round(n * 10) / 10;
  const FONT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const STORE_KEY = 'classboard.v1';
  const ext = globalThis.chrome && chrome.storage && chrome.storage.local ? chrome : null;

  const store = {
    async get() {
      if (ext) return (await ext.storage.local.get(STORE_KEY))[STORE_KEY] || null;
      try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch { return null; }
    },
    async set(v) {
      if (ext) return ext.storage.local.set({ [STORE_KEY]: v });
      try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (e) { console.warn(e); }
    },
  };

  const BACKGROUNDS = {
    white:     { fill: '#ffffff' },
    grid:      { fill: '#ffffff', pattern: 'grid', line: '#d9e4f3' },
    ruled:     { fill: '#fffdf7', pattern: 'ruled', line: '#c3d6ee', margin: '#f0a5a5' },
    dots:      { fill: '#ffffff', pattern: 'dots', line: '#b4bdca' },
    chalk:     { fill: '#23392d', dark: true },
    chalkgrid: { fill: '#23392d', pattern: 'grid', line: 'rgba(255,255,255,0.10)', dark: true },
    black:     { fill: '#141414', dark: true },
  };
  const PALETTE = ['#1e1e1e', '#ffffff', '#e03131', '#1971c2', '#2f9e44', '#f08c00', '#9c36b5', '#fcc419'];

  // ---------- state ----------
  const S = {
    tool: 'pen', color: PALETTE[0], size: 4, fill: false,
    pages: [], cur: 0, assets: {}, defaultBg: 'white', selected: null,
  };
  const page = () => S.pages[S.cur];
  const view = () => page().view;
  const makePage = (bg) => ({ id: uid(), bg: bg || S.defaultBg, objects: [], undo: [], redo: [], view: { x: 0, y: 0, s: 1 } });

  // ---------- DOM ----------
  const stage = $('#stage'), boardC = $('#board'), liveC = $('#live');
  const bctx = boardC.getContext('2d'), lctx = liveC.getContext('2d');
  const ta = $('#textInput');
  let W = 0, H = 0, DPR = 1;

  function resize() {
    const r = stage.getBoundingClientRect();
    W = r.width; H = r.height; DPR = window.devicePixelRatio || 1;
    for (const c of [boardC, liveC]) {
      c.width = Math.max(1, Math.round(W * DPR)); c.height = Math.max(1, Math.round(H * DPR));
      c.style.width = W + 'px'; c.style.height = H + 'px';
    }
    if (S.pages.length) { render(); renderLive(); renderPageList(); }
  }

  // ---------- images ----------
  const imgCache = new Map();
  function getImg(id) {
    let im = imgCache.get(id);
    if (!im) {
      im = new Image();
      im.onload = () => { render(); scheduleThumb(); };
      im.src = S.assets[id] || '';
      imgCache.set(id, im);
    }
    return im;
  }

  // ---------- geometry ----------
  let bcache = new WeakMap();
  function normRect(o) {
    return { x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
  }
  function bounds(o) {
    let b = bcache.get(o);
    if (b) return b;
    switch (o.type) {
      case 'stroke': {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [x, y] of o.pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        const h = o.size / 2;
        b = { x: x0 - h, y: y0 - h, w: x1 - x0 + o.size, h: y1 - y0 + o.size };
        break;
      }
      case 'line': case 'arrow': case 'rect': case 'ellipse': {
        const r = normRect(o), h = o.size / 2 + (o.type === 'arrow' ? o.size * 2 : 0);
        b = { x: r.x - h, y: r.y - h, w: r.w + 2 * h, h: r.h + 2 * h };
        break;
      }
      case 'text': b = { x: o.x, y: o.y, w: o.w || 10, h: o.h || o.fs }; break;
      case 'image': b = { x: o.x, y: o.y, w: o.w, h: o.h }; break;
      default: b = { x: 0, y: 0, w: 0, h: 0 };
    }
    bcache.set(o, b);
    return b;
  }
  function distSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
  function hitObject(o, x, y, r) {
    const b = bounds(o);
    if (x < b.x - r || x > b.x + b.w + r || y < b.y - r || y > b.y + b.h + r) return false;
    switch (o.type) {
      case 'stroke': {
        const tol = r + o.size / 2, p = o.pts;
        if (p.length === 1) return Math.hypot(x - p[0][0], y - p[0][1]) <= tol;
        for (let i = 1; i < p.length; i++) if (distSeg(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) <= tol) return true;
        return false;
      }
      case 'line': case 'arrow': return distSeg(x, y, o.x1, o.y1, o.x2, o.y2) <= r + o.size / 2;
      case 'rect': {
        const q = normRect(o), tol = r + o.size / 2;
        if (o.fill && x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h) return true;
        const inner = x > q.x + tol && x < q.x + q.w - tol && y > q.y + tol && y < q.y + q.h - tol;
        return !inner;
      }
      case 'ellipse': {
        const q = normRect(o), rx = Math.max(q.w / 2, 1), ry = Math.max(q.h / 2, 1);
        const d = Math.hypot((x - q.x - rx) / rx, (y - q.y - ry) / ry);
        if (o.fill && d <= 1) return true;
        return Math.abs(d - 1) <= (r + o.size / 2) / Math.min(rx, ry);
      }
      default: return true; // text & image: bounding box
    }
  }
  function hitTest(w, filter) {
    const objs = page().objects, r = 6 / view().s;
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i];
      if ((!filter || filter(o)) && hitObject(o, w.x, w.y, r)) return o;
    }
    return null;
  }
  function translate(o, dx, dy) {
    if (o.type === 'stroke') o.pts = o.pts.map(([x, y]) => [r1(x + dx), r1(y + dy)]);
    else if ('x1' in o) { o.x1 += dx; o.y1 += dy; o.x2 += dx; o.y2 += dy; }
    else { o.x += dx; o.y += dy; }
    bcache.delete(o);
  }

  // ---------- drawing ----------
  function drawBackground(ctx, bgName, v, w, h) {
    const B = BACKGROUNDS[bgName] || BACKGROUNDS.white;
    ctx.fillStyle = B.fill;
    ctx.fillRect(0, 0, w, h);
    if (!B.pattern) return;
    let gs = B.pattern === 'ruled' ? 34 : 30;
    while (gs * v.s < 12) gs *= 2;
    const x0 = -v.x / v.s, y0 = -v.y / v.s, x1 = x0 + w / v.s, y1 = y0 + h / v.s;
    const sx = Math.floor(x0 / gs) * gs, sy = Math.floor(y0 / gs) * gs;
    ctx.save();
    ctx.translate(v.x, v.y); ctx.scale(v.s, v.s);
    ctx.strokeStyle = B.line; ctx.fillStyle = B.line; ctx.lineWidth = 1 / v.s;
    ctx.beginPath();
    if (B.pattern === 'grid') {
      for (let x = sx; x <= x1; x += gs) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
      for (let y = sy; y <= y1; y += gs) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.stroke();
    } else if (B.pattern === 'ruled') {
      for (let y = sy; y <= y1; y += gs) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.stroke();
      if (x0 < 90 && x1 > 90) { ctx.strokeStyle = B.margin; ctx.beginPath(); ctx.moveTo(90, y0); ctx.lineTo(90, y1); ctx.stroke(); }
    } else if (B.pattern === 'dots') {
      const d = 1.4 / v.s;
      for (let x = sx; x <= x1; x += gs) for (let y = sy; y <= y1; y += gs) ctx.rect(x - d, y - d, 2 * d, 2 * d);
      ctx.fill();
    }
    ctx.restore();
  }

  function arrowHead(ctx, x1, y1, x2, y2, size) {
    const a = Math.atan2(y2 - y1, x2 - x1), L = Math.max(10, size * 3.2), sp = 0.45;
    ctx.beginPath();
    ctx.moveTo(x2 - L * Math.cos(a - sp), y2 - L * Math.sin(a - sp));
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2 - L * Math.cos(a + sp), y2 - L * Math.sin(a + sp));
    ctx.stroke();
  }

  function drawObject(ctx, o) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = o.size;
    switch (o.type) {
      case 'stroke': {
        const p = o.pts;
        ctx.globalAlpha = o.alpha ?? 1;
        if (p.length === 1) {
          ctx.beginPath(); ctx.arc(p[0][0], p[0][1], o.size / 2, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
          for (let i = 1; i < p.length - 1; i++) {
            ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
          }
          const l = p[p.length - 1]; ctx.lineTo(l[0], l[1]);
          ctx.stroke();
        }
        break;
      }
      case 'line': case 'arrow':
        ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
        if (o.type === 'arrow') arrowHead(ctx, o.x1, o.y1, o.x2, o.y2, o.size);
        break;
      case 'rect': {
        const q = normRect(o);
        if (o.fill) { ctx.globalAlpha = 0.3; ctx.fillRect(q.x, q.y, q.w, q.h); ctx.globalAlpha = 1; }
        ctx.strokeRect(q.x, q.y, q.w, q.h);
        break;
      }
      case 'ellipse': {
        const q = normRect(o);
        ctx.beginPath(); ctx.ellipse(q.x + q.w / 2, q.y + q.h / 2, q.w / 2, q.h / 2, 0, 0, Math.PI * 2);
        if (o.fill) { ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.stroke();
        break;
      }
      case 'text':
        ctx.font = `${o.fs}px ${FONT}`; ctx.textBaseline = 'top';
        o.text.split('\n').forEach((line, i) => ctx.fillText(line, o.x, o.y + i * o.fs * 1.25 + o.fs * 0.08));
        break;
      case 'image': {
        const im = getImg(o.asset);
        if (im.complete && im.naturalWidth) ctx.drawImage(im, o.x, o.y, o.w, o.h);
        else { ctx.strokeStyle = '#aaa'; ctx.lineWidth = 1; ctx.strokeRect(o.x, o.y, o.w, o.h); }
        break;
      }
    }
    ctx.restore();
  }

  function drawObjects(ctx, p, skip) {
    for (const o of p.objects) if (o !== skip) drawObject(ctx, o);
  }

  function render() {
    const p = page();
    if (!p || !W) return;
    const v = p.view;
    bctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawBackground(bctx, p.bg, v, W, H);
    bctx.translate(v.x, v.y); bctx.scale(v.s, v.s);
    drawObjects(bctx, p, editing && editing.obj);
    if (S.selected && p.objects.includes(S.selected)) {
      const b = bounds(S.selected), pad = 6 / v.s;
      bctx.save();
      bctx.strokeStyle = '#2f80ed'; bctx.lineWidth = 1.5 / v.s; bctx.setLineDash([6 / v.s, 4 / v.s]);
      bctx.strokeRect(b.x - pad, b.y - pad, b.w + 2 * pad, b.h + 2 * pad);
      if (S.selected.type === 'image') {
        bctx.setLineDash([]); bctx.fillStyle = '#fff';
        const hs = 10 / v.s;
        bctx.fillRect(b.x + b.w + pad - hs / 2, b.y + b.h + pad - hs / 2, hs, hs);
        bctx.strokeRect(b.x + b.w + pad - hs / 2, b.y + b.h + pad - hs / 2, hs, hs);
      }
      bctx.restore();
    }
  }

  // live layer: drafts, laser, eraser cursor
  let draft = null, laser = [], cursor = null, laserRAF = 0;
  function renderLive() {
    if (!W) return;
    lctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    lctx.clearRect(0, 0, W, H);
    const v = view();
    if (draft) {
      lctx.save(); lctx.translate(v.x, v.y); lctx.scale(v.s, v.s); drawObject(lctx, draft); lctx.restore();
    }
    if (laser.length) drawLaser();
    if (cursor) {
      lctx.beginPath(); lctx.arc(cursor.x, cursor.y, cursor.r, 0, Math.PI * 2);
      lctx.fillStyle = 'rgba(255,255,255,0.35)'; lctx.fill();
      lctx.strokeStyle = 'rgba(90,90,90,0.9)'; lctx.lineWidth = 1; lctx.stroke();
    }
  }
  function drawLaser() {
    const now = performance.now(), life = 900;
    laser = laser.filter((p) => now - p.t < life);
    lctx.save(); lctx.lineCap = 'round'; lctx.lineJoin = 'round';
    for (let i = 1; i < laser.length; i++) {
      const a = laser[i - 1], b = laser[i], k = 1 - (now - b.t) / life;
      lctx.strokeStyle = `rgba(255,40,40,${0.25 * k})`; lctx.lineWidth = 14 * k + 2;
      lctx.beginPath(); lctx.moveTo(a.x, a.y); lctx.lineTo(b.x, b.y); lctx.stroke();
      lctx.strokeStyle = `rgba(255,60,60,${k})`; lctx.lineWidth = 4 * k + 1;
      lctx.beginPath(); lctx.moveTo(a.x, a.y); lctx.lineTo(b.x, b.y); lctx.stroke();
    }
    const h = laser[laser.length - 1];
    if (h && now - h.t < 120) {
      lctx.shadowColor = 'red'; lctx.shadowBlur = 16; lctx.fillStyle = '#ff3b3b';
      lctx.beginPath(); lctx.arc(h.x, h.y, 6, 0, Math.PI * 2); lctx.fill();
    }
    lctx.restore();
  }
  function addLaser(x, y) {
    laser.push({ x, y, t: performance.now() });
    if (!laserRAF) {
      const loop = () => { renderLive(); laserRAF = laser.length ? requestAnimationFrame(loop) : 0; };
      laserRAF = requestAnimationFrame(loop);
    }
  }

  // ---------- history ----------
  function snapshot() {
    const p = page();
    p.undo.push(JSON.stringify(p.objects));
    if (p.undo.length > 200) p.undo.shift();
    p.redo.length = 0;
    updateButtons();
  }
  function undo() {
    commitText();
    const p = page();
    if (!p.undo.length) return;
    p.redo.push(JSON.stringify(p.objects));
    p.objects = JSON.parse(p.undo.pop());
    S.selected = null; bcache = new WeakMap();
    render(); changed();
  }
  function redo() {
    commitText();
    const p = page();
    if (!p.redo.length) return;
    p.undo.push(JSON.stringify(p.objects));
    p.objects = JSON.parse(p.redo.pop());
    S.selected = null; bcache = new WeakMap();
    render(); changed();
  }
  function changed() { scheduleSave(); scheduleThumb(); updateButtons(); }
  function updateButtons() {
    const p = page(); if (!p) return;
    $('#undoBtn').disabled = !p.undo.length;
    $('#redoBtn').disabled = !p.redo.length;
    $('#prevPage').disabled = S.cur === 0;
    $('#nextPage').disabled = S.cur === S.pages.length - 1;
    $('#pageNum').textContent = `${S.cur + 1} / ${S.pages.length}`;
  }

  // ---------- pointer input ----------
  const pointers = new Map();
  let ptr = null, spaceDown = false;

  function toWorld(e) {
    const r = liveC.getBoundingClientRect(), v = view();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { x: (sx - v.x) / v.s, y: (sy - v.y) / v.s, sx, sy };
  }
  const eraserRadius = () => Math.max(8, S.size * 3) / view().s;
  const textSize = () => Math.round(12 + S.size * 2.5);

  function pinchInfo() {
    const [a, b] = [...pointers.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  liveC.addEventListener('contextmenu', (e) => e.preventDefault());
  // keep focus where it is (e.g. in the text box) when clicking the canvas
  liveC.addEventListener('mousedown', (e) => e.preventDefault());

  liveC.addEventListener('pointerdown', (e) => {
    closeMenu();
    if (editing) { commitText(); if (S.tool === 'text') return; }
    liveC.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });

    // two-finger pinch / pan on touch screens
    if (e.pointerType === 'touch' && pointers.size === 2) {
      draft = null;
      if (ptr && ptr.mode === 'erase' && !ptr.changed) page().undo.pop();
      ptr = { mode: 'pinch', i0: pinchInfo(), v0: { ...view() } };
      renderLive();
      return;
    }
    if (pointers.size > 1 || e.button === 2) return;

    const w = toWorld(e), v = view();
    let tool = S.tool;
    if (e.button === 1 || spaceDown) tool = 'hand';
    if (e.button === 5 || (e.pointerType === 'pen' && (e.buttons & 32))) tool = 'eraser'; // pen's eraser end

    switch (tool) {
      case 'hand':
        ptr = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
        liveC.style.cursor = 'grabbing';
        break;
      case 'pen': case 'highlighter': {
        const hl = tool === 'highlighter';
        draft = { type: 'stroke', color: S.color, size: hl ? S.size * 4 + 6 : S.size, alpha: hl ? 0.35 : 1, pts: [[r1(w.x), r1(w.y)]] };
        ptr = { mode: 'draw' };
        renderLive();
        break;
      }
      case 'eraser':
        snapshot();
        ptr = { mode: 'erase', changed: false };
        eraseAt(w);
        break;
      case 'line': case 'arrow': case 'rect': case 'ellipse':
        draft = { type: tool, color: S.color, size: S.size, fill: (tool === 'rect' || tool === 'ellipse') && S.fill, x1: w.x, y1: w.y, x2: w.x, y2: w.y };
        ptr = { mode: 'shape' };
        break;
      case 'text':
        startText(w, hitTest(w, (o) => o.type === 'text'));
        break;
      case 'laser':
        ptr = { mode: 'laser' };
        addLaser(w.sx, w.sy);
        break;
      case 'select': {
        const sel = S.selected;
        if (sel && sel.type === 'image') {
          const b = bounds(sel), pad = 6 / v.s;
          if (Math.hypot(w.x - (b.x + b.w + pad), w.y - (b.y + b.h + pad)) < 12 / v.s) {
            snapshot();
            ptr = { mode: 'resize', moved: false, ratio: sel.h / sel.w };
            return;
          }
        }
        const hit = hitTest(w);
        S.selected = hit;
        if (hit) { snapshot(); ptr = { mode: 'move', lx: w.x, ly: w.y, moved: false }; }
        render();
        break;
      }
    }
  });

  liveC.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    const w = toWorld(e), v = view();
    if (S.tool === 'eraser' && e.pointerType !== 'touch') { cursor = { x: w.sx, y: w.sy, r: eraserRadius() * v.s }; if (!ptr) renderLive(); }
    if (!ptr) return;

    switch (ptr.mode) {
      case 'pinch': {
        if (pointers.size < 2) return;
        const i = pinchInfo(), r = liveC.getBoundingClientRect(), v0 = ptr.v0;
        const s = clamp(v0.s * i.d / ptr.i0.d, 0.1, 8);
        const wx = (ptr.i0.cx - r.left - v0.x) / v0.s, wy = (ptr.i0.cy - r.top - v0.y) / v0.s;
        v.s = s; v.x = i.cx - r.left - wx * s; v.y = i.cy - r.top - wy * s;
        render(); renderLive(); updateZoom();
        break;
      }
      case 'pan':
        v.x = ptr.vx + (e.clientX - ptr.sx); v.y = ptr.vy + (e.clientY - ptr.sy);
        render(); renderLive();
        break;
      case 'draw': {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        for (const ce of (evs.length ? evs : [e])) {
          const p = toWorld(ce), last = draft.pts[draft.pts.length - 1];
          if (Math.hypot(p.x - last[0], p.y - last[1]) * v.s >= 1.2) draft.pts.push([r1(p.x), r1(p.y)]);
        }
        renderLive();
        break;
      }
      case 'shape': {
        let x = w.x, y = w.y;
        if (e.shiftKey) {
          const dx = x - draft.x1, dy = y - draft.y1;
          if (draft.type === 'line' || draft.type === 'arrow') {
            const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(dx, dy);
            x = draft.x1 + L * Math.cos(a); y = draft.y1 + L * Math.sin(a);
          } else {
            const m = Math.max(Math.abs(dx), Math.abs(dy));
            x = draft.x1 + Math.sign(dx || 1) * m; y = draft.y1 + Math.sign(dy || 1) * m;
          }
        }
        draft.x2 = x; draft.y2 = y;
        renderLive();
        break;
      }
      case 'erase':
        eraseAt(w); renderLive();
        break;
      case 'laser':
        addLaser(w.sx, w.sy);
        break;
      case 'move': {
        translate(S.selected, w.x - ptr.lx, w.y - ptr.ly);
        ptr.lx = w.x; ptr.ly = w.y; ptr.moved = true;
        render();
        break;
      }
      case 'resize': {
        const o = S.selected, nw = Math.max(20, w.x - o.x);
        o.w = nw; o.h = nw * ptr.ratio; bcache.delete(o); ptr.moved = true;
        render();
        break;
      }
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (!ptr) return;
    const p = page();
    switch (ptr.mode) {
      case 'pinch':
        if (pointers.size >= 2) return;
        scheduleSave();
        break;
      case 'pan':
        liveC.style.cursor = cursorFor(S.tool);
        scheduleSave(); scheduleThumb();
        break;
      case 'draw':
        snapshot(); p.objects.push(draft); draft = null;
        render(); changed();
        break;
      case 'shape': {
        const big = Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) * view().s > 3;
        if (big) { snapshot(); p.objects.push(draft); render(); changed(); }
        draft = null;
        break;
      }
      case 'erase':
        if (!ptr.changed) { p.undo.pop(); updateButtons(); } else changed();
        break;
      case 'move': case 'resize':
        if (!ptr.moved) { p.undo.pop(); updateButtons(); } else changed();
        break;
    }
    ptr = null;
    renderLive();
  }
  liveC.addEventListener('pointerup', endPointer);
  liveC.addEventListener('pointercancel', endPointer);
  liveC.addEventListener('pointerleave', () => { if (cursor && !ptr) { cursor = null; renderLive(); } });

  liveC.addEventListener('dblclick', (e) => {
    if (S.tool !== 'select') return;
    const w = toWorld(e), hit = hitTest(w, (o) => o.type === 'text');
    if (hit) startText(w, hit);
  });

  liveC.addEventListener('wheel', (e) => {
    e.preventDefault();
    const v = view();
    if (e.ctrlKey || e.metaKey) {
      zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0025)));
    } else {
      const k = e.deltaMode ? 30 : 1;
      v.x -= (e.shiftKey ? e.deltaY : e.deltaX) * k;
      v.y -= (e.shiftKey ? 0 : e.deltaY) * k;
      render(); renderLive();
    }
    scheduleSave(); scheduleThumb();
  }, { passive: false });

  function zoomAt(sx, sy, f) {
    const v = view(), s = clamp(v.s * f, 0.1, 8);
    const wx = (sx - v.x) / v.s, wy = (sy - v.y) / v.s;
    v.s = s; v.x = sx - wx * s; v.y = sy - wy * s;
    render(); renderLive(); updateZoom();
  }
  function resetView() { Object.assign(view(), { x: 0, y: 0, s: 1 }); render(); renderLive(); updateZoom(); scheduleSave(); scheduleThumb(); }
  function updateZoom() { $('#zoomBadge').textContent = Math.round(view().s * 100) + '%'; }

  function eraseAt(w) {
    const p = page(), r = eraserRadius(), n = p.objects.length;
    p.objects = p.objects.filter((o) => !hitObject(o, w.x, w.y, r));
    if (p.objects.length !== n) { ptr.changed = true; if (!p.objects.includes(S.selected)) S.selected = null; render(); }
  }

  // ---------- text ----------
  let editing = null;
  function startText(w, existing) {
    const v = view();
    editing = existing
      ? { obj: existing, x: existing.x, y: existing.y, fs: existing.fs, color: existing.color }
      : { obj: null, x: w.x, y: w.y - textSize() * 0.6, fs: textSize(), color: S.color };
    ta.value = existing ? existing.text : '';
    Object.assign(ta.style, {
      display: 'block',
      left: (editing.x * v.s + v.x) + 'px',
      top: (editing.y * v.s + v.y) + 'px',
      fontSize: editing.fs + 'px',
      transform: `scale(${v.s})`,
      color: editing.color,
    });
    sizeTextarea();
    render();
    const focusTa = () => { if (editing) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } };
    focusTa();
    setTimeout(focusTa, 0);
  }
  function measure(text, fs) {
    bctx.save(); bctx.font = `${fs}px ${FONT}`;
    const lines = text.split('\n');
    const w = Math.max(...lines.map((l) => bctx.measureText(l).width));
    bctx.restore();
    return { w, h: lines.length * fs * 1.25 };
  }
  function sizeTextarea() {
    if (!editing) return;
    const m = measure(ta.value || ' ', editing.fs);
    ta.style.width = (m.w + editing.fs) + 'px';
    ta.style.height = (m.h + 4) + 'px';
  }
  function commitText() {
    if (!editing) return;
    const e = editing; editing = null;
    ta.style.display = 'none';
    ta.blur();
    const text = ta.value.replace(/\s+$/, '');
    const p = page();
    if (e.obj) {
      if (text !== e.obj.text) {
        snapshot();
        if (!text) p.objects = p.objects.filter((o) => o !== e.obj);
        else { e.obj.text = text; Object.assign(e.obj, measure(text, e.obj.fs)); bcache.delete(e.obj); }
        changed();
      }
    } else if (text) {
      snapshot();
      p.objects.push({ type: 'text', x: e.x, y: e.y, text, color: e.color, fs: e.fs, ...measure(text, e.fs) });
      changed();
    }
    render();
  }
  ta.addEventListener('input', sizeTextarea);
  ta.addEventListener('blur', () => setTimeout(commitText, 0));
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); commitText(); }
  });

  // ---------- tools & style ----------
  function cursorFor(t) {
    return { hand: 'grab', select: 'default', text: 'text', eraser: 'none', laser: 'crosshair' }[t] || 'crosshair';
  }
  function setTool(t) {
    commitText();
    S.tool = t;
    if (t !== 'select') S.selected = null;
    $$('#tools button').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    liveC.style.cursor = cursorFor(t);
    cursor = null;
    render(); renderLive();
  }
  function setColor(c, fromUser = true) {
    S.color = c;
    $$('.swatch').forEach((b) => b.classList.toggle('active', b.dataset.color.toLowerCase() === c.toLowerCase()));
    $('.custom-color').classList.toggle('active', !PALETTE.some((p) => p.toLowerCase() === c.toLowerCase()));
    $('#colorInput').value = c;
    $('#sizeDot').style.setProperty('--c', c);
    if (fromUser && editing) { editing.color = c; ta.style.color = c; }
    if (fromUser && S.selected && S.selected.type !== 'image') { snapshot(); S.selected.color = c; render(); changed(); }
    scheduleSave();
  }
  function setSize(n) {
    S.size = clamp(Math.round(n), 1, 40);
    $('#sizeInput').value = S.size;
    $('#sizeOut').textContent = S.size;
    $('#sizeDot').style.setProperty('--d', Math.min(22, Math.max(3, S.size)) + 'px');
    scheduleSave();
  }
  function setBg(name) {
    const p = page();
    p.bg = name; S.defaultBg = name;
    $('#bgSelect').value = name;
    const dark = !!(BACKGROUNDS[name] || {}).dark;
    if (dark && S.color === '#1e1e1e') setColor('#ffffff', false);
    if (!dark && S.color === '#ffffff') setColor('#1e1e1e', false);
    render(); changed();
  }

  // build palette
  const pal = $('#palette');
  PALETTE.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch'; b.dataset.color = c; b.style.background = c; b.title = `Colour ${i + 1}`;
    b.addEventListener('click', () => setColor(c));
    pal.appendChild(b);
  });
  $('#colorInput').addEventListener('input', (e) => setColor(e.target.value));
  $('#sizeInput').addEventListener('input', (e) => setSize(+e.target.value));
  $('#fillBtn').addEventListener('click', () => { S.fill = !S.fill; $('#fillBtn').classList.toggle('on', S.fill); scheduleSave(); });
  $('#bgSelect').addEventListener('change', (e) => { setBg(e.target.value); e.target.blur(); });
  $$('#tools button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));

  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  $('#clearBtn').addEventListener('click', clearPage);
  $('#imageBtn').addEventListener('click', () => $('#imgInput').click());
  $('#fullBtn').addEventListener('click', toggleFullscreen);
  $('#zoomIn').addEventListener('click', () => zoomAt(W / 2, H / 2, 1.25));
  $('#zoomOut').addEventListener('click', () => zoomAt(W / 2, H / 2, 0.8));
  $('#zoomBadge').addEventListener('click', resetView);
  $('#prevPage').addEventListener('click', () => gotoPage(S.cur - 1));
  $('#nextPage').addEventListener('click', () => gotoPage(S.cur + 1));
  $('#addPage').addEventListener('click', addPage);
  $('#dupPage').addEventListener('click', duplicatePage);
  $('#pagesBtn').addEventListener('click', () => {
    const el = $('#pages'); el.hidden = !el.hidden;
    $('#pagesBtn').classList.toggle('on', !el.hidden);
    resize(); scheduleSave();
  });

  // menu
  function closeMenu() { $('#menu').hidden = true; }
  $('#menuBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; });
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu-wrap')) closeMenu(); });
  $('#menu').addEventListener('click', (e) => {
    const act = e.target.dataset.act; if (!act) return;
    closeMenu();
    ({ png: exportPNG, pdf: exportPDF, save: saveFile, open: () => $('#jsonInput').click(), new: newBoard, help: () => $('#help').showModal() })[act]();
  });

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ---------- page actions ----------
  function clearPage() {
    commitText();
    const p = page();
    if (!p.objects.length) return;
    snapshot(); p.objects = []; S.selected = null;
    render(); changed();
    toast('Page cleared — press Ctrl+Z to undo');
  }
  function deleteSelected() {
    if (!S.selected) return;
    const p = page();
    snapshot(); p.objects = p.objects.filter((o) => o !== S.selected); S.selected = null;
    render(); changed();
  }
  function gotoPage(i) {
    if (i < 0 || i >= S.pages.length) return;
    commitText();
    S.cur = i; S.selected = null; draft = null; ptr = null;
    $('#bgSelect').value = page().bg;
    S.defaultBg = page().bg;
    render(); renderLive(); updateZoom(); renderPageList(); updateButtons(); scheduleSave();
  }
  function addPage() {
    S.pages.splice(S.cur + 1, 0, makePage(page().bg));
    gotoPage(S.cur + 1);
    toast(`Page ${S.cur + 1} added`);
  }
  function duplicatePage() {
    const p = page(), c = makePage(p.bg);
    c.objects = JSON.parse(JSON.stringify(p.objects)); c.view = { ...p.view };
    S.pages.splice(S.cur + 1, 0, c);
    gotoPage(S.cur + 1);
  }
  function deletePage(i) {
    const p = S.pages[i];
    if (S.pages.length === 1) { gotoPage(0); clearPage(); return; }
    if (p.objects.length && !confirm(`Delete page ${i + 1}? This can't be undone.`)) return;
    S.pages.splice(i, 1);
    gotoPage(Math.min(S.cur > i ? S.cur - 1 : S.cur, S.pages.length - 1));
  }
  function newBoard() {
    if (!confirm('Start a new board? All pages of the current board will be removed. (Use "Save board file" first to keep a copy.)')) return;
    S.pages = [makePage('white')]; S.assets = {}; imgCache.clear();
    gotoPage(0); setBg('white');
  }

  // ---------- page thumbnails ----------
  function drawThumb(p, c) {
    const ctx = c.getContext('2d'), k = c.width / W;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    drawBackground(ctx, p.bg, p.view, W, H);
    ctx.translate(p.view.x, p.view.y); ctx.scale(p.view.s, p.view.s);
    drawObjects(ctx, p);
  }
  let dragFrom = -1;
  function renderPageList() {
    updateButtons();
    const list = $('#pageList');
    if ($('#pages').hidden || !W) return;
    list.innerHTML = '';
    S.pages.forEach((p, i) => {
      const d = document.createElement('div');
      d.className = 'thumb' + (i === S.cur ? ' active' : '');
      d.draggable = true;
      const c = document.createElement('canvas');
      c.width = 352; c.height = Math.max(1, Math.round(352 * H / W));
      const num = document.createElement('span'); num.className = 'num'; num.textContent = i + 1;
      const del = document.createElement('button'); del.className = 'del'; del.title = 'Delete page'; del.textContent = '×';
      del.addEventListener('click', (e) => { e.stopPropagation(); deletePage(i); });
      d.append(c, num, del);
      d.addEventListener('click', () => gotoPage(i));
      d.addEventListener('dragstart', () => { dragFrom = i; });
      d.addEventListener('dragover', (e) => { e.preventDefault(); d.classList.add('drop-before'); });
      d.addEventListener('dragleave', () => d.classList.remove('drop-before'));
      d.addEventListener('drop', (e) => {
        e.preventDefault(); d.classList.remove('drop-before');
        if (dragFrom < 0 || dragFrom === i) return;
        const cur = S.pages[S.cur];
        const [moved] = S.pages.splice(dragFrom, 1);
        S.pages.splice(dragFrom < i ? i - 1 : i, 0, moved);
        S.cur = S.pages.indexOf(cur); dragFrom = -1;
        renderPageList(); scheduleSave();
      });
      list.appendChild(d);
      drawThumb(p, c);
    });
    const active = list.children[S.cur];
    if (active) active.scrollIntoView({ block: 'nearest' });
  }
  let thumbT = 0;
  function scheduleThumb() {
    clearTimeout(thumbT);
    thumbT = setTimeout(() => {
      const el = $('#pageList').children[S.cur];
      if (el && !$('#pages').hidden) drawThumb(page(), el.querySelector('canvas'));
    }, 250);
  }

  // ---------- images in ----------
  function insertImageFile(file, at) {
    if (!file || !file.type.startsWith('image/')) return;
    const r = new FileReader();
    r.onload = () => insertImageData(r.result, file.type, at);
    r.readAsDataURL(file);
  }
  function insertImageData(url, mime, at) {
    const im = new Image();
    im.onload = () => {
      let data = url, iw = im.naturalWidth, ih = im.naturalHeight;
      const MAX = 1800;
      if (Math.max(iw, ih) > MAX) {
        const k = MAX / Math.max(iw, ih), c = document.createElement('canvas');
        c.width = Math.round(iw * k); c.height = Math.round(ih * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        data = mime === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
        iw = c.width; ih = c.height;
      }
      const id = uid(); S.assets[id] = data;
      const v = view();
      const k = Math.min(1, (W * 0.6 / v.s) / iw, (H * 0.6 / v.s) / ih);
      const w = iw * k, h = ih * k;
      const c = at || { x: (W / 2 - v.x) / v.s, y: (H / 2 - v.y) / v.s };
      const o = { type: 'image', asset: id, x: c.x - w / 2, y: c.y - h / 2, w, h };
      snapshot(); page().objects.push(o);
      setTool('select'); S.selected = o;
      render(); changed();
    };
    im.src = url;
  }
  $('#imgInput').addEventListener('change', (e) => { insertImageFile(e.target.files[0]); e.target.value = ''; });
  stage.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  stage.addEventListener('drop', (e) => {
    const f = [...(e.dataTransfer.files || [])].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    e.preventDefault();
    insertImageFile(f, toWorld(e));
  });
  document.addEventListener('paste', (e) => {
    if (editing || e.target.tagName === 'INPUT') return;
    const items = [...(e.clipboardData ? e.clipboardData.items : [])];
    const img = items.find((i) => i.type.startsWith('image/'));
    if (img) { e.preventDefault(); insertImageFile(img.getAsFile()); return; }
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (text && text.trim()) {
      e.preventDefault();
      const v = view(), fs = textSize(), t = text.replace(/\r/g, '').trimEnd();
      snapshot();
      page().objects.push({ type: 'text', x: (W / 2 - v.x) / v.s - 100, y: (H / 2 - v.y) / v.s, text: t, color: S.color, fs, ...measure(t, fs) });
      render(); changed();
    }
  });

  // ---------- export ----------
  function exportRegion(p) {
    const v = p.view;
    let x0 = -v.x / v.s, y0 = -v.y / v.s, x1 = x0 + W / v.s, y1 = y0 + H / v.s;
    for (const o of p.objects) {
      const b = bounds(o);
      x0 = Math.min(x0, b.x - 20); y0 = Math.min(y0, b.y - 20);
      x1 = Math.max(x1, b.x + b.w + 20); y1 = Math.max(y1, b.y + b.h + 20);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function renderPageCanvas(p) {
    const r = exportRegion(p);
    let s = clamp(1920 / r.w, 1, 3);
    if (r.w * r.h * s * s > 16e6) s = Math.sqrt(16e6 / (r.w * r.h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(r.w * s)); c.height = Math.max(1, Math.round(r.h * s));
    const ctx = c.getContext('2d'), v = { x: -r.x * s, y: -r.y * s, s };
    drawBackground(ctx, p.bg, v, c.width, c.height);
    ctx.translate(v.x, v.y); ctx.scale(s, s);
    drawObjects(ctx, p);
    return c;
  }
  function download(href, name) {
    const a = document.createElement('a'); a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  const stamp = () => new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
  function exportPNG() {
    commitText();
    const c = renderPageCanvas(page());
    c.toBlob((b) => { const u = URL.createObjectURL(b); download(u, `MP_WhiteBoard_page${S.cur + 1}_${stamp()}.png`); setTimeout(() => URL.revokeObjectURL(u), 5000); });
  }
  function dataURLBytes(u) {
    const s = atob(u.slice(u.indexOf(',') + 1)), a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function buildPDF(pages) {
    const enc = new TextEncoder(), chunks = [], offs = [];
    let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
    const obj = (id, parts) => { offs[id] = len; push(`${id} 0 obj\n`); [].concat(parts).forEach(push); push('\nendobj\n'); };
    push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    const n = pages.length;
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${n} >>`);
    pages.forEach((pg, i) => {
      const pid = 3 + i * 3, cid = pid + 1, iid = pid + 2;
      const pw = pg.pw.toFixed(2), ph = pg.ph.toFixed(2);
      obj(pid, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im${i} ${iid} 0 R >> >> /Contents ${cid} 0 R >>`);
      const cs = `q ${pw} 0 0 ${ph} 0 0 cm /Im${i} Do Q`;
      obj(cid, `<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
      obj(iid, [`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.bytes.length} >>\nstream\n`, pg.bytes, '\nendstream']);
    });
    const xref = len, total = 3 + n * 3;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) push(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }
  function exportPDF() {
    commitText();
    toast('Building PDF…');
    setTimeout(() => {
      const pages = S.pages.map((p) => {
        const c = renderPageCanvas(p), k = 842 / Math.max(c.width, c.height);
        return { bytes: dataURLBytes(c.toDataURL('image/jpeg', 0.92)), w: c.width, h: c.height, pw: c.width * k, ph: c.height * k };
      });
      const u = URL.createObjectURL(buildPDF(pages));
      download(u, `MP_WhiteBoard_${stamp()}.pdf`);
      setTimeout(() => URL.revokeObjectURL(u), 10000);
      toast(`PDF exported (${pages.length} page${pages.length > 1 ? 's' : ''})`);
    }, 30);
  }

  // ---------- save / load ----------
  function usedAssets() {
    const used = {};
    for (const p of S.pages) for (const o of p.objects) if (o.type === 'image' && S.assets[o.asset]) used[o.asset] = S.assets[o.asset];
    return used;
  }
  function serialize() {
    return {
      app: 'classboard', v: 1, cur: S.cur, defaultBg: S.defaultBg,
      settings: { tool: S.tool, color: S.color, size: S.size, fill: S.fill, showPages: !$('#pages').hidden },
      pages: S.pages.map((p) => ({ id: p.id, bg: p.bg, view: p.view, objects: p.objects })),
      assets: usedAssets(),
    };
  }
  function deserialize(d) {
    if (!d || !Array.isArray(d.pages) || !d.pages.length) return false;
    S.pages = d.pages.map((p) => ({ id: p.id || uid(), bg: p.bg || 'white', view: p.view || { x: 0, y: 0, s: 1 }, objects: Array.isArray(p.objects) ? p.objects : [], undo: [], redo: [] }));
    S.assets = d.assets || {}; imgCache.clear(); bcache = new WeakMap();
    S.cur = clamp(d.cur || 0, 0, S.pages.length - 1);
    S.defaultBg = d.defaultBg || S.pages[S.cur].bg;
    const st = d.settings || {};
    if (st.color) S.color = st.color;
    if (st.size) S.size = st.size;
    S.fill = !!st.fill;
    if (st.tool) S.tool = st.tool === 'laser' ? 'pen' : st.tool;
    $('#pages').hidden = !st.showPages;
    return true;
  }
  let saveT = 0;
  function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(saveNow, 600); }
  function saveNow() {
    clearTimeout(saveT);
    if (!S.pages.length) return;
    store.set(serialize()).catch((e) => toast('Could not save: ' + e.message));
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.addEventListener('beforeunload', saveNow);

  function saveFile() {
    commitText();
    const u = URL.createObjectURL(new Blob([JSON.stringify(serialize())], { type: 'application/json' }));
    download(u, `MP_WhiteBoard_${stamp()}.json`);
    setTimeout(() => URL.revokeObjectURL(u), 5000);
  }
  $('#jsonInput').addEventListener('change', (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    f.text().then((t) => {
      let d; try { d = JSON.parse(t); } catch { d = null; }
      if (!d || d.app !== 'classboard') { alert('That file is not a MP_WhiteBoard board.'); return; }
      if (!confirm('Replace the current board with this file?')) return;
      deserialize(d); applyUI(); toast('Board opened');
    });
  });

  // ---------- keyboard ----------
  const KEYMAP = { v: 'select', g: 'hand', p: 'pen', h: 'highlighter', e: 'eraser', l: 'line', a: 'arrow', r: 'rect', o: 'ellipse', t: 'text', k: 'laser' };
  document.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (e.target === ta || tag === 'INPUT' || tag === 'TEXTAREA' || $('#help').open) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod) {
      if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (k === 'y') { e.preventDefault(); redo(); }
      else if (k === 's') { e.preventDefault(); saveFile(); }
      return;
    }
    if (e.altKey) return;
    if (e.key === ' ') { e.preventDefault(); if (!spaceDown) { spaceDown = true; liveC.style.cursor = 'grab'; } return; }
    if (tag === 'SELECT' || tag === 'BUTTON') e.target.blur();
    if (KEYMAP[k]) setTool(KEYMAP[k]);
    else if (k >= '1' && k <= '8') setColor(PALETTE[+k - 1]);
    else if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
    else if (e.key === 'Escape') { S.selected = null; render(); closeMenu(); }
    else if (e.key === 'ArrowRight' || e.key === 'PageDown') gotoPage(S.cur + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') gotoPage(S.cur - 1);
    else if (k === 'n') addPage();
    else if (k === 'f') toggleFullscreen();
    else if (k === '[') setSize(S.size - (S.size > 10 ? 2 : 1));
    else if (k === ']') setSize(S.size + (S.size >= 10 ? 2 : 1));
    else if (k === '0') resetView();
    else if (k === '+' || k === '=') zoomAt(W / 2, H / 2, 1.25);
    else if (k === '-' || k === '_') zoomAt(W / 2, H / 2, 0.8);
    else if (k === '?') $('#help').showModal();
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ') { spaceDown = false; liveC.style.cursor = cursorFor(S.tool); }
  });

  // ---------- start ----------
  function applyUI() {
    $('#pagesBtn').classList.toggle('on', !$('#pages').hidden);
    $('#fillBtn').classList.toggle('on', S.fill);
    $('#bgSelect').value = page().bg;
    setColor(S.color, false); setSize(S.size); setTool(S.tool);
    resize(); updateZoom(); updateButtons();
  }

  new ResizeObserver(() => resize()).observe(stage);

  store.get().then((d) => {
    if (!deserialize(d)) S.pages = [makePage('white')];
    applyUI();
  }).catch(() => { S.pages = [makePage('white')]; applyUI(); });

  // expose for debugging/tests
  window.__classboard = { S, render, serialize, buildPDF };
})();
