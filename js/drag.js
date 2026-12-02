// Pointer Events による付箋ドラッグ(付箋全体が掴める)・サイズ変更・ボードのパン・矢印キー操作
// 移動量が4px未満で離したら「タップ」とみなし、api.open(id) で詳細を開く。
// api: { getView, setView(x,y,commit), getNote, liveMove, commitMove, liveResize, commitResize, select, front, open }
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
      if (e.target.closest('.tip')) return; // 確認欄のタップは click で処理
      const n = api.getNote(id);
      if (e.target.closest('.resize')) { // 右下の角でサイズ変更
        rs = { id, el: noteEl, h: e.target.closest('.resize'), pid: e.pointerId, sx: e.clientX, sy: e.clientY, ow: n.w, oh: n.h, moved: false };
        try { rs.h.setPointerCapture(e.pointerId); } catch { /* 合成イベント等は無視 */ }
        return;
      }
      drag = { id, el: noteEl, pid: e.pointerId, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
      try { noteEl.setPointerCapture(e.pointerId); } catch { /* 合成イベント等は無視 */ }
      return;
    }
    if (e.target.closest('.selbar, .toolbar')) return;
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
      if (r.moved) {
        const up = e.type === 'pointerup';
        api.commitResize(r.id, up ? r.ow + (e.clientX - r.sx) : r.ow, up ? r.oh + (e.clientY - r.sy) : r.oh);
      }
      return;
    }
    if (drag && e.pointerId === drag.pid) {
      const d = drag; drag = null;
      d.el.classList.remove('dragging');
      if (d.moved && e.type === 'pointerup') {
        api.commitMove(d.id, d.ox + (e.clientX - d.sx), d.oy + (e.clientY - d.sy));
      } else if (d.moved) {
        api.commitMove(d.id, d.ox, d.oy); // cancel
      } else if (e.type === 'pointerup') {
        api.open(d.id); // 4px未満=タップ → 詳細を開く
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
    e.preventDefault();
    const v = api.getView();
    api.setView(v.x - e.deltaX, v.y - e.deltaY, true);
  }, { passive: false });

  // キーボード: Enter=詳細 / 矢印=移動 / Alt+矢印=サイズ変更(ドラッグの代替操作)
  viewport.addEventListener('keydown', (e) => {
    if (!e.target.classList?.contains('note')) return;
    const id = e.target.dataset.id;
    if (e.key === 'Enter') { e.preventDefault(); api.open(id); return; }
    const step = e.shiftKey ? 40 : 8;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const n = api.getNote(id);
    if (!n) return;
    if (e.altKey) api.commitResize(id, n.w + d[0], n.h + d[1]);
    else api.commitMove(id, n.x + d[0], n.y + d[1]);
  });
}
