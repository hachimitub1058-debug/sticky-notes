// 状態スキーマ・検証・マイグレーション(純関数。DOM非依存)
export const VERSION = 2;
export const COLORS = ['butter', 'peach', 'mint', 'sky', 'lilac'];
export const LIMITS = { notes: 1000, text: 20000, items: 200, item: 1000, boards: 30, boardName: 30 };
export const SIZE = { defW: 180, defH: 160, minW: 120, minH: 96, maxW: 640, maxH: 640 };
export const TRASH_DAYS = 30;

export const uid = () =>
  (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export const clampSize = (w, h) => ({
  w: Math.round(Math.min(SIZE.maxW, Math.max(SIZE.minW, w))),
  h: Math.round(Math.min(SIZE.maxH, Math.max(SIZE.minH, h))),
});

export const newBoard = (name = 'ボード1') => ({ id: uid(), name, view: { x: 0, y: 0 } });

export const defaultState = () => {
  const b = newBoard();
  return {
    version: VERSION,
    boards: [b],
    activeBoard: b.id,
    notes: [],
    settings: { theme: 'auto', defaultColor: 'butter' },
  };
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// 1件の付箋を検証・正規化。不正なら null
export function sanitizeNote(raw, usedIds = new Set(), fallbackBoard = '') {
  if (!raw || typeof raw !== 'object') return null;
  if (!isNum(raw.x) || !isNum(raw.y)) return null;
  const type = raw.type === 'checklist' ? 'checklist' : 'text';
  let id = typeof raw.id === 'string' && raw.id && raw.id.length <= 100 ? raw.id : uid();
  if (usedIds.has(id)) id = uid();
  usedIds.add(id);
  const now = Date.now();
  const { w, h } = clampSize(isNum(raw.w) ? raw.w : SIZE.defW, isNum(raw.h) ? raw.h : SIZE.defH);
  const note = {
    id,
    boardId: typeof raw.boardId === 'string' && raw.boardId ? raw.boardId : fallbackBoard,
    type,
    text: type === 'text' ? str(raw.text, LIMITS.text) : '',
    items: [],
    color: COLORS.includes(raw.color) ? raw.color : 'butter',
    checked: raw.checked === true, // 先端の「確認済み」チェック
    x: raw.x,
    y: raw.y,
    w,
    h,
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

export function sanitizeBoards(raw) {
  const out = [];
  const used = new Set();
  if (Array.isArray(raw)) {
    for (const b of raw.slice(0, LIMITS.boards)) {
      if (!b || typeof b !== 'object') continue;
      let id = typeof b.id === 'string' && b.id && b.id.length <= 100 ? b.id : uid();
      if (used.has(id)) id = uid();
      used.add(id);
      const v = b.view;
      out.push({
        id,
        name: str(b.name, LIMITS.boardName).trim() || `ボード${out.length + 1}`,
        view: v && isNum(v.x) && isNum(v.y) ? { x: v.x, y: v.y } : { x: 0, y: 0 },
      });
    }
  }
  if (!out.length) out.push(newBoard());
  return out;
}

export function sanitizeState(raw) {
  const s = defaultState();
  if (!raw || typeof raw !== 'object') return s;
  s.boards = sanitizeBoards(raw.boards);
  s.activeBoard = s.boards.some((b) => b.id === raw.activeBoard) ? raw.activeBoard : s.boards[0].id;
  const st = raw.settings;
  if (st && typeof st === 'object') {
    if (['auto', 'light', 'dark'].includes(st.theme)) s.settings.theme = st.theme;
    if (COLORS.includes(st.defaultColor)) s.settings.defaultColor = st.defaultColor;
  }
  const used = new Set();
  const ids = new Set(s.boards.map((b) => b.id));
  if (Array.isArray(raw.notes)) {
    for (const n of raw.notes.slice(0, LIMITS.notes)) {
      const c = sanitizeNote(n, used, s.boards[0].id);
      if (!c) continue;
      if (!ids.has(c.boardId)) c.boardId = s.boards[0].id;
      s.notes.push(c);
    }
  }
  return s;
}

// migrations[v] は version v のデータを v+1 に引き上げる
export const migrations = {
  // v1 -> v2: 単一ボードから複数ボードへ。view はボードに移し、付箋にサイズを付与
  1: (s) => {
    const b = { id: 'board-1', name: 'ボード1', view: s.view && isNum(s.view.x) && isNum(s.view.y) ? { x: s.view.x, y: s.view.y } : { x: 0, y: 0 } };
    const { view, ...rest } = s;
    return { ...rest, boards: [b], activeBoard: b.id, notes: (Array.isArray(s.notes) ? s.notes : []).map((n) => ({ ...n, boardId: b.id })) };
  },
};
export function migrate(raw) {
  if (!raw || typeof raw !== 'object') return defaultState();
  let s = raw;
  let v = isNum(s.version) ? s.version : 1; // version なしは v1 とみなす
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
