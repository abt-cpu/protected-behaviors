// 共用：讀設定檔、讀「受保護的行為」表、找程式裡的保護記號、讀解鎖紀錄
const fs = require('fs'), path = require('path');

// 專案根目錄：預設是這個資料夾往上兩層（tools/protect → 專案）。測試時可用環境變數 PROTECT_ROOT 指到別處
const ROOT = process.env.PROTECT_ROOT ? path.resolve(process.env.PROTECT_ROOT) : path.join(__dirname, '..', '..');

const DEFAULTS = {
  registry: 'docs/受保護的行為.md',        // 登記表
  unlockLog: 'docs/解鎖紀錄.md',           // 解鎖紀錄
  guideDoc: 'docs/AI開發守則.md',          // 被擋下時請 AI 去讀的說明
  markPrefix: '保護：',                    // 程式記號：markPrefix + P-001
  unlockingText: '狀態：解鎖中',           // 解鎖紀錄那一列有這幾個字，才算正在解鎖
  unlockWord: '解鎖：',                    // 提交說明要寫：解鎖：P-001
  deletionTitle: '這次刪掉的東西',         // 一次刪很多行時，提交說明要有這一段
  bigDelete: 30,                           // 一次刪幾行以上要交代
  minRows: 1,                              // 登記表至少要有幾列（少於這個數字當成表被改壞）
  selfId: 'P-000',                         // 這套工具自己的編號：要搬動或刪掉工具本身，解鎖紀錄要有這一筆
  kitDir: 'tools/protect/',
  hooksDir: '.githooks',
  settingsFile: '.claude/settings.json',
  // 哪些副檔名算程式（找記號、算刪除行數用）。你的語言不在裡面就自己加
  codeExt: ['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'vue', 'svelte', 'html', 'css', 'scss', 'json', 'yml', 'yaml', 'sql', 'py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'cs', 'sh', 'ps1'],
  ignoreDirs: ['docs/', 'node_modules/'],  // 找記號、算刪除行數時跳過
  ignoreFiles: ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'],   // 自動產生的檔，不算刪除行數
  mutations: 'tools/protect/mutations.json',
  mutationReport: 'docs/保護實測.md',
  deletionReportDir: 'docs/刪除報表',
  testFailLine: '^\\s*(✗|✖|not ok|FAIL)',  // 測試輸出裡，哪種開頭代表「有測試失敗」。換測試工具時要跟著改
  failClosed: true                          // 動手前檢查自己出錯時：true 擋下、false 放行
};

function loadConfig() {
  const p = path.join(ROOT, 'protect.config.json');
  const user = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
  return Object.assign({}, DEFAULTS, user);
}
const config = loadConfig();

const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ID = 'P-\\d{3}';
const MARK = new RegExp(esc(config.markPrefix) + '(' + ID + ')(?!\\d)', 'g');
const ROW = new RegExp('^\\|\\s*(' + ID + ')\\s*\\|', 'gm');
const REG = path.join(ROOT, config.registry);
const UNLOCK = path.join(ROOT, config.unlockLog);
const slash = s => String(s).replace(/\\/g, '/');
// 相對於專案根目錄的路徑（用 / 分隔）；專案外面的回傳 null
const rel = f => { const r = slash(path.relative(ROOT, path.resolve(ROOT, String(f || '')))); return r.startsWith('..') || path.isAbsolute(r) ? null : r; };
// 比對路徑用：Windows 和 macOS 的檔名不分大小寫，SRC/A.js 和 src/a.js 是同一個檔
const CASELESS = process.platform === 'win32' || process.platform === 'darwin';
const key = s => CASELESS ? slash(s).toLowerCase() : slash(s);

