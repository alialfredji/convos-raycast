# Convos for Raycast

Search every AI conversation from Raycast, preview it, and press Enter to land back in it, in the app it was started in.

A thin UI over the [convos](https://github.com/alialfredji/convos) CLI (needs convos 0.6+).

## Commands

- **Search Conversations**: list grouped by day, filter by tool or by where it opens, preview of the latest exchange.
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
