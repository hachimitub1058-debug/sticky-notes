import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, migrate, sanitizeState, purgeExpired, COLORS } from '../js/schema.js';
import * as S from '../js/store.js';
import { exportJSON, parseImport, applyImport } from '../js/io.js';

const memStorage = (init = {}) => {
  const m = { ...init };
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = v; }, _m: m };
};

test('addNote / move / color / front', () => {
  let s = defaultState();
  const a = S.addNote(s, { x: 1, y: 2 }); s = a.state;
  const b = S.addNote(s, { x: 3, y: 4 }); s = b.state;
  s = S.moveNote(s, a.note.id, 10, 20);
  assert.equal(s.notes[0].x, 10);
  s = S.setColor(s, a.note.id, 'mint');
  assert.equal(s.notes[0].color, 'mint');
  s = S.setColor(s, a.note.id, 'evil');
  assert.equal(s.notes[0].color, 'mint');
  s = S.bringToFront(s, a.note.id);
  assert.equal(s.notes[1].id, a.note.id);
});

test('trash / restore / purge / empty', () => {
  let s = defaultState();
  const a = S.addNote(s, { x: 0, y: 0 }); s = a.state;
  s = S.trashNote(s, a.note.id);
  assert.equal(S.liveNotes(s).length, 0);
  assert.equal(S.trashedNotes(s).length, 1);
  s = S.restoreNote(s, a.note.id);
  assert.equal(S.liveNotes(s).length, 1);
  s = S.trashNote(s, a.note.id);
  const old = { ...s, notes: s.notes.map((n) => ({ ...n, deletedAt: Date.now() - 31 * 86400000 })) };
  assert.equal(purgeExpired(old).notes.length, 0);
  assert.equal(purgeExpired(s).notes.length, 1);
  assert.equal(S.emptyTrash(s).notes.length, 0);
});

test('convertType round trip keeps text', () => {
  let s = defaultState();
  const a = S.addNote(s, { x: 0, y: 0, text: 'one\ntwo' }); s = a.state;
  s = S.convertType(s, a.note.id);
  assert.equal(s.notes[0].type, 'checklist');
  assert.deepEqual(s.notes[0].items.map((i) => i.t), ['one', 'two']);
  s = S.convertType(s, a.note.id);
  assert.equal(s.notes[0].text, 'one\ntwo');
});

test('migrate / sanitize handle garbage', () => {
  assert.equal(migrate(null).notes.length, 0);
  const s = sanitizeState({ notes: [{ x: 'a' }, { x: 1, y: 2, color: 'zzz', text: 5 }, null], view: { x: NaN, y: 1 } });
  assert.equal(s.notes.length, 1);
  assert.ok(COLORS.includes(s.notes[0].color));
  assert.equal(s.notes[0].text, '');
});

test('duplicate ids are re-assigned', () => {
  const s = sanitizeState({ notes: [{ id: 'a', x: 0, y: 0 }, { id: 'a', x: 1, y: 1 }] });
  assert.notEqual(s.notes[0].id, s.notes[1].id);
});

test('import validation and round trip', () => {
  let s = defaultState();
  s = S.addNote(s, { x: 5, y: 6, text: '<img src=x onerror=alert(1)>' }).state;
  const back = parseImport(exportJSON(s));
  assert.equal(back.notes[0].text, '<img src=x onerror=alert(1)>'); // 保持(描画側で textContent)
  assert.throws(() => parseImport('not json'));
  assert.throws(() => parseImport('{"foo":1}'));
  assert.throws(() => parseImport('{"notes":[{"x":"bad"}]}'));
});

test('applyImport merge re-ids, replace swaps', () => {
  let cur = S.addNote(defaultState(), { x: 0, y: 0 }).state;
  const imp = { ...cur };
  const merged = applyImport(cur, imp, 'merge');
  assert.equal(merged.notes.length, 2);
  assert.notEqual(merged.notes[0].id, merged.notes[1].id);
  assert.equal(applyImport(cur, defaultState(), 'replace').notes.length, 0);
});

test('store: corrupt data is backed up, persists on flush', () => {
  const st = memStorage({ [S.KEY]: '{broken' });
  const store = S.createStore(st);
  assert.equal(store.get().notes.length, 0);
  assert.equal(st._m[S.BACKUP_KEY], '{broken');
  store.set(S.addNote(store.get(), { x: 1, y: 1 }).state);
  store.flush();
  assert.equal(JSON.parse(st._m[S.KEY]).notes.length, 1);
  assert.equal(S.createStore(st).get().notes.length, 1);
});

test('store: quota error is reported', () => {
  const st = memStorage();
  st.setItem = () => { throw new Error('QuotaExceededError'); };
  const store = S.createStore(st);
  let err = null;
  store.onError((e) => { err = e; });
  store.set(S.addNote(store.get(), { x: 0, y: 0 }).state);
  store.flush();
  assert.ok(err);
});

// ---- v2: ボード・サイズ ----
test('resize is clamped to min/max', () => {
  let s = defaultState();
  const a = S.addNote(s, { x: 0, y: 0 }); s = a.state;
  assert.equal(a.note.w, 180); assert.equal(a.note.h, 160);
  s = S.resizeNote(s, a.note.id, 10, 10);
  assert.deepEqual([s.notes[0].w, s.notes[0].h], [120, 96]);
  s = S.resizeNote(s, a.note.id, 9999, 9999);
  assert.deepEqual([s.notes[0].w, s.notes[0].h], [640, 640]);
});

