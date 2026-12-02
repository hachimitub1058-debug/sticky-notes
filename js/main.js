import { COLORS, uid, SIZE, clampSize } from './schema.js';
import * as S from './store.js';
import { createNoteEl, syncNoteEl } from './note.js';
import { initDrag } from './drag.js';
import { exportJSON, parseImport, applyImport } from './io.js';

const $ = (s, r = document) => r.querySelector(s);
const store = S.createStore();
const viewport = $('#viewport'), board = $('#board'), selbar = $('#selbar'), drawer = $('#drawer');
const COLOR_LABEL = { butter: '黄色', peach: 'ピンク', mint: '緑', sky: '青', lilac: '紫' };
const THEME_LABEL = { auto: '自動', light: 'ライト', dark: 'ダーク' };

const els = new Map();
let selectedId = null;
let firstRender = true;
let pendingFocus = null; // {id, item?, caret?}
let liveView = { ...S.activeBoard(store.get()).view, scale: 1 };
let renderedBoard = null;

/* ---------- ユーティリティ ---------- */
function toast(msg, action) {
  const t = document.createElement('div');
  t.className = 'toast';
  const span = document.createElement('span');
  span.textContent = msg;
  t.append(span);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { action.fn(); t.remove(); };
    t.append(b);
  }
  $('#toasts').append(t);
  setTimeout(() => t.remove(), action ? 7000 : 4000);
}
function ask(title, body, buttons, input = null) {
  const dlg = $('#dlg');
  $('#dlg-title').textContent = title;
  $('#dlg-body').textContent = body;
  $('#dlg-body').hidden = !body;
  const inp = $('#dlg-input');
  inp.hidden = !input;
  if (input) { inp.value = input.value; inp.setAttribute('aria-label', input.label); inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); box.querySelector('.primary')?.click(); } }; }
  const box = $('#dlg-actions');
  box.replaceChildren();
  return new Promise((resolve) => {
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn' + (b.primary ? ' primary' : '');
      btn.textContent = b.label;
      btn.onclick = () => dlg.close(b.value);
      box.append(btn);
    }
    dlg.onclose = () => resolve(dlg.returnValue || null);
    dlg.returnValue = '';
    dlg.showModal();
    if (input) { inp.focus(); inp.select(); }
  });
}
const st = () => store.get();
const getNote = (id) => st().notes.find((n) => n.id === id);
const setState = (next, opts) => store.set(next, opts);

/* ---------- ビュー(パン) ---------- */
function applyView() {
  viewport.style.setProperty('--vx', liveView.x + 'px');
  viewport.style.setProperty('--vy', liveView.y + 'px');
  board.style.setProperty('--vx', liveView.x + 'px');
  board.style.setProperty('--vy', liveView.y + 'px');
  viewport.style.setProperty('--bgx', liveView.x + 'px');
  viewport.style.setProperty('--bgy', liveView.y + 'px');
  positionSelbar();
}
function setView(x, y, commit) {
  liveView = { x, y, scale: 1 };
  applyView();
  if (commit) setState(S.setBoardView(st(), liveView));
}

/* ---------- 選択ツールバー ---------- */
function positionSelbar() {
  const n = selectedId && getNote(selectedId);
  if (!n || n.deletedAt != null || n.boardId !== st().activeBoard) { selbar.hidden = true; return; }
  const el = els.get(n.id);
  const lx = el ? parseFloat(el.style.getPropertyValue('--x')) : n.x;
  const ly = el ? parseFloat(el.style.getPropertyValue('--y')) : n.y;
  selbar.hidden = false;
  const w = selbar.offsetWidth || 260, h = selbar.offsetHeight || 52;
  const nh = el ? parseFloat(el.style.getPropertyValue('--h')) : n.h;
  const nw = el ? parseFloat(el.style.getPropertyValue('--w')) : n.w;
  let x = lx + liveView.x + nw / 2 - w / 2;
  let y = ly + liveView.y - h - 10;
  if (y < 70) y = ly + liveView.y + nh + 10; // 画面上端では下に出す
  x = Math.max(8, Math.min(innerWidth - w - 8, x));
  y = Math.max(8, Math.min(innerHeight - h - 8, y));
  selbar.style.left = x + 'px';
  selbar.style.top = y + 'px';
}
function select(id) {
  if (selectedId === id) return;
  selectedId = id;
  els.forEach((el, k) => el.classList.toggle('selected', k === id));
  renderSwatches();
  positionSelbar();
}

