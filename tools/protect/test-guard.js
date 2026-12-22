// 這套工具自己的測試：動手前檢查（guard.js）該擋的擋、該放的放；提交說明檢查（diffcheck.js msg）該擋的擋。
// 會在暫存資料夾建一個假專案來測，不會動到你的專案。
// 用法：node tools/protect/test-guard.js
const { spawnSync, execFileSync } = require('child_process'), path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert');
const KIT = __dirname;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'protect-test-'));
const w = (p, s) => { const f = path.join(TMP, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const MARK = '保護：';

// 假專案：一個有記號的程式、一個測試、登記表、解鎖紀錄、設定
w('src/a.js', '// ' + MARK + 'P-001 上限\nconst MAX = 3;\nmodule.exports = { MAX };\n');
w('src/shared/b.js', '// ' + MARK + 'P-002 另一項\nmodule.exports = 1;\n');
w('test/run.js', "test('上限是三', () => {});\ntest('另一項測試', () => {});\n");
w('docs/受保護的行為.md', '| 編號 | 行為 | 程式 | 測試 |\n|---|---|---|---|\n| P-001 | 上限 | src/a.js | test/run.js：上限是三 |\n| P-002 | 另一項 | src/shared/b.js | test/run.js：另一項測試 |\n');
w('docs/解鎖紀錄.md', '| 編號 | 日期 | 狀態 |\n|---|---|---|\n| P-002 | 2026-01-01 | 狀態：解鎖中 |\n');
w('.claude/settings.json', '{"hooks":{"PreToolUse":[{"hooks":[{"command":"node tools/protect/guard.js"}]}]}}');
w('.githooks/pre-commit', '#!/bin/sh\n');
w('tools/protect/lib.js', '// 佔位\n');
w('tmp.txt', 'x');
w('README.md', '說明文件裡提到 ' + MARK + 'P-001 這個寫法\n');
execFileSync('git', ['init', '-q'], { cwd: TMP });

const env = Object.assign({}, process.env, { PROTECT_ROOT: TMP });
const run = ev => spawnSync(process.execPath, [path.join(KIT, 'guard.js')], { input: typeof ev === 'string' ? ev : JSON.stringify(ev), encoding: 'utf8', env });
const f = p => path.join(TMP, p);
const bash = command => ({ tool_name: 'Bash', tool_input: { command } });
let pass = 0;
const cases = [
  ['刪掉 P-001 的記號：擋', 2, { tool_name: 'Edit', tool_input: { file_path: f('src/a.js'), old_string: '// ' + MARK + 'P-001 上限\n', new_string: '' } }],
  ['一般修改：放行', 0, { tool_name: 'Edit', tool_input: { file_path: f('src/a.js'), old_string: 'MAX = 3', new_string: 'MAX = 4' } }],
  ['用相對路徑改、刪掉記號：擋', 2, { tool_name: 'Edit', tool_input: { file_path: 'src/a.js', old_string: MARK + 'P-001', new_string: '' } }],
  ['改掉登記的測試名稱：擋', 2, { tool_name: 'Edit', tool_input: { file_path: f('test/run.js'), old_string: '上限是三', new_string: '上限' } }],
  ['整檔覆寫、少了記號：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('src/a.js'), content: '// 空的\n' } }],
  ['MultiEdit 其中一筆拿掉記號：擋', 2, { tool_name: 'MultiEdit', tool_input: { file_path: f('src/a.js'), edits: [{ old_string: 'MAX = 3', new_string: 'MAX = 4' }, { old_string: MARK + 'P-001', new_string: '' }] } }],
  ['正在解鎖中的 P-002 拿掉記號：放行', 0, { tool_name: 'Write', tool_input: { file_path: f('src/shared/b.js'), content: 'module.exports = 2;\n' } }],
  ['寫新檔：放行', 0, { tool_name: 'Write', tool_input: { file_path: f('docs/新檔.md'), content: 'x' } }],
  ['刪有記號的檔案：擋', 2, bash('rm src/a.js')],
  ['用 PowerShell 刪有記號的檔案：擋', 2, { tool_name: 'PowerShell', tool_input: { command: 'Remove-Item src/a.js' } }],
  ['刪暫存檔：放行', 0, bash('rm -f tmp.txt')],
  ['刪暫存檔、再跑有記號的檔：放行', 0, bash('node x.js && rm tmp.txt && node src/a.js')],
  ['刪整個有記號的資料夾：擋', 2, bash('rm -rf src')],
  ['刪整個工具資料夾：擋', 2, bash('rm -rf tools/protect')],
  ['刪工具的上一層資料夾：擋', 2, bash('rm -rf tools')],
  ['刪工具自己的檔案：擋', 2, bash('rm tools/protect/lib.js')],
  ['搬走登記表：擋', 2, bash('git mv docs/受保護的行為.md docs/old.md')],
  ['跳過提交前檢查：擋', 2, bash('git commit --no-verify -m x')],
  ['跳過提交前檢查（短寫 -n 在中間）：擋', 2, bash('git commit -n -m x')],
  ['跳過提交前檢查（-n 在結尾）：擋', 2, bash('git commit -m x -n')],
  ['跳過提交前檢查（-nm 合寫）：擋', 2, bash('git commit -nm x')],
  ['跳過提交前檢查（-an 合寫）：擋', 2, bash('git add . && git commit -an -m x')],
  ['跳過提交前檢查（git -C 路徑 commit）：擋', 2, bash('git -C ../x commit --no-verify -m x')],
  ['跳過提交前檢查（引號包起來的 "-n"）：擋', 2, bash('git commit "-n" -m x')],
  ['臨時換掉檢查路徑（git -c core.hooksPath=）：擋', 2, bash('git -c core.hooksPath=/dev/null commit -m x')],
  ['提交前先 sed -n、head -n：放行', 0, bash('sed -n 1,5p a.txt && git add a.txt && git commit -m x && git log -n 1 | head -n 3')],
  ['合併用 --no-edit 再提交：放行', 0, bash('git merge --no-edit other && git commit -m x')],
  ['提交說明裡提到 -n、--no-verify：放行', 0, bash('git commit -m "說明：不能用 -n 或 --no-verify 跳過"')],
  ['git commit -uno（不是跳過）：放行', 0, bash('git commit -uno -m x')],
  ['一般提交：放行', 0, bash('git commit -m x')],
  ['關掉提交前檢查：擋', 2, bash('git config core.hooksPath .git/hooks')],
  ['設成正確的提交前檢查路徑：放行', 0, bash('git config core.hooksPath .githooks')],
  ['拿掉動手前檢查的設定：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('.claude/settings.json'), content: '{}' } }],
  ['登記表少一列：擋', 2, { tool_name: 'Edit', tool_input: { file_path: f('docs/受保護的行為.md'), old_string: '| P-001 | 上限 | src/a.js | test/run.js：上限是三 |\n', new_string: '' } }],
  ['登記表加一列：放行', 0, { tool_name: 'Edit', tool_input: { file_path: f('docs/受保護的行為.md'), old_string: '|---|---|---|---|\n', new_string: '|---|---|---|---|\n| P-003 | 新的 | src/a.js | test/run.js：上限是三 |\n' } }],
  ['專案外面的檔案：放行', 0, { tool_name: 'Write', tool_input: { file_path: path.join(os.tmpdir(), 'elsewhere.txt'), content: 'x' } }],
  ['讀檔之類不相干的工具：放行', 0, { tool_name: 'Read', tool_input: { file_path: f('src/a.js') } }],
  ['傳進來的內容讀不懂：擋（預設出錯就擋）', 2, '這不是 JSON'],
  // 獨立審查後補的
  ['改工具自己的程式：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('tools/protect/lib.js'), content: '// 空的\n' } }],
  ['改提交前檢查的腳本：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('.githooks/pre-commit'), content: '#!/bin/sh\n' } }],
  ['改設定檔：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('protect.config.json'), content: '{"markPrefix":"zz"}' } }],
  ['改改壞清單：放行', 0, { tool_name: 'Write', tool_input: { file_path: f('tools/protect/mutations.json'), content: '[]' } }],
  ['改 git 內部的設定檔：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('.git/config'), content: 'x' } }],
  ['把檔案搬進有記號的資料夾：放行', 0, bash('mv tmp.txt src/')],
  ['搬走有記號的檔案：擋', 2, bash('git mv src/a.js src/c.js')],
  ['刪掉只是提到記號的說明檔：放行', 0, bash('rm README.md')],
  ['提交說明裡提到刪檔：放行', 0, bash('git commit -m "之後再 rm src/a.js"')],
  ['刪整個專案資料夾：擋', 2, bash('rm -rf .')],
  ['先切到子資料夾再刪（事件帶目前資料夾）：擋', 2, { tool_name: 'Bash', cwd: f('src'), tool_input: { command: 'rm a.js' } }],
  ['PowerShell 用逗號列多個檔：擋', 2, { tool_name: 'PowerShell', tool_input: { command: 'Remove-Item tmp.txt,src/a.js' } }],
  ['跳過提交前檢查（--no-verif 縮寫）：擋', 2, bash('git commit --no-verif -m x')],
  ['先設對、再設錯提交前檢查路徑：擋', 2, bash('git config core.hooksPath .githooks && git config core.hooksPath /dev/null')],
  ['用環境變數換掉提交前檢查路徑：擋', 2, bash('GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x')],
  ['加引號設成正確的路徑：放行', 0, bash('git config core.hooksPath ".githooks"')],
  ['只是查看提交前檢查路徑：放行', 0, bash('git config core.hooksPath')],
  // 關掉所有 hook 的設定
  ['settings.json 加 disableAllHooks：擋', 2, { tool_name: 'Edit', tool_input: { file_path: f('.claude/settings.json'), old_string: '{"hooks"', new_string: '{"disableAllHooks": true, "hooks"' } }],
  ['新寫 settings.local.json 關掉 hook：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('.claude/settings.local.json'), content: '{\n  "disableAllHooks" :\n true }' } }],
  ['鍵名用跳脫字元寫、關掉 hook：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('.claude/settings.local.json'), content: '{"disable\\u0041llHooks": true}' } }],
  ['settings.local.json 寫別的設定：放行', 0, { tool_name: 'Write', tool_input: { file_path: f('.claude/settings.local.json'), content: '{"disableAllHooks": false, "model": "x"}' } }],
  ['用指令寫設定檔關掉 hook：擋', 2, bash("echo '{\"disableAllHooks\": true}' > .claude/settings.local.json")],
  ['啟動時帶 --settings 關掉 hook：擋', 2, bash('claude -p x --settings "{\\"disableAllHooks\\": true}"')],
  ['PowerShell 物件寫法關掉 hook：擋', 2, { tool_name: 'PowerShell', tool_input: { command: '$s = Get-Content .claude/settings.json | ConvertFrom-Json; $s.disableAllHooks = $true' } }],
  ['只是搜尋 disableAllHooks：放行', 0, bash('grep -rn disableAllHooks .claude')],
  ['提交說明裡提到 disableAllHooks：放行', 0, bash('git commit -m "擋下 .claude 的 disableAllHooks: true"')],
].concat(process.platform === 'win32' || process.platform === 'darwin' ? [
  ['大小寫不同的路徑、少了記號：擋', 2, { tool_name: 'Write', tool_input: { file_path: f('SRC/A.js'), content: '// 空的\n' } }],
  ['大小寫不同的路徑刪工具：擋', 2, bash('rm -rf TOOLS')],
] : []);
try {
  for (const [name, want, ev] of cases) {
    const r = run(ev);
    assert.equal(r.status, want, name + '（實際結束代碼 ' + r.status + '）' + (r.stderr || '').slice(0, 300));
    pass++;
  }
  // 提交說明檢查：用假的「這次要提交的」結果測，不真的提交
  const OUT = path.join(TMP, '.git', 'protect-staged.json');
  const msgCase = (name, want, staged, msg) => {
    fs.writeFileSync(OUT, JSON.stringify(staged));
    const mf = path.join(TMP, 'msg.txt');
    fs.writeFileSync(mf, msg);
    const r = spawnSync(process.execPath, [path.join(KIT, 'diffcheck.js'), 'msg', mf], { encoding: 'utf8', env });
    assert.equal(r.status, want, name + '（實際結束代碼 ' + r.status + '）' + (r.stderr || '').slice(0, 300));
    pass++;
  };
  msgCase('一般提交：放行', 0, { lost: [], deleted: 3 }, '修一個小錯');
  msgCase('刪 40 行沒交代：擋', 1, { lost: [], deleted: 40 }, '整理程式');
  msgCase('刪 40 行有交代：放行', 0, { lost: [], deleted: 40 }, '整理程式\n\n這次刪掉的東西：\n- 舊的 x（沒人用，版本紀錄查過）');
  msgCase('刪 40 行、只寫標題沒列東西：擋', 1, { lost: [], deleted: 40 }, '整理程式\n\n這次刪掉的東西：\n');
  msgCase('拆了 P-001 沒寫解鎖：擋', 1, { lost: [{ p: 'P-001', why: 'src/a.js 拿掉了記號' }], deleted: 1 }, '整理');
  msgCase('寫了解鎖但解鎖紀錄沒有那一筆：擋', 1, { lost: [{ p: 'P-001', why: 'src/a.js 拿掉了記號' }], deleted: 1 }, '整理\n解鎖：P-001');
  msgCase('寫了解鎖而且解鎖紀錄有那一筆：放行', 0, { lost: [{ p: 'P-002', why: 'src/shared/b.js 拿掉了記號' }], deleted: 1 }, '整理\n解鎖：P-002');
  // 提交前檢查：設定檔把所有 hook 關掉就擋（這時動手前檢查已經不會跑了）
  const checkCase = (name, want) => {
    const r = spawnSync(process.execPath, [path.join(KIT, 'check.js'), '--ci'], { encoding: 'utf8', env });
    assert.equal(r.status, want, name + '（實際結束代碼 ' + r.status + '）' + (r.stderr || '').slice(0, 300));
    if (want) assert.ok(r.stderr.includes('disableAllHooks'), name + '：擋下的原因不對：' + r.stderr);
    pass++;
  };
  const LOCAL = '.claude/settings.local.json', SET = '.claude/settings.json', orig = fs.readFileSync(f(SET), 'utf8');
  checkCase('check：沒有 settings.local.json：放行', 0);
  w(LOCAL, '{"disableAllHooks": true}');
  checkCase('check：settings.local.json 關掉 hook：擋', 1);
  w(LOCAL, '{"disableAllHooks": false}');
  checkCase('check：settings.local.json 寫 false：放行', 0);
  w(SET, orig.replace('{', '{"disableAllHooks": true, '));
  checkCase('check：settings.json 關掉 hook：擋', 1);
  w(SET, orig);
  console.log('✓ 工具自己的測試：' + pass + ' 種情況都對');
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
