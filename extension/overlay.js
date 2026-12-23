// MP_WhiteBoard page overlay: draw on top of any website. Injected on demand.
(() => {
  if (window.__classboardOverlay) { window.__classboardOverlay.toggle(); return; }

  const COLORS = ['#e03131', '#1971c2', '#2f9e44', '#f08c00', '#1e1e1e', '#ffffff'];
  const ICON = {
    mouse: '<path d="M6 3l12 9-5.5 1.2L10 19z"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    highlighter: '<path d="M9 14l-3 3v3h4l2-2"/><path d="M9 14l8-10 3 3-10 8z"/><path d="M14 21h7"/>',
    arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    eraser: '<path d="M8 20h12"/><path d="M4.5 15.5l9-9a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L12 18H7z"/>',
    laser: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
    board: '<rect x="3" y="4" width="18" height="13" rx="1.5"/><path d="M8 21l4-4 4 4"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
    clear: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    grip: '<circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="15" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="15" cy="18" r="1" fill="currentColor"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24">${ICON[k]}</svg>`;

  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    :host { all: initial; }
    canvas { position: fixed; inset: 0; touch-action: none; }
    .cover { position: fixed; inset: 0; display: none; }
    .bar { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 2px;
      padding: 5px; background: rgba(28, 33, 30, 0.92); border-radius: 12px; box-shadow: 0 6px 24px rgba(0,0,0,.3);
      pointer-events: auto; font: 12px "Segoe UI", Roboto, system-ui, sans-serif; color: #fff; user-select: none; }
    button { all: unset; box-sizing: border-box; width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center;
      border-radius: 8px; cursor: pointer; color: #e8ece9; }
    button:hover { background: rgba(255,255,255,.12); }
    button.on { background: #2f6b4f; color: #fff; }
    .grip { cursor: move; width: 20px; opacity: .6; }
    .sw { width: 20px; height: 20px; border-radius: 50%; margin: 0 2px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.35); }
    .sw.on { box-shadow: 0 0 0 2px rgba(28,33,30,1), 0 0 0 4px #7fd1a5; background-clip: padding-box; }
    .sep { width: 1px; height: 22px; background: rgba(255,255,255,.18); margin: 0 4px; }
    input[type=range] { width: 70px; accent-color: #7fd1a5; }
    svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
  </style>
  <div class="cover"></div>
  <canvas></canvas>
  <div class="bar">
    <button class="grip" title="Drag to move">${svg('grip')}</button>
    <button data-tool="mouse" title="Use the page (Esc)">${svg('mouse')}</button>
    <button data-tool="pen" title="Pen (P)">${svg('pen')}</button>
    <button data-tool="highlighter" title="Highlighter (H)">${svg('highlighter')}</button>
    <button data-tool="arrow" title="Arrow (A)">${svg('arrow')}</button>
    <button data-tool="rect" title="Rectangle (R)">${svg('rect')}</button>
    <button data-tool="eraser" title="Eraser (E)">${svg('eraser')}</button>
    <button data-tool="laser" title="Laser pointer (K)">${svg('laser')}</button>
    <span class="sep"></span>
    <span class="colors"></span>
    <input type="range" min="1" max="24" value="4" title="Size">
    <span class="sep"></span>
    <button data-act="board" title="Cover page with whiteboard / blackboard (B)">${svg('board')}</button>
    <button data-act="undo" title="Undo (Ctrl+Z)">${svg('undo')}</button>
    <button data-act="clear" title="Clear drawings">${svg('clear')}</button>
    <button data-act="hide" title="Hide / show drawings">${svg('eye')}</button>
    <button data-act="close" title="Close (drawings are discarded)">${svg('close')}</button>
  </div>`;
  document.documentElement.appendChild(host);

  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const bar = root.querySelector('.bar');
  const cover = root.querySelector('.cover');
  const sizeIn = root.querySelector('input[type=range]');

  // Two layers: "page" drawings scroll with the document; "board" drawings sit on the cover.
  const layers = { page: [], board: [] };
  const history = { page: [], board: [] };
  const st = { tool: 'pen', color: COLORS[0], size: 4, coverMode: 0, hidden: false }; // coverMode: 0 none, 1 white, 2 chalk
  let W = 0, H = 0, DPR = 1, draft = null, drawing = null, laser = [], raf = 0, cursor = null;
  const layerName = () => (st.coverMode ? 'board' : 'page');
  const offset = () => (st.coverMode ? { x: 0, y: 0 } : { x: window.scrollX, y: window.scrollY });

  // colours
  const colorsEl = root.querySelector('.colors');
  COLORS.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'sw'; b.style.background = c; b.dataset.color = c; b.title = c;
    b.addEventListener('click', () => { st.color = c; syncUI(); if (st.tool === 'mouse' || st.tool === 'eraser' || st.tool === 'laser') setTool('pen'); });
    colorsEl.appendChild(b);
  });
  sizeIn.addEventListener('input', () => { st.size = +sizeIn.value; });

  function syncUI() {
    root.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === st.tool));
    root.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', b.dataset.color === st.color));
    root.querySelector('[data-act=board]').classList.toggle('on', !!st.coverMode);
    root.querySelector('[data-act=hide]').classList.toggle('on', st.hidden);
  }
  function setTool(t) {
    st.tool = t;
    const active = t !== 'mouse';
    canvas.style.pointerEvents = active || st.coverMode ? 'auto' : 'none';
    canvas.style.cursor = t === 'eraser' ? 'none' : t === 'mouse' ? 'default' : 'crosshair';
    cursor = null;
    syncUI(); render();
  }
  function setCover(mode) {
    st.coverMode = mode;
    cover.style.display = mode ? 'block' : 'none';
    cover.style.pointerEvents = mode ? 'auto' : 'none';
    cover.style.background = mode === 1 ? '#ffffff' : '#23392d';
    if (mode === 2 && st.color === '#1e1e1e') st.color = '#ffffff';
    if (mode === 1 && st.color === '#ffffff') st.color = '#1e1e1e';
    if (mode && st.tool === 'mouse') st.tool = 'pen';
    setTool(st.tool);
  }

  function resize() {
    W = window.innerWidth; H = window.innerHeight; DPR = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    render();
  }

  function drawObj(o) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = o.size; ctx.globalAlpha = o.alpha || 1;
    if (o.type === 'stroke') {
      const p = o.pts;
      ctx.beginPath();
      if (p.length === 1) { ctx.arc(p[0][0], p[0][1], o.size / 2, 0, Math.PI * 2); ctx.fill(); }
      else {
        ctx.moveTo(p[0][0], p[0][1]);
        for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
        ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
        ctx.stroke();
      }
    } else if (o.type === 'arrow') {
      ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
      const a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), L = Math.max(12, o.size * 3.2);
      ctx.beginPath();
      ctx.moveTo(o.x2 - L * Math.cos(a - 0.45), o.y2 - L * Math.sin(a - 0.45));
      ctx.lineTo(o.x2, o.y2);
      ctx.lineTo(o.x2 - L * Math.cos(a + 0.45), o.y2 - L * Math.sin(a + 0.45));
      ctx.stroke();
    } else if (o.type === 'rect') {
      ctx.strokeRect(Math.min(o.x1, o.x2), Math.min(o.y1, o.y2), Math.abs(o.x2 - o.x1), Math.abs(o.y2 - o.y1));
    }
    ctx.restore();
  }

  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!st.hidden) {
      const off = offset();
      ctx.save(); ctx.translate(-off.x, -off.y);
      for (const o of layers[layerName()]) drawObj(o);
      if (draft) drawObj(draft);
      ctx.restore();
    }
    if (laser.length) {
      const now = performance.now();
      laser = laser.filter((p) => now - p.t < 900);
      ctx.save(); ctx.lineCap = 'round';
      for (let i = 1; i < laser.length; i++) {
        const a = laser[i - 1], b = laser[i], k = 1 - (now - b.t) / 900;
        ctx.strokeStyle = `rgba(255,40,40,${0.25 * k})`; ctx.lineWidth = 14 * k + 2;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.strokeStyle = `rgba(255,60,60,${k})`; ctx.lineWidth = 4 * k + 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.restore();
    }
    if (cursor) {
      ctx.beginPath(); ctx.arc(cursor.x, cursor.y, cursor.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fill(); ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  function laserLoop() { render(); raf = laser.length ? requestAnimationFrame(laserLoop) : 0; }

  const eraseR = () => Math.max(10, st.size * 3);
  function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l)) : 0;
    return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
  }
  function hits(o, x, y, r) {
    const tol = r + o.size / 2;
    if (o.type === 'stroke') {
      const p = o.pts;
      if (p.length === 1) return Math.hypot(x - p[0][0], y - p[0][1]) < tol;
      for (let i = 1; i < p.length; i++) if (segDist(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) < tol) return true;
      return false;
    }
    if (o.type === 'arrow') return segDist(x, y, o.x1, o.y1, o.x2, o.y2) < tol;
    const x0 = Math.min(o.x1, o.x2), x1 = Math.max(o.x1, o.x2), y0 = Math.min(o.y1, o.y2), y1 = Math.max(o.y1, o.y2);
    return [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]].some((s) => segDist(x, y, ...s) < tol);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || st.tool === 'mouse') return;
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    const off = offset(), x = e.clientX + off.x, y = e.clientY + off.y;
    const L = layerName();
    if (st.tool === 'laser') { drawing = 'laser'; laser.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (!raf) raf = requestAnimationFrame(laserLoop); return; }
    if (st.tool === 'eraser') { history[L].push(layers[L].slice()); drawing = { erase: true, changed: false }; erase(e); return; }
    if (st.tool === 'pen' || st.tool === 'highlighter') {
      const hl = st.tool === 'highlighter';
      draft = { type: 'stroke', color: st.color, size: hl ? st.size * 4 + 6 : st.size, alpha: hl ? 0.35 : 1, pts: [[x, y]] };
    } else {
      draft = { type: st.tool, color: st.color, size: st.size, x1: x, y1: y, x2: x, y2: y };
    }
    drawing = 'draft';
    render();
  });
  function erase(e) {
    const off = offset(), L = layerName(), n = layers[L].length;
    layers[L] = layers[L].filter((o) => !hits(o, e.clientX + off.x, e.clientY + off.y, eraseR()));
    if (layers[L].length !== n) drawing.changed = true;
  }
  canvas.addEventListener('pointermove', (e) => {
    if (st.tool === 'eraser') cursor = { x: e.clientX, y: e.clientY, r: eraseR() };
    if (!drawing) { if (cursor) render(); return; }
    const off = offset();
    if (drawing === 'laser') { laser.push({ x: e.clientX, y: e.clientY, t: performance.now() }); return; }
    if (drawing.erase) { erase(e); render(); return; }
    if (draft.type === 'stroke') {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ce of (evs.length ? evs : [e])) {
        const x = ce.clientX + off.x, y = ce.clientY + off.y, l = draft.pts[draft.pts.length - 1];
        if (Math.hypot(x - l[0], y - l[1]) >= 1.2) draft.pts.push([x, y]);
      }
    } else {
      draft.x2 = e.clientX + off.x; draft.y2 = e.clientY + off.y;
      if (e.shiftKey && draft.type === 'rect') {
        const m = Math.max(Math.abs(draft.x2 - draft.x1), Math.abs(draft.y2 - draft.y1));
        draft.x2 = draft.x1 + Math.sign(draft.x2 - draft.x1 || 1) * m; draft.y2 = draft.y1 + Math.sign(draft.y2 - draft.y1 || 1) * m;
      }
    }
    render();
  });
  function up() {
    const L = layerName();
    if (drawing && drawing.erase && !drawing.changed) history[L].pop();
    if (drawing === 'draft' && draft) {
      const tiny = draft.type !== 'stroke' && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 4;
      if (!tiny) { history[L].push(layers[L].slice()); layers[L].push(draft); }
    }
    draft = null; drawing = null;
    render();
  }
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if (cursor && !drawing) { cursor = null; render(); } });

  // toolbar actions
  root.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  function undo() { const L = layerName(); if (history[L].length) { layers[L] = history[L].pop(); render(); } }
  const actions = {
    board: () => setCover((st.coverMode + 1) % 3),
    undo,
    clear: () => { const L = layerName(); if (layers[L].length) { history[L].push(layers[L].slice()); layers[L] = []; render(); } },
    hide: () => { st.hidden = !st.hidden; syncUI(); render(); },
    close: destroy,
  };
  root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.act]()));

  // drag the toolbar
  const grip = root.querySelector('.grip');
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      bar.style.transform = 'none';
      bar.style.left = Math.max(0, Math.min(window.innerWidth - r.width, ev.clientX - dx)) + 'px';
      bar.style.top = Math.max(0, Math.min(window.innerHeight - r.height, ev.clientY - dy)) + 'px';
    };
    const stop = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', stop); };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', stop);
  });

  // keyboard (only when not typing in the page)
  function onKey(e) {
    if (host.style.display === 'none') return;
    const t = e.composedPath()[0];
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const drawingMode = st.tool !== 'mouse' || st.coverMode;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && drawingMode) { e.preventDefault(); e.stopPropagation(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (st.coverMode) setCover(0); setTool('mouse'); return; }
    if (!drawingMode) return;
    const map = { p: 'pen', h: 'highlighter', a: 'arrow', r: 'rect', e: 'eraser', k: 'laser' };
    const k = e.key.toLowerCase();
    if (map[k]) { setTool(map[k]); e.preventDefault(); e.stopPropagation(); }
    else if (k === 'b') { actions.board(); e.preventDefault(); e.stopPropagation(); }
  }
  window.addEventListener('keydown', onKey, true);
  const onScroll = () => { if (!st.coverMode) render(); };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', resize);

  function destroy() {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', resize);
    host.remove();
    delete window.__classboardOverlay;
  }

  window.__classboardOverlay = {
    toggle() {
      const hidden = host.style.display === 'none';
      host.style.display = hidden ? '' : 'none';
    },
  };

  resize();
  setTool('pen');
})();
