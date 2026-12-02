// Pointer Events によるふせんドラッグ・ボードのパン・矢印キー移動
// api: { getView, setView(x,y,commit), getNote(id), liveMove(id,x,y), commitMove(id,x,y), select(id|null), front(id), focusBody(id) }
const THRESHOLD = 4;

export function initDrag(viewport, api) {
  const pointers = new Map(); // 背景パン用
  let pan = null;
  let drag = null;
  let rs = null;

  viewport.addEventListener('pointerdown', (e) => {
    if (e.button > 0 && e.pointerType === 'mouse') return;
    const noteEl = e.target.closest('.note');
    if (noteEl) {
      const id = noteEl.dataset.id;
      api.select(id);
      api.front(id);
      if (e.target.closest('.resize')) { // 右下の角でサイズ変更
        const n = api.getNote(id);
        rs = { id, el: noteEl, h: e.target.closest('.resize'), pid: e.pointerId, sx: e.clientX, sy: e.clientY, ow: n.w, oh: n.h, moved: false };
        try { rs.h.setPointerCapture(e.pointerId); } catch { /* 合成イベント等は無視 */ }
        return;
      }
      if (e.target.closest('.grip')) {
        const n = api.getNote(id);
        drag = { id, el: noteEl, grip: e.target.closest('.grip'), pid: e.pointerId, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
        drag.grip.setPointerCapture(e.pointerId);
      }
      return;
    }
    if (e.target.closest('.selbar, .toolbar, .empty .btn')) return;
    // 背景: パン開始(2本指対応)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { viewport.setPointerCapture(e.pointerId); } catch { /* 合成イベント等は無視 */ }
    const v = api.getView();
    pan = pan || { vx: v.x, vy: v.y, moved: false };
    viewport.classList.add('panning');
  });

  viewport.addEventListener('pointermove', (e) => {
    if (rs && e.pointerId === rs.pid) {
      const dx = e.clientX - rs.sx, dy = e.clientY - rs.sy;
      if (!rs.moved && Math.hypot(dx, dy) < THRESHOLD) return;
      if (!rs.moved) { rs.moved = true; rs.el.classList.add('resizing'); }
      api.liveResize(rs.id, rs.ow + dx, rs.oh + dy);
      return;
    }
    if (drag && e.pointerId === drag.pid) {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < THRESHOLD) return;
      if (!drag.moved) { drag.moved = true; drag.el.classList.add('dragging'); }
      api.liveMove(drag.id, drag.ox + dx, drag.oy + dy);
      return;
    }
    const p = pointers.get(e.pointerId);
    if (p && pan) {
      const dx = (e.clientX - p.x) / pointers.size, dy = (e.clientY - p.y) / pointers.size;
      p.x = e.clientX; p.y = e.clientY;
      if (dx || dy) {
        pan.moved = true;
        const v = api.getView();
        api.setView(v.x + dx, v.y + dy, false);
      }
    }
  });

  const end = (e) => {
    if (rs && e.pointerId === rs.pid) {
      const r = rs; rs = null;
      r.el.classList.remove('resizing');
      if (r.moved) api.commitResize(r.id, e.type === 'pointerup' ? r.ow + (e.clientX - r.sx) : r.ow, e.type === 'pointerup' ? r.oh + (e.clientY - r.sy) : r.oh);
      return;
    }
    if (drag && e.pointerId === drag.pid) {
      const d = drag; drag = null;
      d.el.classList.remove('dragging');
      if (d.moved && e.type === 'pointerup') {
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
        api.commitMove(d.id, d.ox + dx, d.oy + dy);
      } else if (d.moved) {
        api.commitMove(d.id, d.ox, d.oy); // cancel
      } else if (e.type === 'pointerup') {
        api.focusBody(d.id); // 4px未満=クリック → 編集
      }
      return;
    }
    if (pointers.has(e.pointerId)) {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        viewport.classList.remove('panning');
        const v = api.getView();
        api.setView(v.x, v.y, true);
        if (!pan.moved && e.type === 'pointerup') api.select(null);
        pan = null;
      }
    }
  };
  viewport.addEventListener('pointerup', end);
  viewport.addEventListener('pointercancel', end);

  // ホイール/トラックパッドでパン
  viewport.addEventListener('wheel', (e) => {
    if (e.ctrlKey) return;
    if (e.target.closest('textarea, .items')) {
      const sc = e.target.closest('textarea, .items');
      if (sc.scrollHeight > sc.clientHeight) return; // 内部スクロール優先
    }
    e.preventDefault();
    const v = api.getView();
    api.setView(v.x - e.deltaX, v.y - e.deltaY, true);
  }, { passive: false });

  // 矢印キーで移動(ドラッグの代替操作)
  viewport.addEventListener('keydown', (e) => {
    if (!e.target.classList?.contains('note')) return;
    const step = e.shiftKey ? 40 : 8;
    if (e.altKey) { // Alt+矢印でサイズ変更
      const s = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!s) return;
      e.preventDefault();
      const n = api.getNote(e.target.dataset.id);
      if (n) api.commitResize(n.id, n.w + s[0], n.h + s[1]);
      return;
    }
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const n = api.getNote(e.target.dataset.id);
    if (n) api.commitMove(n.id, n.x + d[0], n.y + d[1]);
  });
}
