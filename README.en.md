# protected-behaviors

A small kit for projects where an AI agent writes most of the code. You register the behaviors you have confirmed are right. When the agent later tries to remove one, it is stopped until the owner agrees.

> Status: first release, tested on Windows only. A personal project shared as is, with no promise of ongoing maintenance. License: [MIT](LICENSE). The tool's messages and the document templates are in Traditional Chinese.

## The problem

While fixing A, an agent quietly changes B. B was a bug a user reported three weeks ago and you confirmed fixed. The tests stay green because the agent edited the test too, or because B never had one. Writing "don't break things" in a rules file does not prevent this.

## How it works

Chesterton's fence: do not remove a fence until you know why it was put there.

1. **Registry** (`docs/受保護的行為.md`). One row per behavior, written in plain language. Each row is tied to a marker comment in the code (`保護：P-001`) and to a test that fails when the behavior is removed.
2. **Pre-action guard** (`tools/protect/guard.js`). A Claude Code PreToolUse hook. It compares the file before and after the proposed edit and blocks the action if a marker, a registered test, or a registry row would disappear. It also blocks deleting marked files and skipping the commit hooks.
3. **Commit checks** (`.githooks/`, `check.js`, `diffcheck.js`). A second line for when the guard is bypassed. A missing marker or test requires `解鎖：P-xxx` in the commit message and a matching open entry in the unlock log. A commit that removes 30 or more lines of code in total (a changed line counts as one removed) requires a list of what was deleted and why.
4. **Unlock log** (`docs/解鎖紀錄.md`). To remove a protection you first record why it was added, why it is no longer needed, whether there is an alternative, a dissenting opinion from a second AI, and the owner's approval in their own words.
5. **Mutation check** (`tools/protect/mutate.js`). Breaks each protected piece of code on purpose, runs the test command you list for it, and checks that something fails. Run it monthly.
6. **Deletion report** (`tools/protect/deletions.js`). Lists recent deletions, with anything touching a protection first.

Moving a piece of code is not an unlock: add the marker at the new location, update the registry, then remove the old one. Renaming or moving a whole marked file with `mv` or `git mv` is blocked by the guard; create the new file, update the registry, then delete the old one.

## Install

Requires Node.js 18+, git, and Claude Code. No dependencies.

1. Copy `tools/protect/`, `.githooks/`, `protect.config.json`, and the three files in `docs/` into your project. Also merge `.gitignore` (`.mutate-running` holds the full source of the file being broken, so do not commit it) and `.gitattributes` (keeps the hook scripts on LF line endings; with CRLF on Windows they may not run).
2. Merge the `hooks` block and `"disableAllHooks": false` from `.claude/settings.json` into your project's settings. The explicit `false` overrides a `true` in your user settings.
3. Run `git config core.hooksPath .githooks` once per clone. On macOS and Linux also run `chmod +x .githooks/*`, or git silently skips the hooks.
4. Replace the examples (a fictional lending library) in the registry, the unlock log, and `tools/protect/mutations.json`. Keep at least one registry row.
5. If your language's file extension is not in the default `codeExt` list in `lib.js`, add it in `protect.config.json`.
6. Run `node tools/protect/test-guard.js` (tests the kit itself in a temp folder) and `node tools/protect/check.js` (checks your project).
7. Try it for real: ask the agent to delete a marked line and confirm it is blocked. If it is not, the hook is not running.

The kit must sit at the top level of the git repository.

## Known limits

This stops accidents. It does not stop a determined agent. Each of the three lines has holes; they are meant to be used together, with a person looking now and then. The Chinese README has the full list. The main ones:

- The guard only compares content for Edit, MultiEdit and Write. Shell commands that change file content are not inspected at all: `sed -i`, redirection, `cp` over a file, a script the agent wrote.
- Deletion is recognized only for `rm`, `mv`, `del`, `Remove-Item`, `git rm` and a few aliases at the start of a command segment. Globs, `find -delete`, `xargs rm`, `bash -c`, `git clean`, variables in paths, and paths with spaces are not understood. `cd dir && rm file` in one command resolves the path from the wrong folder.
- If the hook does not start (node missing, wrong path, broken settings file), Claude Code treats that as "allow" and says nothing. Whether `$CLAUDE_PROJECT_DIR` expands on Windows depends on your setup. Test it after installing.
- Claude Code's `disableAllHooks` setting turns the guard off. Setting it through Edit, MultiEdit or Write in the project's `.claude/settings.json` or `.claude/settings.local.json` is blocked. In shell commands only the obvious form, with `disableAllHooks` and `true` written out, is recognized. Once hooks are off the guard cannot protect itself, so `check.js` reads both files again before each commit and rejects the commit if either turns hooks off. It cannot see your user settings or the `--settings` flag.
- **Running `mutate.js` executes every command in the `test` field of `mutations.json`**, and the agent can edit that file without unlocking. Read the list before running one you did not write, especially in outside contributions.
- Commits created by `git merge`, `rebase` and `cherry-pick` do not run pre-commit.
- The commit checks only confirm that markers and test names still exist. A test weakened in place is caught only by the mutation check, and the mutation check only looks for any failing line in the test output, not the specific registered test.
- The unlock log is a text file the agent can write to. Nothing verifies that the owner's approval is real, and an unlock never expires on its own.
- Editing the kit's own code, hook scripts or config is blocked until `P-000` is unlocked. If the config file is broken, a person has to fix it by hand.
- The approach has been used in one project since October 20, 2026, about two months. This generalized version has only been tested on the bundled example, on Windows. Its guard has been tested with simulated hook input, not yet inside a live Claude Code session (the original project uses the same hook wiring and has blocked real actions).
- If the mutation check is killed midway, the file stays broken. The next run stops and tells you to run `node tools/protect/mutate.js --restore`.

## Related work

- [karanb192/claude-code-hooks](https://github.com/karanb192/claude-code-hooks) (protect-tests): blocks deleting or skipping tests.
- [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (Chesterton's Fence): a skill that prompts the agent to understand before changing.
- [Claude Code hooks guide](https://code.claude.com/docs/en/hooks-guide).
