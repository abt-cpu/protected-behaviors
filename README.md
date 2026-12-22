# 保護清單（protected-behaviors）

給「大部分程式都是 AI 寫的」專案用的一套小工具：把確認是對的行為登記起來，AI 之後要改掉它，會被擋下來，直到負責人同意。

English summary: [README.en.md](README.en.md)

> 狀態：第一版。只在 Windows 測過，macOS、Linux 還沒實測。這是個人整理出來分享的，不保證持續維護。授權：[MIT](LICENSE)。

## 它解決什麼問題

AI 修甲的時候，常常順手改掉乙。乙是三個星期前使用者回報、你確認修好的東西。測試都還是綠的，因為 AI 連測試也一起改了，或者那個行為本來就沒有測試。

規則檔裡寫「不要亂改」沒有用，AI 不一定照做，你也不會每次都看得出來。

## 做法

一句話，籬笆原則：**不知道一道籬笆為什麼在那裡之前，不准拆。**

1. **登記表**（`docs/受保護的行為.md`）：一列一項，用白話寫要保護什麼。例如「一個人最多同時借 3 本」。每一項綁兩樣東西：程式裡的一個記號（`保護：P-001`），和一個「拿掉這個行為就會失敗」的測試。
2. **動手前檢查**（`tools/protect/guard.js`）：接在 Claude Code 的 PreToolUse hook。AI 要改檔或下指令之前先跑，這個動作如果會拿掉記號、刪掉登記的測試、刪掉登記表的一列、刪掉有記號的檔案、或跳過提交前檢查，就擋下來並告訴 AI 怎麼走解鎖。
3. **提交前檢查**（`.githooks/` ＋ `check.js`、`diffcheck.js`）：第一道被繞過時的第二道。記號或測試不見了，提交說明要寫「解鎖：P-編號」，而且解鎖紀錄要有那一筆。一次提交裡程式少掉的行數合計 30 行以上（改一行也算少一行舊的），提交說明要列出刪了什麼、為什麼可以刪。
4. **解鎖紀錄**（`docs/解鎖紀錄.md`）：真的要拆，先寫一筆：當初為什麼加、為什麼現在不用、有沒有不拆的做法、第二個 AI 的反方意見、負責人同意的原話。寫了「狀態：解鎖中」，兩道檢查才放行。
5. **故意改壞實測**（`tools/protect/mutate.js`）：把每一項受保護的程式故意改壞，再跑你指定的測試指令，看有沒有測試失敗。有失敗才算守得住。建議每月跑一次。
6. **刪除報表**（`tools/protect/deletions.js`）：列出最近刪掉了什麼，碰到保護的排最前面，給人看一眼。

只是把一段程式搬到別的檔案，不用解鎖：新位置先加同一個記號、登記表改成新檔案，再拿掉舊的。整個檔案改名或搬走（`git mv`、`mv`）第一道會擋：請 AI 改成「建新檔、改登記表、再刪舊檔」，或由人自己搬。

## 這個資料夾裡有什麼

| 路徑 | 是什麼 |
|---|---|
| `tools/protect/` | 工具本身（六支程式、自己的測試、改壞清單），只用 Node.js 內建功能，不用安裝任何套件 |
| `protect.config.json` | 設定：登記表在哪、記號用什麼字、刪幾行以上要交代… |
| `.claude/settings.json` | 把動手前檢查接到 Claude Code 的設定 |
| `.githooks/` | 提交前檢查的兩支腳本 |
| `docs/` | 登記表、解鎖紀錄、給 AI 讀的守則，各附虛構範例 |
| `src/`、`test/` | 虛構的範例專案（社區小圖書室的借書規則），示範用，可以刪掉 |

## 裝到自己的專案

需要：Node.js 18 以上、git、Claude Code。工具要裝在 git 儲存庫的最上層（一個儲存庫裡放很多專案的做法，目前不支援裝在子資料夾）。

1. 把 `tools/protect/`、`.githooks/`、`protect.config.json`、`docs/` 裡的三份文件複製到你的專案。再把這兩個檔的內容併進你專案的同名檔（沒有就直接複製）：
   - `.gitignore` 的 `.mutate-running`：故意改壞實測跑到一半時的暫存檔，裡面有被改壞那個檔的完整原始碼，不忽略可能會被提交上去。
   - `.gitattributes` 的 `.githooks/* text eol=lf`：在 Windows 上，腳本的換行可能被 git 改掉，提交前檢查就跑不起來。
2. 把 `.claude/settings.json` 裡的 `hooks` 那一段和 `"disableAllHooks": false` 合併進你專案的 `.claude/settings.json`。寫了 `false`，家目錄設定裡的 `true` 就關不掉這個專案的 hook。
3. 在專案資料夾執行一次（每個人、每台電腦各一次，這個設定不會跟著版本庫走）：

   ```bash
   git config core.hooksPath .githooks
   ```

   macOS、Linux 還要給腳本執行權限，不然 git 會直接略過它們：

   ```bash
   chmod +x .githooks/*
   ```

