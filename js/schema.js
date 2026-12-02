// 状態スキーマ・検証・マイグレーション(純関数。DOM非依存)
export const VERSION = 1;
export const COLORS = ['butter', 'peach', 'mint', 'sky', 'lilac'];
export const LIMITS = { notes: 1000, text: 20000, items: 200, item: 1000 };
export const TRASH_DAYS = 30;

export const uid = () =>
  (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export const defaultState = () => ({
  version: VERSION,
  view: { x: 0, y: 0, scale: 1 },
  notes: [],
  settings: { theme: 'auto', defaultColor: 'butter' },
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// 1件の付箋を検証・正規化。不正なら null
export function sanitizeNote(raw, usedIds = new Set()) {
  if (!raw || typeof raw !== 'object') return null;
  if (!isNum(raw.x) || !isNum(raw.y)) return null;
  const type = raw.type === 'checklist' ? 'checklist' : 'text';
  let id = typeof raw.id === 'string' && raw.id && raw.id.length <= 100 ? raw.id : uid();
  if (usedIds.has(id)) id = uid();
  usedIds.add(id);
  const now = Date.now();
  const note = {
    id,
    type,
    text: type === 'text' ? str(raw.text, LIMITS.text) : '',
    items: [],
    color: COLORS.includes(raw.color) ? raw.color : 'butter',
    x: raw.x,
    y: raw.y,
    createdAt: isNum(raw.createdAt) ? raw.createdAt : now,
    updatedAt: isNum(raw.updatedAt) ? raw.updatedAt : now,
    deletedAt: isNum(raw.deletedAt) ? raw.deletedAt : null,
  };
  if (type === 'checklist' && Array.isArray(raw.items)) {
    note.items = raw.items.slice(0, LIMITS.items).map((it) => ({
      id: typeof it?.id === 'string' && it.id ? it.id.slice(0, 100) : uid(),
      t: str(it?.t, LIMITS.item),
      done: !!it?.done,
    }));
  }
  return note;
}

export function sanitizeState(raw) {
  const s = defaultState();
  if (!raw || typeof raw !== 'object') return s;
  const v = raw.view;
  if (v && isNum(v.x) && isNum(v.y)) s.view = { x: v.x, y: v.y, scale: 1 };
  const st = raw.settings;
  if (st && typeof st === 'object') {
    if (['auto', 'light', 'dark'].includes(st.theme)) s.settings.theme = st.theme;
    if (COLORS.includes(st.defaultColor)) s.settings.defaultColor = st.defaultColor;
  }
  const used = new Set();
  if (Array.isArray(raw.notes)) {
    for (const n of raw.notes.slice(0, LIMITS.notes)) {
      const c = sanitizeNote(n, used);
      if (c) s.notes.push(c);
    }
  }
  return s;
}

// version を VERSION まで連鎖的に引き上げる
export const migrations = {
  // 0: (state) => ({ ...state, version: 1 }) のように追加していく
};
export function migrate(raw) {
  if (!raw || typeof raw !== 'object') return defaultState();
  let s = raw;
  let v = isNum(s.version) ? s.version : 0;
  while (v < VERSION) {
    const fn = migrations[v];
    if (fn) s = fn(s);
    v += 1;
    s = { ...s, version: v };
  }
  return sanitizeState(s);
}

// 30日を超えたゴミ箱の付箋を除去
export function purgeExpired(state, now = Date.now()) {
  const limit = TRASH_DAYS * 86400000;
  const notes = state.notes.filter((n) => n.deletedAt == null || now - n.deletedAt < limit);
  return notes.length === state.notes.length ? state : { ...state, notes };
}
