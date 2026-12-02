// JSON エクスポート/インポート(検証・置換/マージ)。純関数部分はテスト対象
import { sanitizeState, sanitizeNote, VERSION, LIMITS } from './schema.js';

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export function exportJSON(state) {
  return JSON.stringify({ app: 'sticky-notes', ...state, version: VERSION, exportedAt: Date.now() }, null, 2);
}

// 文字列 -> 検証済み state。失敗時は Error を投げる
export function parseImport(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES) throw new Error('ファイルが大きすぎます');
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('JSONとして読み込めません'); }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.notes)) throw new Error('付箋データの形式ではありません');
  if (raw.notes.length > LIMITS.notes) throw new Error(`付箋が多すぎます(最大${LIMITS.notes}件)`);
  const s = sanitizeState(raw);
  if (raw.notes.length > 0 && s.notes.length === 0) throw new Error('有効な付箋が見つかりません');
  return s;
}

// mode: 'replace' | 'merge'
export function applyImport(current, imported, mode) {
  if (mode === 'replace') return { ...current, notes: imported.notes };
  const used = new Set(current.notes.map((n) => n.id));
  const added = imported.notes.map((n) => sanitizeNote(n, used)).filter(Boolean);
  return { ...current, notes: [...current.notes, ...added].slice(0, LIMITS.notes) };
}