// 登記表的每一列：{ id, what, code: [{ file, text? }], tests: [{ file, name }] }
// 第三欄：檔案（多個用；分開）。不能寫註解的檔案（例如 JSON）寫成 檔案「一定要在的一段字」
// 第四欄：測試檔：測試名稱（多個用；分開）
function registry(text) {
  const rows = [];
  (text == null ? (fs.existsSync(REG) ? fs.readFileSync(REG, 'utf8') : '') : String(text)).split('\n').forEach(l => {
    const m = new RegExp('^\\|\\s*(' + ID + ')\\s*\\|([^|]*)\\|([^|]*)\\|([^|]*)\\|').exec(l);
    if (!m) return;
    const code = m[3].split(/[；;]/).map(s => s.trim()).filter(Boolean).map(s => { const q = /^(.*?)「(.*)」$/.exec(s); return q ? { file: q[1].trim(), text: q[2] } : { file: s }; });
    const tests = m[4].split(/[；;]/).map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf('：'); return i < 0 ? { file: s, name: '' } : { file: s.slice(0, i).trim(), name: s.slice(i + 1).trim() }; });
    rows.push({ id: m[1], what: m[2].trim(), code, tests });
  });
  return rows;
}
// 一段文字裡有哪些保護記號
const marks = text => { const out = new Set(); let m; MARK.lastIndex = 0; while ((m = MARK.exec(String(text || '')))) out.add(m[1]); return out; };
// 登記表裡有哪些列（回傳編號）
const rowIds = text => { const out = []; let m; ROW.lastIndex = 0; while ((m = ROW.exec(String(text || '')))) out.push(m[1]); return out; };
// 解鎖紀錄裡正在解鎖的編號：那一列第一格是編號，而且有「狀態：解鎖中」
function unlocked(text) {
  const src = text != null ? String(text) : (fs.existsSync(UNLOCK) ? fs.readFileSync(UNLOCK, 'utf8') : '');
  const out = new Set();
  src.split('\n').forEach(l => { const m = new RegExp('^\\|\\s*(' + ID + ')\\s*\\|').exec(l); if (m && l.includes(config.unlockingText)) out.add(m[1]); });
  return out;
}
// 所有登記的測試名稱（刪掉這些字的修改也算拆保護）
const testNames = text => registry(text).flatMap(r => r.tests.filter(t => t.name).map(t => ({ id: r.id, file: t.file, name: t.name })));
// 是不是這套工具自己的檔案
const selfPaths = () => [config.kitDir, config.hooksDir.replace(/\/?$/, '/'), config.settingsFile, config.registry, config.unlockLog, 'protect.config.json'];
const isSelf = r => selfPaths().some(s => s.endsWith('/') ? key(r).startsWith(key(s)) : key(r) === key(s));
// 工具的程式與設定（改內容也要先解鎖 selfId）。登記表、解鎖紀錄、改壞清單是平常就要改的，不算在內
const isKitCode = r => { const k = key(r); return (k.startsWith(key(config.kitDir)) && k !== key(config.mutations)) || k.startsWith(key(config.hooksDir.replace(/\/?$/, '/'))) || k === key('protect.config.json'); };
const isCode = f => new RegExp('\\.(' + config.codeExt.map(esc).join('|') + ')$', 'i').test(f) && !config.ignoreDirs.some(d => slash(f).startsWith(d)) && !config.ignoreFiles.includes(slash(f).split('/').pop());

// 設定檔裡有沒有把所有 hook 關掉（Claude Code 的 disableAllHooks）。JSON 讀不懂就退回比對文字
const hooksOff = s => { try { return !!JSON.parse(String(s || '{}').replace(/^\uFEFF/, '')).disableAllHooks; } catch (e) { return /"disableAllHooks"\s*:\s*true/.test(s); } };
const LOCAL_SETTINGS = '.claude/settings.local.json';   // 個人設定，優先順序比專案設定高

module.exports = { hooksOff, LOCAL_SETTINGS, ROOT, REG, UNLOCK, config, esc, rel, key, slash, registry, marks, rowIds, unlocked, testNames, selfPaths, isSelf, isKitCode, isCode };
