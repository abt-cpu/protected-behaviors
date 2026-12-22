// 提交前檢查（第二道）。比對「上一版」和「這次要提交的」：
// 1. 登記的檔案少了保護記號、登記的測試名稱不見了、登記表少了一列
//    → 提交說明要寫「解鎖：P-編號」，而且解鎖紀錄要有那一筆「解鎖中」
// 2. 程式檔這次少掉很多行（預設合計 30 行以上；改一行也算少一行舊的）→ 提交說明要有「這次刪掉的東西：」一段
// 用法：.githooks/pre-commit 跑 `node tools/protect/diffcheck.js staged`（記下結果），
//       .githooks/commit-msg 跑 `node tools/protect/diffcheck.js msg <說明檔>`
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { ROOT, UNLOCK, config: C, esc, registry, marks, rowIds, testNames, unlocked, isCode, slash } = require('./lib');
// core.quotePath=false：非英文檔名照原樣給（不然會變成 "docs/\351..." 找不到檔）
const git = (...a) => { try { return execFileSync('git', ['-c', 'core.quotePath=false'].concat(a), { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return null; } };
// git 指令失敗：一律擋下（失敗當成「沒有差異」放行是個洞）
const gitOrFail = (...a) => { const r = git(...a); if (r == null) { console.error('✗ 【保護清單】git ' + a.join(' ') + ' 失敗，提交前檢查做不了，先停下來'); process.exit(1); } return r; };
// 放在這個儲存庫的 git 資料夾裡（worktree 也對）
const OUT = path.resolve(ROOT, (git('rev-parse', '--git-path', 'protect-staged.json') || '.git/protect-staged.json').trim());

function staged() {
  const hasHead = git('rev-parse', '--verify', 'HEAD') != null;
  if (!hasHead) return { lost: [], deleted: 0 };   // 第一次提交：沒有上一版可比
  const headReg = git('show', 'HEAD:' + C.registry);   // 上一版的表（第一次加表時沒有）
  const newReg = git('show', ':' + C.registry);        // 這次要提交的表
  // 記號算不算數，看「這次要提交的表」：搬位置時表已經改成新檔，舊檔拿掉記號就不算拆
  // （表上那一列如果指到沒有記號的檔，check.js 會擋）
  const listed = {};
  registry(newReg == null ? '' : newReg).forEach(r => r.code.forEach(c => { (listed[r.id] = listed[r.id] || new Set()).add(c.file); }));
  const tests = testNames(headReg == null ? '' : headReg);
  const files = gitOrFail('diff', '--cached', '--no-renames', '--name-only', '--diff-filter=MD').split('\n').map(slash).filter(Boolean);
  const lost = [];
  files.forEach(f => {
    const before = gitOrFail('show', 'HEAD:' + f);   // 改過或刪掉的檔，上一版一定有
    const after = git('show', ':' + f) || '';         // 刪掉的檔案：什麼都沒有
    [...marks(before)].filter(p => !marks(after).has(p) && listed[p] && listed[p].has(f)).forEach(p => lost.push({ p, why: f + ' 拿掉了記號' }));
    tests.filter(t => t.file === f && before.includes(t.name) && !after.includes(t.name)).forEach(t => lost.push({ p: t.id, why: f + ' 刪掉了測試「' + t.name + '」' }));
    if (f === C.registry) { const left = new Set(rowIds(after)); [...new Set(rowIds(before))].forEach(p => { if (!left.has(p)) lost.push({ p, why: '登記表少了這一列' }); }); }
  });
  let deleted = 0;
  gitOrFail('diff', '--cached', '--no-renames', '--numstat').split('\n').forEach(l => { const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(l); if (m && m[2] !== '-' && isCode(slash(m[3]))) deleted += Number(m[2]); });
  return { lost, deleted };
}

const mode = process.argv[2];
if (mode === 'staged') {
  const r = staged();
  fs.writeFileSync(OUT, JSON.stringify(r));
  if (r.lost.length) console.log('提醒：這次會拆掉 ' + [...new Set(r.lost.map(x => x.p))].join('、') + '，提交說明要寫「' + C.unlockWord + 'P-編號」');
  process.exit(0);
}
if (mode === 'msg') {
  const msg = fs.readFileSync(process.argv[3], 'utf8');
  const r = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : staged();
  const bad = [];
  const open = unlocked(fs.existsSync(UNLOCK) ? fs.readFileSync(UNLOCK, 'utf8') : '');
  [...new Set(r.lost.map(x => x.p))].forEach(p => {
    const why = r.lost.filter(x => x.p === p).map(x => x.why).join('；');
    if (!new RegExp(esc(C.unlockWord) + '\\s*' + p).test(msg)) bad.push(p + '（' + why + '）：提交說明要寫「' + C.unlockWord + p + '」');
    else if (!open.has(p)) bad.push(p + '：' + C.unlockLog + ' 沒有這一筆「' + C.unlockingText + '」的紀錄（當初為什麼加、為什麼現在不用、第二個 AI 的意見、負責人同意）');
  });
  const noted = new RegExp(esc(C.deletionTitle) + '[:：][^\\n]*\\n(\\s*[-・*•]\\s*\\S.{3,}\\n?)+').test(msg + '\n');
  if (r.deleted >= C.bigDelete && !noted) bad.push('這次刪掉 ' + r.deleted + ' 行程式，提交說明要有一段「' + C.deletionTitle + '：」，下面一條一條列出（「- 」開頭）刪了什麼、為什麼可以刪（還有誰在用、當初為什麼加、有沒有測試蓋到）');
  try { fs.unlinkSync(OUT); } catch (e) { /* 沒關係 */ }
  if (bad.length) { console.error('✗ 【保護清單】提交被擋下：\n  ' + bad.join('\n  ')); process.exit(1); }
  process.exit(0);
}
console.error('用法：node tools/protect/diffcheck.js staged | msg <說明檔>');
process.exit(1);
