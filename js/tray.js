// 画面下のトレイ: タブをタップ=中央に追加 / 上へスワイプ=付箋を引き出して好きな場所に置く
// api: { colors, label(color), size:{w,h}, addCenter(color), addAt(color, clientX, clientY) }
const DRAG_START = 14;

export function initTray(tray, api) {
  for (const c of api.colors) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab';
    b.dataset.color = c;
    b.setAttribute('aria-label', `${api.label(c)}のふせんを追加。上へドラッグまたはタップ`);
    b.title = `${api.label(c)}のふせん(上へドラッグ / タップ)`;
    tray.append(b);
  }

  let g = null; // {tab,color,pid,sx,sy,ghost}
  const removeGhost = () => { g?.ghost?.remove(); };
  const overTray = (y) => y >= tray.getBoundingClientRect().top - 8;

  tray.addEventListener('pointerdown', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab || (e.button > 0 && e.pointerType === 'mouse')) return;
    g = { tab, color: tab.dataset.color, pid: e.pointerId, sx: e.clientX, sy: e.clientY, ghost: null };
    try { tab.setPointerCapture(e.pointerId); } catch { /* 合成イベント等は無視 */ }
    tab.classList.add('pressed');
  });

  tray.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.pid) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.ghost) {
      if (Math.hypot(dx, dy) < DRAG_START || dy >= 0) return; // 上方向へ動いた時だけ引き出す
      const gh = document.createElement('div');
      gh.className = 'note ghost';
      gh.dataset.color = g.color;
      const paper = document.createElement('div');
      paper.className = 'paper';
      gh.append(paper);
      gh.style.setProperty('--w', api.size.w + 'px');
      gh.style.setProperty('--h', api.size.h + 'px');
      document.body.append(gh);
      g.ghost = gh;
    }
    g.ghost.style.setProperty('--x', e.clientX - api.size.w / 2 + 'px');
    g.ghost.style.setProperty('--y', e.clientY - 24 + 'px');
    g.ghost.classList.toggle('cancel', overTray(e.clientY)); // トレイに戻すとキャンセルの合図
  });

  const finish = (e) => {
    if (!g || e.pointerId !== g.pid) return;
    const cur = g;
    removeGhost();
    cur.tab.classList.remove('pressed');
    g = null;
    if (e.type !== 'pointerup') return; // cancel
    if (cur.ghost) {
      if (!overTray(e.clientY)) api.addAt(cur.color, e.clientX, e.clientY); // トレイ外で離した時だけ作成
    } else {
      api.addCenter(cur.color); // タップ
    }
  };
  tray.addEventListener('pointerup', finish);
  tray.addEventListener('pointercancel', finish);

  // キーボード(Enter/Space)で追加。マウス/タッチ由来の click は pointerup で処理済みなので無視
  tray.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    if (e.detail === 0) api.addCenter(tab.dataset.color);
  });
}
