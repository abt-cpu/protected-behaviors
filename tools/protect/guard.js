// 動手前檢查（第一道）：Claude Code 的 PreToolUse hook，設定在 .claude/settings.json
// AI 要改檔或下指令之前先跑這裡。這個動作如果會：拿掉保護記號、刪掉登記的測試、刪掉登記表的某一列、
// 刪掉或搬走有登記記號的檔案、改掉或刪掉這套工具自己、跳過或關掉提交前檢查 —— 就擋下來（exit 2），
// 除非解鎖紀錄裡那一項正在「解鎖中」（負責人同意過）。
// 這只是第一道：它是比對文字，很多平常的寫法它看不懂（萬用字元、sed -i、重導向、自己寫腳本改檔…，見 README 的已知限制），
// 所以還有提交前檢查（第二道）和測試（第三道）。
const fs = require('fs'), path = require('path');

function stop(msg) { process.stderr.write('【保護清單】動手前檢查自己出了問題，先停下來（請人看一下）：' + msg + '\n'); process.exit(2); }

let L;
try { L = require('./lib'); } catch (e) { stop('讀不到設定或共用程式：' + e.message); }
const { ROOT, config: C, esc, rel, key, registry, marks, rowIds, unlocked, testNames, isSelf, isKitCode, isCode, selfPaths, hooksOff, LOCAL_SETTINGS } = L;
const giveUp = msg => { if (C.failClosed) stop(msg); process.exit(0); };

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => { raw += d; }).on('end', () => { try { main(); } catch (e) { giveUp(e.message); } });

