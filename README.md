# Convos for Raycast

Search every AI conversation from Raycast, preview it, and press Enter to land back in it, in the app it was started in.

- For people who use several AI coding tools (Claude Code, Cursor, Copilot and others) and lose track of old sessions.
- A thin UI over the [convos](https://github.com/alialfredji/convos) CLI (needs convos 0.6+).
- macOS and Raycast only.

## Quick start

```bash
brew install alialfredji/tap/convos   # or: brew upgrade alialfredji/tap/convos (needs 0.6.0+)
git clone https://github.com/alialfredji/convos-raycast.git
cd convos-raycast
npm install && npm run install:local
```

Then open Raycast and run **Search AI Sessions**.

## Usage

- **Search AI Sessions**: list grouped by day, filter by tool or by where it opens, preview of the latest exchange. Type a description and the top row asks Claude to find it.
- **Find AI Session with Claude**: type what you remember. Claude searches your sessions and lists the best matches, each with a line on why.
- **New AI Session**: pick a folder, then how to start: a terminal command or the Claude app.
- **Start Work**: start a session in its own workspace, from scratch or from a pull request, issue or branch. Opens in [Orca](https://github.com/stablyai/orca), your terminal or Claude Code in the cloud.
- **Quick Starts**: a saved folder and way to start, launched in one step. Each one can get its own alias and hotkey.
- **Resume Last Conversation**: reopens the newest conversation, no window.

Main keys in search:

| Key  | Action                         |
| ---- | ------------------------------ |
| `↵`  | Resume where it started        |
| `⌘↵` | Resume in the terminal instead |
| `⌘Y` | Read the full conversation     |
| `⌘J` | Ask Claude to find it          |

## How it works

The extension calls the `convos` CLI to list and search sessions.
Enter opens the session in the tool it came from: terminal, Orca, Claude desktop or VS Code.
Ask Claude runs `claude -p` in a read-only mode with your normal Claude login.

## Docs

- [Usage details](docs/usage.md): all shortcuts, Ask Claude, New AI Session launchers, Quick Starts, where Enter goes.
- [Development](docs/development.md): tests, lint, local build.
- [Plan](docs/PLAN.md)