/* ---------- 色スウォッチ ---------- */
function buildSwatches(container, current, onPick) {
  container.replaceChildren();
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sw'; b.dataset.color = c;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(c === current));
    b.setAttribute('aria-label', COLOR_LABEL[c]);
    b.title = COLOR_LABEL[c];
    b.append(document.createElement('i'));
    b.onclick = () => onPick(c);
    container.append(b);
  }
}
function renderSwatches() {
  buildSwatches($('#default-colors'), st().settings.defaultColor, (c) =>
    setState({ ...st(), settings: { ...st().settings, defaultColor: c } }));
  const n = selectedId && getNote(selectedId);
  if (n) buildSwatches($('#sel-colors'), n.color, (c) => setState(S.setColor(st(), n.id, c)));
}

/* ---------- 描画 ---------- */
function render(state) {
  if (state.activeBoard !== renderedBoard) { // ボード切替: 即座に入れ替え(アニメなし)
    const switching = renderedBoard !== null;
    renderedBoard = state.activeBoard;
    board.replaceChildren(); els.clear();
    if (switching) { selectedId = null; firstRender = true; }
    liveView = { ...S.activeBoard(state).view, scale: 1 };
    applyView();
  }
  const live = S.boardNotes(state);
  const seen = new Set();
  state.notes.forEach((n, z) => {
    if (n.deletedAt != null || n.boardId !== state.activeBoard) return;
    seen.add(n.id);
    let el = els.get(n.id);
    if (!el) {
      el = createNoteEl(n);
      els.set(n.id, el);
      board.append(el);
      if (!firstRender) {
        el.classList.add('pop');
        el.addEventListener('animationend', () => el.classList.remove('pop'), { once: true });
      }
    }
    // ドラッグ中は座標を上書きしない
    if (el.classList.contains('dragging')) {
      const keep = { x: el.style.getPropertyValue('--x'), y: el.style.getPropertyValue('--y') };
      syncNoteEl(el, n, z);
      el.style.setProperty('--x', keep.x); el.style.setProperty('--y', keep.y);
    } else syncNoteEl(el, n, z);
    el.classList.toggle('selected', n.id === selectedId);
  });
  for (const [id, el] of els) {
    if (seen.has(id)) continue;
    els.delete(id);
    el.classList.add('leaving');
    const rm = () => el.remove();
    el.addEventListener('animationend', rm, { once: true });
    setTimeout(rm, 400); // transitionend/animationend に依存しない保険
  }
  if (selectedId && !seen.has(selectedId)) selectedId = null;

  firstRender = false;
  $('#empty').hidden = live.length > 0;
  $('#board-name').textContent = S.activeBoard(state).name;
  $('#empty-sub').textContent = S.trashedNotes(state).length ? 'ゴミ箱から復元することもできます。' : 'ボードのどこにでも自由に貼れます。';
  const tn = S.trashedNotes(state).length;
  $('#trash-badge').hidden = !tn; $('#trash-badge').textContent = String(tn);
  $('#theme-label').textContent = THEME_LABEL[state.settings.theme];
  window.__applyTheme?.(state.settings.theme);
  renderSwatches();
  if (!drawer.hidden) renderTrash();
  positionSelbar();

  if (pendingFocus) {
    const el = els.get(pendingFocus.id);
    const target = pendingFocus.item
      ? el?.querySelector(`[data-item="${pendingFocus.item}"] input`)
      : el?.querySelector('textarea, .item input');
    if (target) {
      target.focus();
      if (pendingFocus.caret === 'end') target.setSelectionRange(target.value.length, target.value.length);
      pendingFocus = null;
    }
  }
}

/* ---------- ふせん操作 ---------- */
function newNote(partial = {}) {
  const s = st();
  let x = Math.round(innerWidth / 2 - liveView.x - SIZE.defW / 2);
  let y = Math.round(innerHeight / 2 - liveView.y - SIZE.defH / 2);
  const live = S.boardNotes(s);
  while (live.some((n) => Math.abs(n.x - x) < 12 && Math.abs(n.y - y) < 12)) { x += 24; y += 24; } // カスケード
  const r = S.addNote(s, { x, y, ...partial });
  pendingFocus = { id: r.note.id };
  selectedId = r.note.id;
  setState(r.state);
  return r.note;
}
function trash(id) {
  const n = getNote(id);
  if (!n) return;
  setState(S.trashNote(st(), id));
  toast('ゴミ箱に移動しました', { label: '元に戻す', fn: () => setState(S.restoreNote(st(), id)) });
}
function ensureVisible(id) {
  const n = getNote(id);
  const vv = window.visualViewport;
  if (!n || !vv) return;
  const bottom = n.y + n.h + liveView.y + 16;
  const limit = vv.height - 8;
  if (bottom > limit) setView(liveView.x, liveView.y - (bottom - limit), true);
  const top = n.y + liveView.y;
  if (top < 70 && vv.height < innerHeight) setView(liveView.x, liveView.y + (70 - top), true);
}

