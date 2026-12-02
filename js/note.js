// 付箋1枚のDOM生成と同期。付箋本体はプレビュー専用(編集は詳細シート)。
// 本文は常に textContent / value で扱い、innerHTML は使わない。
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
export const rotationOf = (id) => ((hash(id) % 241) / 100 - 1.2).toFixed(2) + 'deg'; // ±1.2°

export function createNoteEl(note) {
  const el = document.createElement('div');
  el.className = 'note';
  el.dataset.id = note.id;
  el.tabIndex = 0;
  el.setAttribute('role', 'group');
  el.setAttribute('aria-roledescription', '付箋');
  el.style.setProperty('--rot', rotationOf(note.id));

  const paper = document.createElement('div');
  paper.className = 'paper';
  const pv = document.createElement('div');
  pv.className = 'pv';
  const more = document.createElement('span');
  more.className = 'more';
  more.textContent = '続きを見る';
  more.setAttribute('aria-hidden', 'true');
  const tip = document.createElement('button');
  tip.type = 'button';
  tip.className = 'tip';
  tip.setAttribute('role', 'checkbox');
  tip.setAttribute('aria-label', '確認済み');
  tip.title = '確認済みにする';
  const rz = document.createElement('div');
  rz.className = 'resize';
  rz.title = 'ドラッグで大きさを変更';
  paper.append(pv, more, tip, rz);
  el.append(paper);
  return el;
}

const noteText = (note) =>
  note.type === 'checklist' ? note.items.map((i) => i.t).join(' ') : note.text;
const firstLine = (note) => noteText(note).trim().split('\n')[0].slice(0, 40);

// あふれ判定(省略表示の「続きを見る」の出し分け)
export function measureClipped(el) {
  const pv = el.querySelector('.pv');
  el.classList.toggle('clipped', pv.scrollHeight > pv.clientHeight + 1);
}

export function syncNoteEl(el, note, z) {
  el.style.setProperty('--x', note.x + 'px');
  el.style.setProperty('--y', note.y + 'px');
  el.style.setProperty('--w', note.w + 'px');
  el.style.setProperty('--h', note.h + 'px');
  el.style.zIndex = String(z + 1);
  el.dataset.color = note.color;
  el.classList.toggle('checked', note.checked);
  const tip = el.querySelector('.tip');
  tip.setAttribute('aria-checked', String(note.checked));
  el.setAttribute('aria-label', (firstLine(note) || '空のふせん') + (note.checked ? '(確認済み)' : ''));

  // 内容・サイズが変わった時だけプレビューを作り直して再計測
  const sig = [note.type, note.type === 'text' ? note.text : JSON.stringify(note.items), note.w, note.h].join('\u0001');
  if (el._sig === sig) return;
  el._sig = sig;
  const pv = el.querySelector('.pv');
  pv.replaceChildren();
  if (note.type === 'text') {
    pv.className = 'pv' + (note.text.trim() ? '' : ' blank');
    pv.textContent = note.text.trim() ? note.text : 'タップして入力';
  } else {
    pv.className = 'pv pv-list' + (note.items.some((i) => i.t.trim()) ? '' : ' blank');
    if (!note.items.some((i) => i.t.trim())) pv.textContent = 'タップして入力';
    else {
      for (const it of note.items) {
        if (!it.t.trim()) continue;
        const row = document.createElement('div');
        row.className = 'row' + (it.done ? ' done' : '');
        const box = document.createElement('i');
        const t = document.createElement('span');
        t.textContent = it.t;
        row.append(box, t);
        pv.append(row);
      }
    }
  }
  measureClipped(el);
}

/* ---------- 詳細シート用エディタ(本文は value で扱う)---------- */
export function renderEditor(body, note) {
  if (body.dataset.type !== note.type) {
    body.dataset.type = note.type;
    body.replaceChildren();
  }
  if (note.type === 'text') syncText(body, note);
  else syncChecklist(body, note);
}

function syncText(body, note) {
  let ta = body.querySelector('textarea');
  if (!ta) {
    ta = document.createElement('textarea');
    ta.placeholder = 'ここにメモ… (「- 」で始めるとチェックリスト)';
    ta.setAttribute('aria-label', '本文');
    ta.spellcheck = false;
    body.append(ta);
  }
  if (ta.value !== note.text) ta.value = note.text;
}

function syncChecklist(body, note) {
  let ul = body.querySelector('ul.items');
  if (!ul) {
    ul = document.createElement('ul');
    ul.className = 'items';
    body.append(ul);
  }
  const ids = note.items.map((i) => i.id).join('|');
  if (ul.dataset.ids !== ids) {
    ul.dataset.ids = ids;
    ul.replaceChildren(...note.items.map(buildItem));
  }
  note.items.forEach((it, idx) => {
    const li = ul.children[idx];
    li.classList.toggle('done', it.done);
    li.querySelector('.chk').setAttribute('aria-checked', String(it.done));
    const inp = li.querySelector('input');
    if (inp.value !== it.t) inp.value = it.t;
  });
}

function buildItem(it) {
  const li = document.createElement('li');
  li.className = 'item';
  li.dataset.item = it.id;
  const chk = document.createElement('button');
  chk.type = 'button';
  chk.className = 'chk';
  chk.setAttribute('role', 'checkbox');
  chk.setAttribute('aria-label', '完了');
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.placeholder = '項目';
  inp.setAttribute('aria-label', '項目');
  li.append(chk, inp);
  return li;
}