function main() {
  let ev;
  try { ev = JSON.parse(raw || '{}'); } catch (e) { return giveUp('讀不懂傳進來的內容'); }
  const tool = ev.tool_name || '', inp = ev.tool_input || {};
  const base = typeof ev.cwd === 'string' && ev.cwd ? ev.cwd : ROOT;   // 指令裡的相對路徑，從 AI 當時所在的資料夾算
  const open = unlocked();
  const cur = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return null; } };
  const tests = testNames();
  // 表上登記在這個檔的記號才算數（搬家：新位置先加記號、表改成新檔，舊檔的記號就能拿掉）
  const listed = {};
  registry().forEach(r => r.code.forEach(c => { (listed[r.id] = listed[r.id] || new Set()).add(key(c.file)); }));
  const isListed = (p, r) => !!listed[p] && listed[p].has(key(r));
  const problems = [];

  // 比對「改之前」和「改之後」：少了哪些記號、少了哪些登記的測試、登記表少了哪幾列
  function compare(file, after) {
    const r = rel(file);
    if (r == null) return;
    const k = key(r);
    if (k.startsWith('.git/')) problems.push(r + ' 是 git 內部的檔案（可能會關掉提交前檢查）');
    if (isKitCode(r) && !open.has(C.selfId)) problems.push(r + ' 是這套工具自己的檔案，修改前要先解鎖 ' + C.selfId);
    const before = cur(path.resolve(ROOT, String(file)));
    after = String(after(before == null ? '' : before));
    // 關掉所有 hook 的設定：檔案本來不存在也要看（settings.local.json 常常是新寫的）
    if ([key(C.settingsFile), key(LOCAL_SETTINGS)].includes(k) && hooksOff(after) && !hooksOff(before) && !open.has(C.selfId)) problems.push(r + ' 會關掉所有 hook（disableAllHooks），動手前檢查也會停');
    if (before == null) return;
    [...marks(before)].filter(p => !marks(after).has(p) && !open.has(p) && isListed(p, r))
      .forEach(p => problems.push(r + ' 會拿掉記號「' + C.markPrefix + p + '」'));
    tests.filter(t => k === key(t.file) && before.includes(t.name) && !after.includes(t.name) && !open.has(t.id))
      .forEach(t => problems.push(r + ' 會刪掉 ' + t.id + ' 的測試「' + t.name + '」'));
    if (k === key(C.registry)) { const left = new Set(rowIds(after)); [...new Set(rowIds(before))].forEach(p => { if (!left.has(p) && !open.has(p)) problems.push('登記表會少了 ' + p); }); }
    if (k === key(C.settingsFile) && /guard\.js/.test(before) && !/guard\.js/.test(after) && !open.has(C.selfId)) problems.push(r + ' 會拿掉動手前檢查');
  }
  const apply = (s, e) => e.replace_all ? s.split(e.old_string || '').join(e.new_string || '') : s.replace(e.old_string || '', () => e.new_string || '');

  if (tool === 'Edit') {
    compare(inp.file_path, before => apply(before, inp));
  } else if (tool === 'MultiEdit') {
    compare(inp.file_path, before => (inp.edits || []).reduce(apply, before));
  } else if (tool === 'Write') {
    compare(inp.file_path, () => inp.content || '');
  } else if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = String(inp.command || '');
    // 先拿掉引號裡的一段話（提交說明裡提到 rm、-n 不算）；引號裡只有一個字的（"-n"、"src/a.js"）照樣看
    const bare = cmd.replace(/"((?:[^"\\]|\\[\s\S])*)"|'([^']*)'/g, (all, a, b) => { const t = a != null ? a : b; return /\s/.test(t) ? '""' : t; });
    const segs = bare.split(/&&|\|\||[;\n|]/).map(s => s.trim().replace(/^\(+/, ''));
    // 只看刪除／搬移那一段指令後面接的檔案（整串指令的檔名都算的話，`rm 暫存檔 && node 某檔` 會誤擋某檔）
    const DEL = /^(sudo\s+)?(rm|del|erase|rmdir|rd|ren|Remove-Item|ri|Rename-Item|rni|mv|move|Move-Item|mi|git\s+rm|git\s+mv)\b/i;
    const MOVE = /^(sudo\s+)?(ren|Rename-Item|rni|mv|move|Move-Item|mi|git\s+mv)\b/i;
    const hasListedMark = x => { const r = rel(x); return r != null && [...marks(cur(x) || '')].some(p => !open.has(p) && isListed(p, r)); };
    segs.filter(s => DEL.test(s)).forEach(seg => {
      let words = (seg.replace(DEL, '').match(/[^\s"'`;&|()<>,]+/g) || []).filter(w => !/^-/.test(w));
      if (MOVE.test(seg) && words.length > 1) words = words.slice(0, -1);   // 搬移的最後一個是目的地，不是被搬走的
      words.forEach(w => {
        const f = path.resolve(base, w), r = rel(f);
        if (r == null || !fs.existsSync(f)) return;
        if (r === '') return problems.push('指令會刪掉或搬走整個專案資料夾');
        if (fs.statSync(f).isDirectory()) {
          // 刪整個資料夾：裡面任何一個檔有登記的記號，或裡面有這套工具自己的檔案，都擋
          const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(x => x.name === 'node_modules' || x.name === '.git' ? [] : x.isDirectory() ? walk(path.join(d, x.name)) : [path.join(d, x.name)]);
          const hit = walk(f).filter(hasListedMark);
          if (hit.length) problems.push('指令會刪掉或搬走資料夾 ' + r + '（裡面 ' + hit.length + ' 個檔有保護記號，例如 ' + rel(hit[0]) + '）');
          if (!open.has(C.selfId) && selfPaths().some(s => key(s.replace(/\/$/, '') + '/').startsWith(key(r) + '/'))) problems.push('指令會刪掉或搬走這套工具自己的資料夾 ' + r);
          return;
        }
        const ms = [...marks(cur(f) || '')].filter(p => !open.has(p) && isListed(p, r));
        if (ms.length) problems.push('指令會刪掉或搬走 ' + r + '（裡面有 ' + ms.join('、') + '）');
        if (isSelf(r) && !open.has(C.selfId)) problems.push('指令會刪掉或搬走這套工具自己的檔案 ' + r);
      });
    });
    // 用指令關掉所有 hook：只認得「直接把 disableAllHooks 設成 true 寫在指令裡」這種明顯的寫法，換個寫法就看不到（提交前檢查會再看一次設定檔）
    if (/disableAllHooks[\\"'\s]*[:=]\s*\$?true/i.test(cmd) && /\.claude|--settings/i.test(cmd) && !/\bgit\b[^\n]*\bcommit\b/.test(cmd) && !open.has(C.selfId)) problems.push('指令會關掉所有 hook（disableAllHooks），動手前檢查也會停');
    // 關掉或換掉提交前檢查：任何一段提到 core.hooksPath，只有「設成正確的路徑」和「只是查看」放行
    const hooks = C.hooksDir.replace(/\/$/, '');
    const okSet = new RegExp('^git\\s+config\\s+(--local\\s+)?core\\.hooksPath\\s+' + esc(hooks) + '/?$', 'i');
    const okGet = /^git\s+config\s+(--local\s+)?(--get\s+)?core\.hooksPath$/i;
    if (!open.has(C.selfId) && segs.some(s => /core\.hookspath/i.test(s) && !okSet.test(s) && !okGet.test(s))) problems.push('指令會改掉提交前檢查（core.hooksPath）');
    // 跳過提交前檢查：只看 git commit 那一段的參數
    const COMMIT = /(?:^|\s)git(?:\s+(?:-[cC]\s+\S+|--?[A-Za-z][\w-]*(?:=\S+)?))*\s+commit(?=\s|$)([\s\S]*)$/;
    const skips = segs.some(seg => {
      const m = COMMIT.exec(seg);
      // --no-verify（含 git 接受的縮寫 --no-veri…）；或短參數裡有 n，而且 n 前面沒有會吃掉後面字母的參數（-m、-C、-c、-F、-t、-u、-S）
      return !!m && (m[1].match(/\S+/g) || []).some(w => /^--no-veri/.test(w) || /^-[^-mCcFtuS]*n/.test(w));
    });
    if (skips) problems.push('git commit 不能跳過提交前檢查（--no-verify、-n）');
  }

  if (!problems.length) process.exit(0);
  process.stderr.write('【保護清單】這個動作會拆掉受保護的東西，先停下來：\n- ' + [...new Set(problems)].join('\n- ') +
    '\n真的要拆：照 ' + C.guideDoc + ' 的「解鎖」步驟，在 ' + C.unlockLog + ' 寫一筆（當初為什麼加、為什麼現在不用、有沒有不拆的做法、第二個 AI 的反方意見、負責人同意），寫上「' + C.unlockingText + '」，再做一次。' +
    '\n只是搬位置：新位置先加上同一個記號、登記表改成新的檔案，再拿掉舊的。\n');
  process.exit(2);
}