initDrag(viewport, {
  getView: () => liveView,
  setView,
  getNote,
  select,
  front: (id) => setState(S.bringToFront(st(), id), { persist: false }),
  liveMove(id, x, y) {
    const el = els.get(id);
    el.style.setProperty('--x', x + 'px');
    el.style.setProperty('--y', y + 'px');
    positionSelbar();
  },
  commitMove: (id, x, y) => setState(S.moveNote(st(), id, Math.round(x), Math.round(y))),
  liveResize(id, w, h) {
    const el = els.get(id), c = clampSize(w, h);
    el.style.setProperty('--w', c.w + 'px');
    el.style.setProperty('--h', c.h + 'px');
    positionSelbar();
  },
  commitResize: (id, w, h) => setState(S.resizeNote(st(), id, w, h)),
  focusBody(id) { pendingFocus = { id, caret: 'end' }; render(st()); },
});

/* ---------- 本文入力(イベント委譲) ---------- */
board.addEventListener('input', (e) => {
  const noteEl = e.target.closest('.note');
  if (!noteEl) return;
  const id = noteEl.dataset.id;
  const n = getNote(id);
  if (!n) return;
  if (e.target.tagName === 'TEXTAREA') {
    const v = e.target.value;
    if (!e.isComposing && /^- /.test(v)) { // 行頭「- 」でチェックリスト化
      const items = v.split('\n').map((l) => l.replace(/^- ?/, '')).map((t) => ({ id: uid(), t, done: false }));
      pendingFocus = { id, item: items[items.length - 1].id, caret: 'end' };
      setState(S.updateNote(st(), id, { type: 'checklist', text: '', items }));
      return;
    }
    setState(S.updateNote(st(), id, { text: v }));
  } else if (e.target.tagName === 'INPUT') {
    const itemId = e.target.closest('.item').dataset.item;
    setState(S.updateNote(st(), id, { items: n.items.map((i) => (i.id === itemId ? { ...i, t: e.target.value } : i)) }));
  }
});
board.addEventListener('click', (e) => {
  const chk = e.target.closest('.chk');
  if (!chk) return;
  const id = chk.closest('.note').dataset.id, itemId = chk.closest('.item').dataset.item;
  const n = getNote(id);
  setState(S.updateNote(st(), id, { items: n.items.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i)) }));
});
board.addEventListener('keydown', (e) => {
  if (e.target.tagName !== 'INPUT') return;
  if (e.isComposing || e.keyCode === 229) return; // IME変換中は無視
  const noteEl = e.target.closest('.note'), id = noteEl.dataset.id, n = getNote(id);
  const itemId = e.target.closest('.item').dataset.item;
  const idx = n.items.findIndex((i) => i.id === itemId);
  if (e.key === 'Enter') {
    e.preventDefault();
    const it = { id: uid(), t: '', done: false };
    const items = [...n.items.slice(0, idx + 1), it, ...n.items.slice(idx + 1)];
    pendingFocus = { id, item: it.id };
    setState(S.updateNote(st(), id, { items }));
  } else if (e.key === 'Backspace' && e.target.value === '' && n.items.length > 1) {
    e.preventDefault();
    const prev = n.items[idx - 1] || n.items[idx + 1];
    pendingFocus = { id, item: prev.id, caret: 'end' };
    setState(S.updateNote(st(), id, { items: n.items.filter((i) => i.id !== itemId) }));
  }
});
board.addEventListener('focusin', (e) => {
  const noteEl = e.target.closest('.note');
  if (!noteEl) return;
  select(noteEl.dataset.id);
  if (e.target.matches('textarea, input')) {
    noteEl.classList.add('editing');
    setTimeout(() => ensureVisible(noteEl.dataset.id), 320);
  }
});
board.addEventListener('focusout', (e) => {
  const noteEl = e.target.closest('.note');
  if (noteEl && !noteEl.contains(e.relatedTarget)) noteEl.classList.remove('editing');
  // 空のチェック項目だけが残った場合などはそのまま維持(データ損失を避ける)
});
window.visualViewport?.addEventListener('resize', () => {
  const ed = document.activeElement?.closest?.('.note');
  if (ed) ensureVisible(ed.dataset.id);
});

