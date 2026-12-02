// JSON エクスポート/インポート(検証・置換/マージ)。純関数部分はテスト対象
import { migrate, sanitizeNote, VERSION, LIMITS, uid } from './schema.js';

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export function exportJSON(state) {
  return JSON.stringify({ app: 'sticky-notes', ...state, version: VERSION, exportedAt: Date.now() }, null, 2);
}

// 文字列 -> 検証済み state(古い版は migrate で引き上げ)。失敗時は Error を投げる
export function parseImport(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES) throw new Error('ファイルが大きすぎます');
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('JSONとして読み込めません'); }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.notes)) throw new Error('付箋データの形式ではありません');
  if (raw.notes.length > LIMITS.notes) throw new Error(`付箋が多すぎます(最大${LIMITS.notes}件)`);
  const s = migrate(raw);
  if (raw.notes.length > 0 && s.notes.length === 0) throw new Error('有効な付箋が見つかりません');
  return s;
}

// mode: 'replace' | 'merge'
export function applyImport(current, imported, mode) {
  if (mode === 'replace') {
    return { ...current, boards: imported.boards, activeBoard: imported.activeBoard, notes: imported.notes };
  }
  // マージ: 取り込むボードは新しいIDで追加し、付箋のboardIdを付け替える
  const room = LIMITS.boards - current.boards.length;
  const map = new Map();
  const addedBoards = imported.boards.slice(0, Math.max(0, room)).map((b) => {
    const nb = { ...b, id: uid() };
    map.set(b.id, nb.id);
    return nb;
  });
  const fallback = current.activeBoard;
  const used = new Set(current.notes.map((n) => n.id));
  const added = imported.notes
    .map((n) => sanitizeNote({ ...n, boardId: map.get(n.boardId) ?? fallback }, used, fallback))
    .filter(Boolean);
  return {
    ...current,
    boards: [...current.boards, ...addedBoards],
    notes: [...current.notes, ...added].slice(0, LIMITS.notes),
  };
}