test('boards: add / switch / rename / notes are per board', () => {
  let s = defaultState();
  const first = s.activeBoard;
  s = S.addNote(s, { x: 0, y: 0 }).state;
  const r = S.addBoard(s, '仕事'); s = r.state;
  assert.equal(s.boards.length, 2);
  assert.equal(s.activeBoard, r.board.id);
  assert.equal(S.boardNotes(s).length, 0);
  s = S.addNote(s, { x: 1, y: 1 }).state;
  assert.equal(S.boardNotes(s).length, 1);
  assert.equal(S.boardNotes(s, first).length, 1);
  s = S.switchBoard(s, first);
  assert.equal(S.boardNotes(s).length, 1);
  s = S.switchBoard(s, 'nope');
  assert.equal(s.activeBoard, first);
  s = S.renameBoard(s, first, '  家  ');
  assert.equal(S.activeBoard(s).name, '家');
  s = S.renameBoard(s, first, '   ');
  assert.equal(S.activeBoard(s).name, '家');
});

test('boards: view is stored per board', () => {
  let s = defaultState();
  s = S.setBoardView(s, { x: 10, y: 20 });
  const b2 = S.addBoard(s, 'B'); s = b2.state;
  s = S.setBoardView(s, { x: -5, y: -6 });
  assert.deepEqual(s.boards[0].view, { x: 10, y: 20 });
  assert.deepEqual(s.boards[1].view, { x: -5, y: -6 });
});

test('deleteBoard trashes its notes, keeps last board, restore re-homes', () => {
  let s = defaultState();
  const first = s.activeBoard;
  assert.equal(S.deleteBoard(s, first), s); // 最後の1枚は消せない
  s = S.addBoard(s, 'B').state;
  const second = s.activeBoard;
  const n = S.addNote(s, { x: 0, y: 0, text: 'keep' }); s = n.state;
  s = S.deleteBoard(s, second);
  assert.equal(s.boards.length, 1);
  assert.equal(s.activeBoard, first);
  assert.equal(S.trashedNotes(s).length, 1); // 完全削除ではなくゴミ箱へ
  s = S.restoreNote(s, n.note.id);
  assert.equal(S.boardNotes(s).length, 1);
  assert.equal(s.notes[0].boardId, first);
});

test('restore switches to the original board', () => {
  let s = defaultState();
  const first = s.activeBoard;
  const n = S.addNote(s, { x: 0, y: 0 }); s = n.state;
  s = S.trashNote(s, n.note.id);
  s = S.addBoard(s, 'B').state;
  s = S.restoreNote(s, n.note.id);
  assert.equal(s.activeBoard, first);
});

test('migrate v1 -> v2 keeps notes, view and adds boards/size', () => {
  const v1 = { version: 1, view: { x: 7, y: 8, scale: 1 }, settings: { theme: 'dark', defaultColor: 'sky' },
    notes: [{ id: 'a', type: 'text', text: 'hi', color: 'mint', x: 1, y: 2, createdAt: 1, updatedAt: 1, deletedAt: null }] };
  const s = migrate(v1);
  assert.equal(s.version, 2);
  assert.equal(s.boards.length, 1);
  assert.deepEqual(s.boards[0].view, { x: 7, y: 8 });
  assert.equal(s.notes[0].boardId, s.boards[0].id);
  assert.equal(s.notes[0].w, 180);
  assert.equal(s.notes[0].text, 'hi');
  assert.equal(s.settings.theme, 'dark');
  assert.equal(s.activeBoard, s.boards[0].id);
});

test('import: old v1 export is accepted; merge remaps boards', () => {
  const v1 = JSON.stringify({ version: 1, notes: [{ x: 1, y: 2, text: 'old' }] });
  const imp = parseImport(v1);
  assert.equal(imp.notes[0].text, 'old');
  let cur = S.addNote(defaultState(), { x: 0, y: 0 }).state;
  const other = S.addBoard(S.addNote(defaultState(), { x: 3, y: 3, text: 'x' }).state, '別').state;
  const merged = applyImport(cur, other, 'merge');
  assert.equal(merged.boards.length, cur.boards.length + other.boards.length);
  const ids = new Set(merged.boards.map((b) => b.id));
  assert.ok(merged.notes.every((n) => ids.has(n.boardId)));
  assert.equal(new Set(merged.notes.map((n) => n.id)).size, merged.notes.length);
});

// ---- v3: 確認済みチェック ----
test('checked defaults to false, toggles, survives import/export; old data is compatible', () => {
  let s = defaultState();
  const a = S.addNote(s, { x: 0, y: 0 }); s = a.state;
  assert.equal(a.note.checked, false);
  s = S.setChecked(s, a.note.id, true);
  assert.equal(s.notes[0].checked, true);
  const back = parseImport(exportJSON(s));
  assert.equal(back.notes[0].checked, true);
  s = S.setChecked(s, a.note.id, false);
  assert.equal(s.notes[0].checked, false);
  const old = sanitizeState({ notes: [{ x: 1, y: 2 }, { x: 1, y: 2, checked: 'yes' }] });
  assert.deepEqual(old.notes.map((n) => n.checked), [false, false]);
});
