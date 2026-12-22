// 刪除報表：這段期間刪掉了什麼（給人看一眼）。碰到保護記號、登記的測試的，排最前面並標出來
// 用法：node tools/protect/deletions.js [天數，預設 7]　→ 印出報表，也存到設定檔的 deletionReportDir
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { ROOT, config: C, esc, testNames } = require('./lib');
const days = Number(process.argv[2]) || 7;
const skip = C.ignoreDirs.map(d => ':!' + d.replace(/\/$/, ''));
const log = execFileSync('git', ['-c', 'core.quotePath=false', 'log', '--since=' + days + ' days ago', '-p', '-U0', '--no-color', '--format=@@C %h %ad %s', '--date=format:%m/%d %H:%M', '--', '.'].concat(skip), { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20 });
const names = testNames();
const markRe = new RegExp(esc(C.markPrefix) + '(P-\\d{3})');
const commits = [];
let c = null, file = '', minus = '';
const pad = n => String(n).padStart(2, '0'), d = new Date();
const today = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
log.split('\n').forEach(l => {
  if (l.startsWith('@@C ')) { c = { head: l.slice(4), files: {}, n: 0, hot: [] }; commits.push(c); return; }
  if (!c) return;
  if (l.startsWith('--- ')) { minus = l.slice(6); return; }
  if (l.startsWith('+++ ')) { file = l.startsWith('+++ /dev/null') ? minus + '（整個檔刪掉）' : l.slice(6); return; }
  if (l.startsWith('-') && !l.startsWith('---')) {
    const t = l.slice(1).trim();
    if (!t) return;
    c.n++; c.files[file] = (c.files[file] || 0) + 1;
    const m = markRe.exec(t);
    if (m) c.hot.push(file + '：拿掉記號 ' + m[1]);
    names.forEach(x => { if (file.startsWith(x.file) && t.includes(x.name)) c.hot.push(file + '：刪掉 ' + x.id + ' 的測試「' + x.name + '」'); });
  }
});
const list = commits.filter(x => x.n).sort((a, b) => (b.hot.length - a.hot.length) || (b.n - a.n));
const out = ['# 刪除報表：最近 ' + days + ' 天（' + today + ' 產生）', '',
  '碰到受保護的東西的排最前面；每一筆都應該在提交說明裡交代刪了什麼、為什麼可以刪。', '',
  '| 提交 | 刪掉幾行 | 刪最多的檔案 | 碰到保護 |', '|---|---|---|---|'];
list.forEach(x => {
  const top = Object.entries(x.files).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, n]) => f + '（' + n + '）').join('、');
  out.push('| ' + x.head.replace(/\|/g, '／').slice(0, 90) + ' | ' + x.n + ' | ' + top + ' | ' + (x.hot.length ? '⚠ ' + [...new Set(x.hot)].join('；') : '—') + ' |');
});
out.push('', '合計 ' + list.length + ' 次提交有刪東西、' + list.reduce((s, x) => s + x.n, 0) + ' 行；碰到保護 ' + list.filter(x => x.hot.length).length + ' 次。');
const txt = out.join('\n');
fs.mkdirSync(path.join(ROOT, C.deletionReportDir), { recursive: true });
fs.writeFileSync(path.join(ROOT, C.deletionReportDir, today + '.md'), txt + '\n');
console.log(txt);
