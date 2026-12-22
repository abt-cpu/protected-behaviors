// 保護實測：故意把受保護的程式改壞，看登記的測試會不會失敗。失敗才算「守得住」；改完一定改回原樣。
// 為什麼要做：測試的名字還在，不代表它真的守得住那個行為。
// 用法（專案資料夾）：node tools/protect/mutate.js [--only P-001,P-002]
//   上次跑到一半被強制中斷：node tools/protect/mutate.js --restore 改回來
// 改壞清單在 tools/protect/mutations.json，每一條：
//   { "id": "P-001", "file": "src/x.js", "find": "原本那一段", "replace": "改壞成這樣", "test": "node test/run.js" }
//   find／replace 可以給陣列：有兩層保護的要一次拆兩層（只拆一層會被另一層擋住，測不出測試）
// 結果寫到設定檔的 mutationReport（預設 docs/保護實測.md）
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
// 注意：判斷方式是「測試輸出裡有沒有任何一行失敗」，不會確認失敗的就是那一項登記的測試。
const { ROOT, config: C, registry } = require('./lib');
// 改壞之前先把原樣記在 .mutate-running；正常跑完會刪掉。被強制中斷時它會留著，下次就知道要先 --restore。
const LOCK = path.join(ROOT, '.mutate-running');
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const restoring = process.argv.includes('--restore');
if (fs.existsSync(LOCK)) {
  let o = null;
  try { o = JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch (e) {}
  if (!o || !o.file) { console.error('✗ .mutate-running 讀不懂。請用 git diff 確認程式沒有停在改壞的樣子，再自己刪掉它。'); process.exit(1); }
  if (alive(o.pid)) { console.error('✗ 故意改壞實測正在跑（或程序編號 ' + o.pid + ' 被別的程式用了）。等它跑完；確定沒有在跑，就用 git diff 看 ' + o.file + '，再刪掉 .mutate-running。'); process.exit(1); }
  if (!restoring) { console.error('✗ 上次跑到一半被中斷，' + o.file + ' 可能還是壞的。先跑 node tools/protect/mutate.js --restore'); process.exit(1); }
  const f = path.join(ROOT, o.file), now = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  if (now !== o.orig && now !== o.broken) { console.error('✗ ' + o.file + ' 中斷之後又被改過，不自動蓋掉。原樣存在 .mutate-running 的 orig 欄，請自己比對，處理完刪掉 .mutate-running。'); process.exit(1); }
  if (now === o.broken) fs.writeFileSync(f, o.orig);
  fs.unlinkSync(LOCK);
  console.log('✓ ' + o.file + ' 已經是改壞之前的樣子');
  process.exit(0);
}
if (restoring) { console.log('沒有中斷的紀錄，不用改回'); process.exit(0); }
const listFile = path.join(ROOT, C.mutations);
if (!fs.existsSync(listFile)) { console.error('找不到改壞清單 ' + C.mutations); process.exit(1); }
const M = JSON.parse(fs.readFileSync(listFile, 'utf8'));
const oi = process.argv.indexOf('--only'), only = oi > 0 ? String(process.argv[oi + 1] || '').split(',') : null;
const failLine = new RegExp(C.testFailLine);
const rows = [];
// 跑之前每個檔的樣子（最後比對：一定要和跑之前一模一樣；不拿 git 比，因為可能本來就有沒提交的修改）
const snap = new Map([...new Set(M.map(m => m.file))].map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
for (const m of M) {
  if (only && !only.includes(m.id)) continue;
  const full = path.join(ROOT, m.file), orig = fs.readFileSync(full, 'utf8');
  const finds = [].concat(m.find), repls = [].concat(m.replace);
  const bad = finds.find(f => orig.split(f).length !== 2);
  if (bad != null) { rows.push([m.id, m.file, m.test, '✗ 要改的那段找不到或出現不只一次，改壞清單要更新']); console.log(m.id, rows[rows.length - 1][3]); continue; }
  let res;
  try {
    const broken = finds.reduce((s, f, i) => s.replace(f, () => repls[i]), orig);
    fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, file: m.file, orig, broken }));
    fs.writeFileSync(full, broken);
    res = spawnSync(m.test, { cwd: ROOT, encoding: 'utf8', shell: true, timeout: (m.timeoutSec || 600) * 1000 });
  } finally {
    fs.writeFileSync(full, orig);   // 一定改回來
    fs.rmSync(LOCK, { force: true });
  }
  const out = (res.stdout || '') + (res.stderr || '');
  const red = out.split('\n').filter(l => failLine.test(l)).map(l => l.trim().slice(0, 40));
  rows.push([m.id, m.file, m.test,
    red.length ? '✓ 守得住（' + red.length + ' 個測試失敗：' + red[0] + '…）'
      : res.status ? '△ 指令失敗了，但輸出裡看不出是哪個測試抓到的（結束代碼 ' + res.status + '）'
        : '✗ 守不住：改壞了測試還是全過']);
  console.log(m.id, rows[rows.length - 1][3]);
}
// 確認全部改回來了
const dirty = [...snap].filter(([f, t]) => fs.readFileSync(path.join(ROOT, f), 'utf8') !== t).map(([f]) => f).join('、');
const caught = rows.filter(r => r[3].startsWith('✓')).length;
// 登記表有、改壞清單沒有的項目：沒辦法證明它守得住
const have = new Set(M.map(m => m.id));
const missing = only ? [] : registry().map(r => r.id).filter(id => !have.has(id));
if (missing.length) console.log('提醒：這幾項在登記表上，但改壞清單沒有，這次沒測到：' + missing.join('、'));
const pad = n => String(n).padStart(2, '0'), d = new Date();
const now = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
const md = ['# 保護實測：故意改壞，測試有沒有失敗（' + now + '）', '',
  '`node tools/protect/mutate.js` 產生。每一項把受保護的程式改壞、跑登記的測試、再改回來。', '',
  '**結果：跑了 ' + rows.length + ' 項，' + caught + ' 項守得住（' + Math.round(caught / Math.max(1, rows.length) * 100) + '%）。**' + (missing.length ? '\n\n沒測到（改壞清單沒有這幾項）：' + missing.join('、') : '') + (dirty ? '\n\n⚠ 有檔案沒改回原樣：' + dirty : ''), '',
  '| 編號 | 改壞哪個檔 | 測試指令 | 結果 |', '|---|---|---|---|'].concat(rows.map(r => '| ' + r.join(' | ') + ' |'));
const reportFile = path.join(ROOT, C.mutationReport);
fs.mkdirSync(path.dirname(reportFile), { recursive: true });
fs.writeFileSync(reportFile, md.join('\n') + '\n');
console.log('\n跑了 ' + rows.length + ' 項，' + caught + ' 項守得住' + (dirty ? '\n⚠ 有檔案沒改回原樣：' + dirty : ''));
process.exit(dirty || caught !== rows.length ? 1 : 0);
