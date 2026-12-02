// tokens.css から付箋の背景/文字ペアを読み、WCAG コントラスト比を計算する
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../css/tokens.css', import.meta.url), 'utf8');
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const blocks = { light: css.split(':root[data-theme="dark"]')[0], dark: css.split(':root[data-theme="dark"]')[1] };
let fail = 0;
for (const [theme, text] of Object.entries(blocks)) {
  for (const name of ['butter', 'peach', 'mint', 'sky', 'lilac']) {
    const bg = text.match(new RegExp(`--n-${name}-bg:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
    const fg = text.match(new RegExp(`--n-${name}-fg:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
    const r = ratio(bg, fg);
    // 完了項目は不透明度0.6で薄くするので、背景と混ぜた色でも3:1以上を確認
    const mix = (c1, c2, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(c1.slice(i, i + 2), 16) * t + parseInt(c2.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('');
    const rd = ratio(bg, mix(fg, bg, 0.6));
    const ok = r >= 4.5 && rd >= 3;
    if (!ok) fail++;
    console.log(`${ok ? 'OK ' : 'NG '} ${theme.padEnd(5)} ${name.padEnd(7)} 通常 ${r.toFixed(2)}  完了 ${rd.toFixed(2)}`);
  }
}
process.exit(fail ? 1 : 0);
