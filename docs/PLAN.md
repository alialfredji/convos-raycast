# Convos for Raycast: plan

Status: Phase 1 built and installed 9 Dec 2026, plus ⌘F full-text search and ⌘Y full view. convos 0.6.0 released to Homebrew the same day (fixes "database is locked" when Raycast runs several calls at once). Not built yet: terminal-recording hook, claude.ai chats (skipped).
Mockup: `docs/mockup/index.html` (also published as a private Claude artifact).

## Goal

Search every AI conversation from Raycast.
See a preview of the last messages.
Press Enter and land back in the session, in the app it was started in.

## What you get

One Raycast command: **Search Conversations**.

- Type to filter by title, folder, tool and first prompt. Instant.
- `⌘F` switches to **search inside** (full text of every transcript).
- Right pane: title, last 3 to 4 messages, folder, tool, where it opens, times, message count.
- Dropdown: All / Claude Code / Claude Desktop / Orca / Cursor / OpenCode / omp / Copilot.
- Sections: Today, Yesterday, This Week, Older.
- `↵` resumes where it started. `⌘K` shows all actions.

Actions (`⌘K`):

| Action | Key |
|---|---|
| Resume where it started | `↵` |
| Resume in terminal instead | `⌘↵` |
| Open in Claude desktop app (Claude Code sessions) | `⌥↵` |
| Read full conversation | `⌘Y` |
| Copy resume command | `⌘⇧C` |
| Copy session ID | `⌘⌥C` |
| Open folder in VS Code | `⌘⇧O` |
| Show folder in Finder | `⌘⇧F` |

Second small command: **Resume Last Conversation** (no window, resumes the newest one).

## Where Enter takes you

Found by reading your machine on 9 Dec. Claude Code writes an `entrypoint` into every session file.

| Started in | How we know | Enter does |
|---|---|---|
| Claude Code in a terminal | `entrypoint: cli` (190 sessions) | Opens your terminal in the folder and runs `claude --resume <id>` |
| Orca | `entrypoint: orca` (97) | Opens it in Orca with `orca terminal create`, falls back to terminal |
| Claude desktop app, Code tab | listed in `~/Library/Application Support/Claude/claude-code-sessions/**/local_*.json` | Opens `claude://code/<local id>`; fallback `claude://resume?session=<id>` |
| VS Code (Claude extension) | `entrypoint: claude-vscode` | `code <folder>` then `vscode://anthropic.claude-code/open?session=<id>` |
| Cursor | convos `cursor` source | Opens Cursor at the folder (Cursor has no resume link) |
| OpenCode, omp, Copilot CLI | convos sources | Terminal with that tool's resume command |
| Scripts and evals (`claude -p`) | `entrypoint: sdk-cli` outside the desktop app (1,018 sessions, mostly `/tmp/ipexeval` and Ask Claude) | Hidden by default. Toggle in preferences |

Which terminal: today we can't tell Warp from Ghostty from a session file.
Phase 2 adds a tiny Claude Code `SessionStart` hook that saves the terminal app (`__CFBundleIdentifier`, `TERM_PROGRAM`) per session.
After that, Enter reopens in the exact app. Before that, a preference picks the terminal.

## Claude desktop chats (claude.ai)

- **Code tab sessions: yes.** They are normal Claude Code sessions on disk. Full search, preview and open.
- **Regular chats: not in v1.** They live on Anthropic's servers. The app only caches a few recent ones, compressed.
- Option for later: read the chat list through the desktop app's login (one Keychain prompt). It uses a private API, so it can break any day. Open with `claude://claude.ai/chat/<id>`.

## How it's built

```
Raycast extension (TypeScript, React, @raycast/api)
   │  runs
   ▼
convos CLI  (/opt/homebrew/bin/convos, already indexes 1,804 sessions in 0.05 s cached)
   │  reads
   ▼
~/.claude/projects, Claude desktop session files, OpenCode db, omp, Cursor, Copilot, Codex
```

One engine. The extension is a thin UI over `convos`.
So the terminal picker and Raycast always agree.

Small additions to convos (same repo, `~/dev/projects/convos`):

1. `origin` field on every session: `terminal | orca | desktop | vscode | cursor | automation`, plus desktop local id.
2. `convos search <text> --json`: full-text search, reusing `search.ts` (today only in the fzf picker).
3. `convos show <id> --json --tail 4`: just the last messages, for a fast preview.
4. Hide automation sessions by default (`--all` shows them).

Extension lives in a new repo: `~/dev/projects/convos-raycast` (private GitHub `alialfredji/convos-raycast`).
Same setup as Ask Claude: `npm run dev`, `npm run install:local`.

## Build steps

### Phase 1: search, preview, resume (the core)
- [ ] convos: `origin` field + automation filter + `--tail` preview, with tests.
- [ ] Extension scaffold, preferences (terminal app, convos path, show automation).
- [ ] List with sections, tool dropdown, preview pane.
- [ ] Enter resumes by origin: terminal, Orca, desktop app, VS Code, Cursor.
- [ ] Copy command, copy id, open folder actions.

### Phase 2: search inside + exact terminal
- [ ] `convos search --json` and `⌘F` mode in Raycast.
- [ ] Full conversation view (`⌘Y`).
- [ ] SessionStart hook that records the terminal app. Enter uses it.
- [ ] Resume Last Conversation command.

### Phase 3 (only if you want it): claude.ai chats
- [ ] Read chat list through the desktop app login. Open in the desktop app.

## How I'll test

- Unit tests in convos for origin detection and search (`bun test`).
- Run the extension's CLI calls under `env -i` to copy Raycast's empty environment (no PATH, no USER). This bit Ask Claude before.
- Open it in the real Raycast, click through each origin, and take screenshots with `orca computer`.
- Resume one real session per origin and confirm it lands in the right app and folder.

## Risks

- Raycast runs with no PATH. Use the absolute convos path, set in preferences.
- Warp can't run a command from a link. Use a Warp launch config file or AppleScript. Ghostty, iTerm and Terminal are easier.
- Desktop app links (`claude://code/...`, `claude://resume`) are not documented. They work in app 18.57950 today. If they change, fall back to the terminal.
- Resuming a session that is still open in another window gives two copies. Show "active in the last 5 min" so you can see it first.

## Decide before I build

1. Default terminal: Warp, Ghostty, cmux or iTerm? (This chat runs in Warp.)
2. claude.ai chats: skip for now (my pick) or try Phase 3?
3. Hide scripts and evals by default? (My pick: yes.)
