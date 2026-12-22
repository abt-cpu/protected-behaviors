// 檢查每一項受保護的行為：程式記號和測試都還在；動手前檢查、提交前檢查都有接上
// 用法（專案資料夾）：node tools/protect/check.js　（提交前會自動跑）
// 放進打包、部署前的自動化步驟時加 --ci：node tools/protect/check.js --ci
// 注意：讀的是資料夾裡現在的檔案，不是「這次要提交的內容」。只提交一部分修改時兩者可能不一樣
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { ROOT, config: C, registry, marks, isCode, slash, hooksOff, LOCAL_SETTINGS } = require('./lib');
const read = f => { const p = path.join(ROOT, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };
const bad = [], rows = registry();
if (rows.length < C.minRows) bad.push('登記表只讀到 ' + rows.length + ' 項（設定的下限是 ' + C.minRows + '）：表格可能被改壞了');
const ids = new Set();
rows.forEach(r => {
  if (ids.has(r.id)) bad.push(r.id + ' 重複');
  ids.add(r.id);
  if (!r.code.length) bad.push(r.id + '：沒有寫程式在哪個檔案');
  r.code.forEach(c => {
    const s = read(c.file);
    if (s === null) return bad.push(r.id + '：找不到檔案 ' + c.file);
    if (c.text ? !s.includes(c.text) : !marks(s).has(r.id)) bad.push(r.id + '（' + r.what + '）：' + c.file + ' 裡' + (c.text ? '少了「' + c.text + '」' : '找不到記號「' + C.markPrefix + r.id + '」'));
  });
  if (!r.tests.length) bad.push(r.id + '：沒有測試');
  r.tests.forEach(t => {
    const s = read(t.file);
    if (s === null) return bad.push(r.id + '：找不到測試檔 ' + t.file);
    if (!t.name) return bad.push(r.id + '：測試要寫成「測試檔：測試名稱」');
    if (!s.includes(t.name)) bad.push(r.id + '（' + r.what + '）：' + t.file + ' 裡找不到測試「' + t.name + '」');
  });
});
// 工具本身：動手前檢查有接上、提交前檢查有開
const settings = read(C.settingsFile) || '';
if (!/guard\.js/.test(settings)) bad.push(C.settingsFile + ' 沒有接上動手前檢查（' + C.kitDir + 'guard.js）');
// 所有 hook 被關掉的話，動手前檢查不會跑，也就守不了自己；由這裡補看。檔案不存在就算沒關
[C.settingsFile, LOCAL_SETTINGS].forEach(f => { if (hooksOff(read(f))) bad.push(f + ' 把所有 hook 關掉了（disableAllHooks），動手前檢查不會跑：請拿掉或改成 false'); });
const hooks = C.hooksDir.replace(/\/$/, '');
// 自動化環境（全新下載的版本庫沒有這個設定）加 --ci 跳過這一項
if (!process.argv.includes('--ci')) {
  let hp = '';
  try { hp = execSync('git config core.hooksPath', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { /* 沒設 */ }
  if (hp.replace(/\/$/, '') !== hooks) bad.push('提交前檢查沒開：請執行 git config core.hooksPath ' + hooks + '（現在是「' + hp + '」）');
  // macOS、Linux：腳本沒有執行權限的話 git 會直接略過它
  if (process.platform !== 'win32') ['pre-commit', 'commit-msg'].forEach(h => {
    const p = path.join(ROOT, hooks, h);
    try { fs.accessSync(p, fs.constants.X_OK); } catch (e) { bad.push(hooks + '/' + h + ' 沒有執行權限，git 會略過它：請執行 chmod +x ' + hooks + '/*'); }
  });
}
// 反過來：程式裡有記號、表裡卻沒有那一項
let files = [];
try { files = execSync('git -c core.quotePath=false ls-files', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\n').map(slash).filter(f => isCode(f) && !f.startsWith(C.kitDir)); } catch (e) { bad.push('git ls-files 失敗：這個資料夾是 git 儲存庫嗎？'); }
files.forEach(f => { const s = read(f); if (s) marks(s).forEach(p => { if (!ids.has(p)) bad.push(f + ' 有記號 ' + p + '，但登記表裡沒有這一項'); }); });
if (bad.length) {
  console.error('✗ 受保護的行為檢查沒過（' + bad.length + ' 個問題）：\n  ' + bad.join('\n  ') + '\n要拆保護請照 ' + C.guideDoc + '「解鎖」的步驟。');
  process.exit(1);
}
console.log('✓ 受保護的行為 ' + rows.length + ' 項：程式記號、測試都在');
