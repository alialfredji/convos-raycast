# Convos for Raycast

Search every AI conversation from Raycast, preview it, and press Enter to land back in it, in the app it was started in.

A thin UI over the [convos](https://github.com/alialfredji/convos) CLI (needs convos 0.6+).

## Commands

- **Search AI Sessions**: list grouped by day, filter by tool or by where it opens, preview of the latest exchange. Type a description and the top row asks Claude to find it.
- **Find AI Session with Claude**: type what you remember. Claude searches your sessions and lists the best matches, each with a line on why.
- **New AI Session**: pick a folder, then how to start: a terminal command or the Claude app.
- **Resume Last Conversation**: reopens the newest conversation, no window.

| Key | Action |
|---|---|
| `↵` | Resume where it started |
| `⌘↵` | Resume in the terminal instead |
| `⌥↵` | Open in Claude desktop app (Claude Code sessions) |
| `⌘Y` | Read the full conversation |
| `⌘F` | Search inside conversations (full text) |
| `⌘⇧C` | Copy resume command |
| `⌘⌥C` | Copy session ID |
| `⌘⇧O` | Open folder in VS Code |
| `⌘⇧F` | Show folder in Finder |
| `⌘R` | Reload |
| `⌘J` | Ask Claude to find it |

## Ask Claude

Runs `claude -p` in the background with your normal Claude login. Lean and read-only:
no settings, hooks, MCP or plugins, one tool (Bash), and only `convos search`, `convos list` and `convos show` are allowed.
Nothing is saved as a session. Model: Haiku by default, Sonnet in preferences. Takes about 10 seconds.

## New AI Session

Step 1, the folder: Choose Folder (`⌘O`), New Folder (`⌘N`), pinned folders, then folders of recent sessions (temp and deleted ones dropped).
Type a path that starts with `~` or `/` to see matching folders on disk (`Tab` completes) or to create a new one.
`⌘⇧P` pins, `⌘⇧H` hides, `⌘↵` starts the default launcher right away.

Step 2, how to start: the search bar takes an optional first message, the dropdown (`⌘P`) sets permissions.
The one you used last in that folder is preselected. `⌘D` makes a launcher the default, `⌘E` edits the list.

Launchers live in `launchers.json` in the extension's support folder. `⌘E` on any launcher opens it. It starts as:

```json
[
  { "title": "Claude", "run": "claude", "skipRun": "ccskip", "in": "terminal" },
  { "title": "Claude · IKEA Azure", "run": "icc azure", "alwaysSkips": true, "in": "terminal" },
  { "title": "Code in the Claude App", "in": "desktop-code" }
]
```

- `in`: `terminal` (your Terminal preference), `warp`, `iterm`, `desktop-code`, `desktop-cowork` or `desktop-chat`.
- `skipRun`: the command to use for "Skip all permissions", e.g. an alias. Without it, `--dangerously-skip-permissions` is added.
- `alwaysSkips`: the command already skips permissions (like `icc`). For other modes the extension adds
  `--settings '{"permissions":{"disableBypassPermissionsMode":"disable"}}'`, because `--dangerously-skip-permissions` otherwise beats `--permission-mode`.

Terminal launchers type the command in your own shell, so aliases and functions work.
Claude app launchers use the app's own links (`claude://code/new?folder=…&q=…`, `claude://cowork/new?…`, `claude://claude.ai/new?surface=chat`). They aren't documented, so an app update could change them. Permissions don't apply there.

## Where Enter goes

| Started in | Enter does |
|---|---|
| Terminal (`entrypoint: cli`) | New Warp tab (else iTerm, else Terminal) in the folder, runs the tool's resume command |
| Orca (`entrypoint: orca`) | `orca terminal create --worktree path:<dir> --command …`; falls back to the terminal |
| Claude desktop, Code tab | `claude://code/session_…` (or `claude://resume?session=<id>`) |
| VS Code (`claude-vscode`) | Opens the folder, then `vscode://anthropic.claude-code/open?session=<id>` |
| Script runs (`claude -p`) | Hidden unless "Show script runs" is on |

Warp: each resume rewrites `~/.warp/tab_configs/convos-resume.toml` and opens `warp://tab_config/convos-resume`. That file also shows in Warp's `+` menu.

## Install

```bash
brew install alialfredji/tap/convos   # or: brew upgrade alialfredji/tap/convos (needs 0.6.0+)
git clone git@github.com:alialfredji/convos-raycast.git ~/dev/projects/convos-raycast
cd ~/dev/projects/convos-raycast
npm install && npm run install:local
```

## Develop

```bash
cd ~/dev/projects/convos-raycast
npm install
npm test               # unit tests + convos calls under env -i (Raycast's empty environment)
npm run lint
npm run install:local  # build into Raycast
npm run dev            # hot reload while editing
```

Icon: `swift scripts/make-icon.swift assets/icon.png`.

Plan and mockup: `docs/PLAN.md`, `docs/mockup/index.html`.
