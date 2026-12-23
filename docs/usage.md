# Usage details

## Keyboard shortcuts in Search AI Sessions

| Key   | Action                                            |
| ----- | ------------------------------------------------- |
| `↵`   | Resume where it started                           |
| `⌘↵`  | Resume in the terminal instead                    |
| `⌥↵`  | Open in Claude desktop app (Claude Code sessions) |
| `⌘Y`  | Read the full conversation                        |
| `⌘F`  | Search inside conversations (full text)           |
| `⌘⇧C` | Copy resume command                               |
| `⌘⌥C` | Copy session ID                                   |
| `⌘⇧O` | Open folder in VS Code                            |
| `⌘⇧F` | Show folder in Finder                             |
| `⌘R`  | Reload                                            |
| `⌘J`  | Ask Claude to find it                             |

## Ask Claude

Runs `claude -p` in the background with your normal Claude login. Lean and read-only:
no settings, hooks, MCP or plugins, one tool (Bash), and only `convos search`, `convos list` and `convos show` are allowed.
Nothing is saved as a session. Model: Haiku by default, Sonnet in preferences. Takes about 10 seconds.

## New AI Session

Step 1, the folder: Choose Folder (`⌘O`), New Folder (`⌘N`), pinned folders, then folders of recent sessions (temp and deleted ones dropped).
Type a path that starts with `~` or `/` to see matching folders on disk (`Tab` completes) or to create a new one.
`⌘⇧P` pins, `⌘⇧H` hides, `⌘↵` starts right away with the launcher you used last in that folder.

Step 2, what to start. A new workspace is a separate folder with its own branch, so sessions never touch each other's files.

| Row                   | What happens                                                                     |
| --------------------- | -------------------------------------------------------------------------------- |
| New Workspace         | New branch from the default branch. Type a name, or get one like `home-23-dec-1` |
| Work Directly on main | The folder itself. Not isolated                                                  |
| Pull Requests         | A workspace on the pull request's own branch                                     |
| Issues                | A new workspace linked to the issue                                              |
| Branches              | A workspace on that existing branch                                              |

If a pull request, issue or branch already has a workspace, that one opens.
The folder itself comes first for launchers that open in a terminal, in a subfolder, in a workspace you go back to, and without git.

| Key  | Action                                                                  |
| ---- | ----------------------------------------------------------------------- |
| `↵`  | Start where the launcher opens                                          |
| `⌘P` | Pick another launcher. The one used last in that folder is picked       |
| `⌘M` | Write a first message or change the permissions, then start             |
| `⌥↵` | Start in Claude Code in the cloud                                       |
| `⌘T` | Start in the terminal, or in Orca when the launcher opens in a terminal |
| `⌘S` | Save as Quick Start                                                     |
| `⌘O` | Open the pull request or issue on GitHub                                |

- **First message:** none, except for pull requests and issues. There Claude reads it, says what it is about and asks what you need
  before it changes anything. Turn that off with "Read it first and ask me" in the preferences.
- **Public repos:** anyone can write there, so a session that reads an issue or pull request starts in plan mode, whatever
  permissions you picked. A pull request from a fork is a stranger's code, so it only opens in the cloud.
- **Base:** the newest default branch on origin, or your local one when it has commits you haven't pushed. Uncommitted files stay behind.
- **Orca:** projects are added to Orca the first time. Workspaces are always made through Orca's CLI, also for the terminal.
- **Cloud:** opens claude.ai/code with the repo and message filled in. You press send. It only sees what is on GitHub.
- **Pull requests and issues** need the `gh` CLI, logged in.

### Launchers

Where a launcher opens is part of the launcher. Change it with `⌘K`, Always Open In, or in `launchers.json` (`⌘E`) in the
extension's support folder. `⌘D` makes one the default. Entries look like this:

```json
[
  { "title": "Claude", "run": "claude", "skipRun": "ccskip", "in": "orca" },
  { "title": "Code in the Claude App", "in": "desktop-code" }
]
```

- `in`: `orca` (your terminal, if Orca isn't installed), `terminal` (your Terminal preference), `warp`, `iterm`, `cloud`, `desktop-code`, `desktop-cowork` or `desktop-chat`.
- `skipRun`: the command to use for "Skip all permissions", e.g. an alias. Without it, `--dangerously-skip-permissions` is added.
- `alwaysSkips`: the command already skips permissions (like a wrapper alias). For other modes the extension adds
  `--settings '{"permissions":{"disableBypassPermissionsMode":"disable"}}'`, because `--dangerously-skip-permissions` otherwise beats `--permission-mode`.

Terminal launchers type the command in your own shell, so aliases and functions work.
Claude app launchers use the app's own links (`claude://code/new?folder=…&q=…`, `claude://cowork/new?…`, `claude://claude.ai/new?surface=chat`). They aren't documented, so an app update could change them. Permissions don't apply there.

## Quick Starts

A Quick Start is a folder, a launcher and permissions saved under one name. Launching one skips every step.

- Ships with one: **New Home Session** (`~/dev/home`, Claude, skip permissions). Edit or delete it like any other.
- Make one: in New AI Session, pick folder and launcher, then `⌘S` Save as Quick Start. Or `⌘N` in Quick Starts.
- Put it in Raycast's root search: Quick Starts, `⌘⇧A` Add to Raycast. Set an alias (`home`) and a hotkey in that sheet.
- Edit (`⌘E`), duplicate (`⌘D`), reorder, delete (`⌃X`). Edits keep the id, so the quicklink and hotkey keep working.
- Deleting a Quick Start can't remove its quicklink (Raycast has no API for that). Using a stale one says so; delete it in Raycast.
- A missing folder shows "Create Folder and Start".
- Open In: Orca, the terminal or the cloud. Start From: a new workspace each time, the folder itself, or the list to pick from.
- Issues From: for tickets kept in another repo, e.g. `me/tickets label:app`.

Saved in `quickstarts.json` in the extension's support folder, next to `launchers.json`. The quicklink opens
`raycast://extensions/alialfredji/convos/new-session?launchContext={"quickStart":"<id>"}`.

## Where Enter goes

| Started in                   | Enter does                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| Terminal (`entrypoint: cli`) | New Warp tab (else iTerm, else Terminal) in the folder, runs the tool's resume command |
| Orca (`entrypoint: orca`)    | `orca terminal create --worktree path:<dir> --command …`; falls back to the terminal   |
| Claude desktop, Code tab     | `claude://code/session_…` (or `claude://resume?session=<id>`)                          |
| VS Code (`claude-vscode`)    | Opens the folder, then `vscode://anthropic.claude-code/open?session=<id>`              |
| Script runs (`claude -p`)    | Hidden unless "Show script runs" is on                                                 |

Warp: each resume rewrites `~/.warp/tab_configs/convos-resume.toml` and opens `warp://tab_config/convos-resume`. That file also shows in Warp's `+` menu.
