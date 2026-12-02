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