4. 把登記表、解鎖紀錄、`tools/protect/mutations.json` 裡的範例換成你自己的（三個都要換；改壞清單沒換的話，故意改壞實測會找不到範例檔而停下來）。登記表至少要留一列，空的表會被當成「表被改壞」而擋住提交。第一項可以從「最近一次使用者回報、你修好的問題」開始。
5. 你的程式語言的副檔名如果不在 `tools/protect/lib.js` 的 `codeExt` 預設清單裡，在 `protect.config.json` 加一行 `"codeExt": [...]`。不在清單裡的檔案，工具看不到裡面的記號。
6. 檢查工具本身沒壞（這支只測工具，在暫存資料夾跑，不會檢查你的專案）：

   ```bash
   node tools/protect/test-guard.js
   ```

   檢查你的專案接好了（登記表、記號、測試、兩道檢查的設定）：

   ```bash
   node tools/protect/check.js
   ```

7. **實際試一次**：請 AI 刪掉一行有記號的程式，確認它被擋下來。沒被擋，代表 hook 沒有跑起來（見已知限制）。
8. 在專案的 `CLAUDE.md` 加一句：動手前先讀 `docs/AI開發守則.md`。

想先在這個資料夾試：複製一份到別處，`git init`，做第 3 步，然後跑 `node tools/protect/mutate.js`。

## 加一項保護

1. 在那幾行程式旁邊加註解 `保護：P-004 一句話說明`。
2. 寫一個測試，確認拿掉那個行為它會失敗。
3. 在登記表加一列：編號、要保護的行為、程式檔、`測試檔：測試名稱`。
4. 在 `tools/protect/mutations.json` 加一條「怎麼故意改壞它」，跑 `node tools/protect/mutate.js --only P-004`，看到「守得住」才算完成。

## 已知限制

這套東西擋的是「不小心」，擋不住「存心」。三道檢查各有洞，疊在一起用，再加上人偶爾看一眼。

**第一道（動手前檢查）看不懂的指令很多，而且都是平常的寫法，不是存心繞過才會遇到：**

- 用指令改檔案內容它完全不看：`sed -i`、`> 檔案`（重導向覆蓋）、`cp 別的檔 有記號的檔`、AI 自己寫一支腳本去改。只有 Edit、MultiEdit、Write 三種改檔方式會比對內容。
- 刪檔只認得寫在一段指令開頭的 `rm`、`mv`、`del`、`Remove-Item`、`git rm` 這幾種。看不懂的有：萬用字元（`rm src/*.js`）、`find … -delete`、`xargs rm`、`bash -c "…"`、`git clean`、用變數組出來的路徑、路徑裡有空白。
- `cd 子資料夾 && rm 檔案` 寫在同一串時，它會從錯的資料夾去找那個檔，找不到就放行。
- 跳過提交前檢查，它擋 `--no-verify`、`-n`、改 `core.hooksPath`。但 `git merge`、`rebase`、`cherry-pick` 產生的提交本來就不跑 pre-commit。
- **hook 沒跑起來就等於沒有第一道，而且不會有任何提示。** 找不到 node、路徑寫錯、設定檔格式錯，Claude Code 都當成「不擋」。在 Windows 上 `.claude/settings.json` 裡的 `$CLAUDE_PROJECT_DIR` 寫法能不能用，跟你的環境有關。所以安裝後一定要實際試一次。
- `.claude/settings.json` 只檢查裡面還有沒有 `guard.js` 這幾個字。把攔截的工具範圍改小，它不會發現。
- Claude Code 有一個 `disableAllHooks` 設定，打開就會停掉所有 hook，包括第一道。AI 用 Edit、MultiEdit、Write 把它寫進專案的 `.claude/settings.json` 或 `.claude/settings.local.json` 會被擋。用指令改，只認得直接把 `disableAllHooks` 和 `true` 寫在指令裡的明顯寫法，換個寫法就擋不到。hook 一旦被關掉，第一道守不了自己；`check.js` 會在提交前再看這兩個檔，有打開就擋下提交。家目錄的設定、啟動時帶 `--settings` 參數，`check.js` 看不到。

**第二道（提交前檢查）：**

- 只看記號和測試名稱還在不在。行為被改掉、但記號和測試名稱都留著（測試內容被改弱），要靠故意改壞實測才抓得到。
- 登記表只看每一列的編號還在不在。有人把「要保護的行為」那一格的文字改掉，不會被發現。
- `git config core.hooksPath` 要每台電腦自己設；macOS、Linux 還要有執行權限。沒設的話第二道不存在。`check.js` 會提醒，但前提是有人去跑它。
- `check.js` 看的是資料夾裡現在的檔案，不是這次要提交的內容。只提交一部分修改時兩者可能不一樣。

