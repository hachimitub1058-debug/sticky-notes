// 状態管理(pub/sub)+ 永続化。reducer系は純関数としてexport
import { defaultState, migrate, sanitizeNote, purgeExpired, uid, COLORS } from './schema.js';

export const KEY = 'sticky-notes:v1';
export const BACKUP_KEY = 'sticky-notes:backup';

// ---- 純関数(テスト対象)----
export function addNote(state, partial = {}) {
  const now = Date.now();
  const note = sanitizeNote({
    id: uid(), type: 'text', color: state.settings.defaultColor, x: 0, y: 0,
    createdAt: now, updatedAt: now, deletedAt: null, ...partial,
  });
  return { state: { ...state, notes: [...state.notes, note] }, note };
}
const mapNote = (state, id, fn) => ({
  ...state,
  notes: state.notes.map((n) => (n.id === id ? { ...fn(n), updatedAt: Date.now() } : n)),
});
export const updateNote = (state, id, patch) => mapNote(state, id, (n) => ({ ...n, ...patch }));
export const moveNote = (state, id, x, y) => updateNote(state, id, { x, y });
export const setColor = (state, id, color) => (COLORS.includes(color) ? updateNote(state, id, { color }) : state);
export const trashNote = (state, id) => updateNote(state, id, { deletedAt: Date.now() });
export const restoreNote = (state, id) => updateNote(state, id, { deletedAt: null });
export const deleteForever = (state, id) => ({ ...state, notes: state.notes.filter((n) => n.id !== id) });
export const emptyTrash = (state) => ({ ...state, notes: state.notes.filter((n) => n.deletedAt == null) });
export function bringToFront(state, id) {
  const n = state.notes.find((x) => x.id === id);
  if (!n || state.notes[state.notes.length - 1] === n) return state;
  return { ...state, notes: [...state.notes.filter((x) => x.id !== id), n] };
}
export const liveNotes = (state) => state.notes.filter((n) => n.deletedAt == null);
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
