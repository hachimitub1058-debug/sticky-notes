// 状態管理(pub/sub)+ 永続化。reducer系は純関数としてexport
import { defaultState, migrate, sanitizeNote, purgeExpired, uid, COLORS, clampSize, newBoard, LIMITS } from './schema.js';

export const KEY = 'sticky-notes:v1';
export const BACKUP_KEY = 'sticky-notes:backup';

// ---- 付箋(純関数・テスト対象)----
export function addNote(state, partial = {}) {
  const now = Date.now();
  const note = sanitizeNote({
    id: uid(), boardId: state.activeBoard, type: 'text', color: state.settings.defaultColor, x: 0, y: 0,
    createdAt: now, updatedAt: now, deletedAt: null, ...partial,
  }, new Set(), state.activeBoard);
  return { state: { ...state, notes: [...state.notes, note] }, note };
}
const mapNote = (state, id, fn) => ({
  ...state,
  notes: state.notes.map((n) => (n.id === id ? { ...fn(n), updatedAt: Date.now() } : n)),
});
export const updateNote = (state, id, patch) => mapNote(state, id, (n) => ({ ...n, ...patch }));
export const moveNote = (state, id, x, y) => updateNote(state, id, { x, y });
export const resizeNote = (state, id, w, h) => updateNote(state, id, clampSize(w, h));
export const setColor = (state, id, color) => (COLORS.includes(color) ? updateNote(state, id, { color }) : state);
export const setChecked = (state, id, checked) => updateNote(state, id, { checked: !!checked });
export const trashNote = (state, id) => updateNote(state, id, { deletedAt: Date.now() });
// 復元: 元のボードがあればそのボードへ(表示も切替)、無ければ今のボードへ
export function restoreNote(state, id) {
  const n = state.notes.find((x) => x.id === id);
  if (!n) return state;
  const boardId = state.boards.some((b) => b.id === n.boardId) ? n.boardId : state.activeBoard;
  return { ...updateNote(state, id, { deletedAt: null, boardId }), activeBoard: boardId };
}
export const deleteForever = (state, id) => ({ ...state, notes: state.notes.filter((n) => n.id !== id) });
export const emptyTrash = (state) => ({ ...state, notes: state.notes.filter((n) => n.deletedAt == null) });
export function bringToFront(state, id) {
  const n = state.notes.find((x) => x.id === id);
  if (!n || state.notes[state.notes.length - 1] === n) return state;
  return { ...state, notes: [...state.notes.filter((x) => x.id !== id), n] };
}
export const liveNotes = (state) => state.notes.filter((n) => n.deletedAt == null);
export const boardNotes = (state, boardId = state.activeBoard) =>
  state.notes.filter((n) => n.deletedAt == null && n.boardId === boardId);
export const trashedNotes = (state) => state.notes.filter((n) => n.deletedAt != null);

// ノート種別変換(text <-> checklist)。データ損失を避けて相互変換
export function convertType(state, id) {
  return mapNote(state, id, (n) => {
    if (n.type === 'text') {
      const lines = n.text.split('\n').filter((l) => l.trim() !== '');
      return { ...n, type: 'checklist', text: '', items: (lines.length ? lines : ['']).map((t) => ({ id: uid(), t, done: false })) };
    }
    return { ...n, type: 'text', items: [], text: n.items.map((i) => i.t).join('\n') };
  });
}

// ---- ボード(純関数・テスト対象)----
export const activeBoard = (state) => state.boards.find((b) => b.id === state.activeBoard) ?? state.boards[0];
export function addBoard(state, name) {
  if (state.boards.length >= LIMITS.boards) return { state, board: null };
  const board = newBoard((name || '').trim().slice(0, LIMITS.boardName) || `ボード${state.boards.length + 1}`);
  return { state: { ...state, boards: [...state.boards, board], activeBoard: board.id }, board };
}
export const switchBoard = (state, id) => (state.boards.some((b) => b.id === id) ? { ...state, activeBoard: id } : state);
export function renameBoard(state, id, name) {
  const nm = (name || '').trim().slice(0, LIMITS.boardName);
  return nm ? { ...state, boards: state.boards.map((b) => (b.id === id ? { ...b, name: nm } : b)) } : state;
}
export function setBoardView(state, view) {
  return { ...state, boards: state.boards.map((b) => (b.id === state.activeBoard ? { ...b, view: { x: view.x, y: view.y } } : b)) };
}
// 最後の1枚は消せない。中の付箋はゴミ箱へ(完全削除はしない)
export function deleteBoard(state, id) {
  if (state.boards.length <= 1 || !state.boards.some((b) => b.id === id)) return state;
  const now = Date.now();
  const boards = state.boards.filter((b) => b.id !== id);
  const notes = state.notes.map((n) => (n.boardId === id && n.deletedAt == null ? { ...n, deletedAt: now, updatedAt: now } : n));
  return { ...state, boards, notes, activeBoard: state.activeBoard === id ? boards[0].id : state.activeBoard };
}

// ---- ストア本体 ----
export function createStore(storage = globalThis.localStorage) {
  let state = load();
  const subs = new Set();
  let timer = null;
  let dirty = false;
  let onError = () => {};

  function load() {
    try {
      const raw = storage?.getItem(KEY);
      if (!raw) return defaultState();
      try {
        return purgeExpired(migrate(JSON.parse(raw)));
      } catch {
        storage.setItem(BACKUP_KEY, raw); // 破損データは退避して空起動
        return defaultState();
      }
    } catch {
      return defaultState();
    }
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    try {
      storage?.setItem(KEY, JSON.stringify(state));
      dirty = false;
    } catch (e) {
      onError(e);
    }
  }
  return {
    get: () => state,
    set(next, { persist = true } = {}) {
      state = next;
      subs.forEach((f) => f(state));
      if (persist) {
        dirty = true;
        clearTimeout(timer);
        timer = setTimeout(flush, 300);
      }
    },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    flush,
    reload() { state = load(); subs.forEach((f) => f(state)); },
    onError(f) { onError = f; },
  };
}