**解鎖：**

- 解鎖紀錄是文字檔，AI 寫得進去。「負責人同意」那一格是不是照實寫，工具不會驗，要靠人看提交紀錄。
- 解鎖沒有期限。忘了把「狀態：解鎖中」改回「狀態：已完成」，那一項就一直開著。

**故意改壞實測：**

- **跑 `mutate.js` 等於執行 `mutations.json` 裡 `test` 欄的每一條指令**，而且 AI 改這個檔不用解鎖。來路不明的清單、別人送來的修改，先看過 `test` 欄再跑。
- 判斷方式是「測試輸出裡有沒有任何一行代表失敗」，不會確認失敗的就是那一項登記的測試。
- 預設認得的失敗開頭是 `✗`、`✖`、`not ok`、`FAIL`。你的測試工具輸出不是這樣，就要改 `testFailLine`，不然每一項都會顯示成「指令失敗了，但看不出是哪個測試抓到的」。
- 跑到一半被強制中斷，檔案會停在改壞的樣子。下次再跑會停下來提醒，用 `node tools/protect/mutate.js --restore` 改回來。但你自己的測試不會知道這件事：實測還在跑、或中斷後還沒改回來時跑測試，結果不準。

**其他：**

- 只接了 Claude Code 的 Edit、MultiEdit、Write、Bash、PowerShell。其他工具、其他 AI 產品要自己接。
- 動手前檢查有跑起來、但自己出錯時（讀不懂傳進來的內容、執行到一半出錯），預設是擋下；`failClosed` 設成 `false` 可以改成放行。設定檔本身壞掉時一律擋下，這個設定管不到，而且 AI 也改不了設定檔，要人手動修。
- 工具自己的程式、提交前檢查的腳本、設定檔，AI 要改內容也會被擋，要先在解鎖紀錄寫一筆 `P-000`。改壞清單、登記表、解鎖紀錄不在此限。
- 沒登記的東西不受保護。清單是越用越完整的。
- 這套做法從 2026 年 10 月 20 日起在一個專案使用，到 12 月約兩個月；這個通用版本是從那裡整理出來的，本身只在附的範例專案上、Windows 環境測過。macOS、Linux 還沒有實測。這個通用版的動手前檢查是用模擬輸入測的，還沒有在真的 Claude Code 對話裡觸發過（原始專案用同樣的 hook 寫法，有實際擋下過）。

## 設定檔

`protect.config.json` 每一項都有預設值，不寫就用預設。常改的：

| 設定 | 預設 | 意思 |
|---|---|---|
| `registry` | `docs/受保護的行為.md` | 登記表的位置 |
| `unlockLog` | `docs/解鎖紀錄.md` | 解鎖紀錄的位置 |
| `markPrefix` | `保護：` | 程式記號的開頭，後面接 `P-001` |
| `unlockingText` | `狀態：解鎖中` | 解鎖紀錄那一列有這幾個字才算正在解鎖 |
| `unlockWord` | `解鎖：` | 提交說明要寫的字 |
| `bigDelete` | `30` | 一次提交裡程式少掉幾行以上，要在提交說明交代 |
| `minRows` | `1` | 登記表少於幾列就當成表被改壞。項目多了以後調高 |
| `selfId` | `P-000` | 工具自己的編號。要修改、搬動或刪掉工具本身，解鎖紀錄要有這一筆 |
| `codeExt` | 見 `lib.js` | 哪些副檔名算程式。不在清單裡的檔案：看不到記號、不算刪除行數 |
| `ignoreDirs` | `docs/`、`node_modules/` | 找記號、算刪除行數時跳過的資料夾 |
| `ignoreFiles` | 常見的 lock 檔 | 自動產生的檔，不算刪除行數 |
| `testFailLine` | `^\s*(✗\|✖\|not ok\|FAIL)` | 故意改壞實測時，測試輸出裡哪種開頭代表有測試失敗 |
| `failClosed` | `true` | 動手前檢查自己出錯時擋下還是放行 |

編號格式固定是 `P-` 加三位數字。

## 相關的公開作品

做這個之前沒有照抄任何一個，但想法相近、值得一起看：

- 擋 AI 刪測試或把測試標成跳過的 hook：[karanb192/claude-code-hooks](https://github.com/karanb192/claude-code-hooks) 的 protect-tests
- 提醒 AI 動手前先弄懂為什麼的 skill：[addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) 的 Chesterton's Fence
- Claude Code 官方的 [hooks 說明](https://code.claude.com/docs/en/hooks-guide)

這套不一樣的地方：保護的單位是「一項一項用白話寫的行為」而不是檔案；拆之前要留下理由、反方意見和負責人的同意；定期用故意改壞證明測試真的守得住。