/* ---------- ゴミ箱ドロワー ---------- */
let lastFocus = null;
function renderTrash() {
  const list = $('#trash-list');
  const items = S.trashedNotes(st()).sort((a, b) => b.deletedAt - a.deletedAt);
  list.replaceChildren();
  for (const n of items) {
    const li = document.createElement('li');
    li.className = 'trash-item';
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = `var(--n-${n.color}-bg)`;
    const p = document.createElement('p');
    p.textContent = (n.type === 'checklist' ? n.items.map((i) => i.t).join(' / ') : n.text).trim() || '(空のふせん)';
    const row = document.createElement('div'); row.className = 'row';
    for (const [act, label] of [['restore', '復元'], ['purge', '完全に削除']]) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.dataset.act = act; b.dataset.id = n.id; b.textContent = label;
      row.append(b);
    }
    li.append(dot, p, row);
    list.append(li);
  }
  $('#trash-empty').hidden = items.length > 0;
  $('#empty-trash-btn').hidden = items.length === 0;
}
function openTrash() {
  lastFocus = document.activeElement;
  drawer.hidden = false; $('#scrim').hidden = false;
  renderTrash();
  $('[data-act="close-trash"]').focus();
}
function closeTrash() {
  drawer.hidden = true; $('#scrim').hidden = true;
  lastFocus?.focus?.();
}
drawer.addEventListener('keydown', (e) => { // フォーカストラップ
  if (e.key !== 'Tab') return;
  const f = [...drawer.querySelectorAll('button:not([hidden])')];
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
$('#scrim').addEventListener('click', closeTrash);

/* ---------- メニュー / 書き出し / 読み込み / 全体表示 ---------- */
const menu = $('#menu'), menuBtn = $('[data-act="menu"]');
const bmenu = $('#board-menu'), bBtn = $('#board-btn');
const setMenu = (open) => { menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); };
function renderBoardMenu() {
  bmenu.replaceChildren();
  for (const b of st().boards) {
    const it = document.createElement('button');
    it.type = 'button'; it.setAttribute('role', 'menuitem'); it.dataset.act = 'board-switch'; it.dataset.id = b.id;
    it.textContent = b.name;
    if (b.id === st().activeBoard) it.setAttribute('aria-current', 'true');
    bmenu.append(it);
  }
  bmenu.append(document.createElement('hr'));
  const add = [['board-new', '＋ 新しいボード'], ['board-rename', 'このボードの名前を変更'], ['board-delete', 'このボードを削除']];
  for (const [act, label] of add) {
    const it = document.createElement('button');
    it.type = 'button'; it.setAttribute('role', 'menuitem'); it.dataset.act = act; it.textContent = label;
    if (act === 'board-delete') { it.className = 'danger'; it.disabled = st().boards.length <= 1; }
    bmenu.append(it);
  }
}
const setBoardMenu = (open) => { if (open) renderBoardMenu(); bmenu.hidden = !open; bBtn.setAttribute('aria-expanded', String(open)); };
document.addEventListener('pointerdown', (e) => {
  if (!menu.hidden && !e.target.closest('#menu, [data-act="menu"]')) setMenu(false);
  if (!bmenu.hidden && !e.target.closest('#board-menu, #board-btn')) setBoardMenu(false);
});

function download() {
  const blob = new Blob([exportJSON(st())], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `sticky-notes-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const imported = parseImport(await f.text());
    let mode = 'replace';
    if (S.liveNotes(st()).length) {
      mode = await ask('読み込み方法', `${imported.notes.length}件のふせんを読み込みます。現在のデータは自動でバックアップされます。`, [
        { label: 'キャンセル', value: 'cancel' },
        { label: '追加(マージ)', value: 'merge' },
        { label: '置き換え', value: 'replace', primary: true },
      ]);
      if (!mode || mode === 'cancel') return;
    }
    try { localStorage.setItem(S.BACKUP_KEY, JSON.stringify(st())); } catch { /* 容量超過は無視 */ }
    setState(applyImport(st(), imported, mode));
    toast(`${imported.notes.length}件を読み込みました`);
  } catch (err) {
    toast(`読み込めませんでした: ${err.message}`);
  }
});
function fit() {
  const live = S.boardNotes(st());
  if (!live.length) return setView(0, 0, true);
  const minX = Math.min(...live.map((n) => n.x)), maxX = Math.max(...live.map((n) => n.x + n.w));
  const minY = Math.min(...live.map((n) => n.y)), maxY = Math.max(...live.map((n) => n.y + n.h));
  setView(Math.round(innerWidth / 2 - (minX + maxX) / 2), Math.round(innerHeight / 2 - (minY + maxY) / 2), true);
}

/* ---------- クリック委譲(ツールバー/ドロワー/空状態) ---------- */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act !== 'menu') setMenu(false);
  if (act !== 'board-menu') setBoardMenu(false);
  switch (act) {
    case 'board-menu': setMenu(false); setBoardMenu(bmenu.hidden); break;
    case 'board-switch': setState(S.switchBoard(st(), b.dataset.id)); break;
    case 'board-new': {
      const name = await ask('新しいボード', '', [{ label: 'キャンセル', value: 'no' }, { label: '作成', value: 'ok', primary: true }],
        { value: `ボード${st().boards.length + 1}`, label: 'ボード名' });
      if (name === 'ok') {
        const r = S.addBoard(st(), $('#dlg-input').value);
        if (!r.board) return toast('ボードは最大30個までです');
        setState(r.state);
      }
      break;
    }
    case 'board-rename': {
      const cur = S.activeBoard(st());
      const v = await ask('ボード名を変更', '', [{ label: 'キャンセル', value: 'no' }, { label: '保存', value: 'ok', primary: true }],
        { value: cur.name, label: 'ボード名' });
      if (v === 'ok') setState(S.renameBoard(st(), cur.id, $('#dlg-input').value));
      break;
    }
    case 'board-delete': {
      const cur = S.activeBoard(st());
      if (st().boards.length <= 1) break;
      const n = S.boardNotes(st()).length;
      const v = await ask(`「${cur.name}」を削除しますか?`, n ? `中のふせん(${n}枚)はゴミ箱に移動します。` : 'このボードは空です。', [
        { label: 'キャンセル', value: 'no' }, { label: '削除', value: 'yes', primary: true }]);
      if (v === 'yes') {
        setState(S.deleteBoard(st(), cur.id));
        if (n) toast(`ふせん${n}枚をゴミ箱に移動しました`);
      }
      break;
    }
    case 'new': newNote(); break;
    case 'fit': fit(); break;
    case 'trash': openTrash(); break;
    case 'close-trash': closeTrash(); break;
    case 'menu': setMenu(menu.hidden); break;
    case 'export': download(); break;
    case 'import': $('#file').click(); break;
    case 'theme': {
      const order = ['auto', 'light', 'dark'];
      const next = order[(order.indexOf(st().settings.theme) + 1) % 3];
      setState({ ...st(), settings: { ...st().settings, theme: next } });
      break;
    }
    case 'convert': if (selectedId) setState(S.convertType(st(), selectedId)); break;
    case 'delete': if (selectedId) trash(selectedId); break;
    case 'restore': setState(S.restoreNote(st(), b.dataset.id)); break;
    case 'purge': {
      const v = await ask('完全に削除しますか?', 'この操作は元に戻せません。', [
        { label: 'キャンセル', value: 'no' }, { label: '完全に削除', value: 'yes', primary: true }]);
      if (v === 'yes') setState(S.deleteForever(st(), b.dataset.id));
      break;
    }
    case 'empty-trash': {
      const v = await ask('ゴミ箱を空にしますか?', 'ゴミ箱内のふせんはすべて完全に削除されます。', [
        { label: 'キャンセル', value: 'no' }, { label: '空にする', value: 'yes', primary: true }]);
      if (v === 'yes') setState(S.emptyTrash(st()));
      break;
    }
  }
});

/* ---------- キーボード ---------- */
document.addEventListener('keydown', (e) => {
  const typing = e.target.matches?.('textarea, input, [contenteditable="true"]');
  if (e.key === 'Escape') {
    if (!drawer.hidden) return closeTrash();
    if (!bmenu.hidden) return setBoardMenu(false);
    if (!menu.hidden) return setMenu(false);
    if (typing) return e.target.blur();
    return select(null);
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || $('#dlg').open) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); newNote(); }
  else if (e.key === 'Delete' && selectedId) { e.preventDefault(); trash(selectedId); }
});

/* ---------- 永続化まわり ---------- */
let warned = 0;
store.onError(() => {
  if (Date.now() - warned < 15000) return;
  warned = Date.now();
  toast('保存できませんでした。メニューの「書き出し」でバックアップしてください');
});
addEventListener('pagehide', () => store.flush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') store.flush(); });
addEventListener('storage', (e) => { if (e.key === S.KEY) { store.reload(); renderedBoard = null; render(st()); } });

/* ---------- 起動 ---------- */
store.subscribe(render);
applyView();
render(st());
window.addEventListener('resize', positionSelbar);

/* ---------- Service Worker(更新時はトーストで知らせる) ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const prompt = (w) => toast('新しいバージョンがあります', { label: '再読み込み', fn: () => w.postMessage('skip-waiting') });
    if (reg.waiting && navigator.serviceWorker.controller) prompt(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) prompt(w); });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }).catch(() => {});
}
