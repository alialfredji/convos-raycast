import { Action, ActionPanel, Color, Form, Icon, Keyboard, List, Toast, showHUD, showToast } from "@raycast/api";
import { showFailureToast, useCachedPromise } from "@raycast/utils";
import { basename } from "node:path";
import { useMemo, useState } from "react";
import { shellQuote, terminalLabel } from "../lib/format";
import { startSession, startWork } from "../lib/launch";
import {
  PERMISSIONS,
  buildCommand,
  desktopLink,
  isDesktop,
  isPermissionMode,
  launcherPlace,
  terminalFor,
  type Launcher,
  type PermissionMode,
} from "../lib/launchers";
import { findWorkspace, orcaBin } from "../lib/orca";
import { prefs } from "../lib/prefs";
import type { QuickStart } from "../lib/quickstarts";
import {
  branchAt,
  cloudOnly,
  isAgentWorktree,
  issueSource,
  listBranches,
  listIssues,
  listPrs,
  nameSlug,
  repoInfo,
  startsInFolder,
  takenNames,
  workspaceName,
  type Place,
  type WorkItem,
} from "../lib/work";
import { QuickStartForm, fullPath, short, useQuickStarts } from "./quick-start-form";
import { editLaunchers, useLaunchers } from "./use-launchers";

// A Quick Start can have its own place. Otherwise the launcher decides.
export function placeOf(l: Launcher, q?: QuickStart): Place {
  const place = q?.place ?? launcherPlace(l);
  return place === "orca" && !orcaBin() ? "terminal" : place;
}

export const placeName = (place: Place, l: Launcher): string =>
  place === "orca" ? "Orca" : place === "cloud" ? "the Cloud" : terminalLabel(terminalFor(l, prefs().terminal));

interface Target {
  dir: string;
  place: Place;
  mode: PermissionMode;
  message?: string;
  readFirst?: boolean;
}

// Making a workspace takes seconds. A second Enter in that time must not make another one.
let launching = false;

// False when it didn't start.
export async function launchWork(item: WorkItem, launcher: Launcher, to: Target): Promise<boolean> {
  if (launching) return true;
  launching = true;
  try {
    return await launchOnce(item, launcher, to);
  } finally {
    launching = false;
  }
}

async function launchOnce(item: WorkItem, launcher: Launcher, to: Target): Promise<boolean> {
  const { terminal, readFirst } = prefs();
  const message = to.message ?? "";
  const toast = await showToast({ style: Toast.Style.Animated, title: "Starting…" });
  try {
    const r = isDesktop(launcher)
      ? await startSession(launcher, to.dir, to.mode, message, terminal)
      : await startWork({ readFirst, ...to, item, launcher, message, terminal });
    await toast.hide();
    await showHUD(r.message); // also closes Raycast
    return true;
  } catch (e) {
    await toast.hide();
    await showFailureToast(e, { title: "Couldn't start" });
    return false;
  }
}

// Starts what Enter would start on the list, without showing it.
export async function launchNow(launcher: Launcher, to: Target, opens?: "workspace" | "folder"): Promise<boolean> {
  const repo = opens === "folder" || isDesktop(launcher) ? undefined : await repoInfo(to.dir);
  const folder = opens === "workspace" ? !repo : startsInFolder(to.dir, repo, to.place);
  return launchWork({ kind: folder ? "folder" : "new" }, launcher, to);
}

function OptionsForm(props: {
  title: string;
  message?: string;
  mode: PermissionMode;
  onStart: (message: string, mode: PermissionMode) => Promise<boolean>;
}) {
  return (
    <Form
      navigationTitle={props.title}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Start"
            icon={Icon.Play}
            onSubmit={(v: { message: string; mode: string }) =>
              props.onStart(v.message, isPermissionMode(v.mode) ? v.mode : props.mode)
            }
          />
        </ActionPanel>
      }
    >
      <Form.TextArea id="message" title="First Message" placeholder="What should it do?" defaultValue={props.message} />
      <Form.Dropdown
        id="mode"
        title="Permissions"
        defaultValue={props.mode}
        info="The Claude app has its own setting, so this doesn't apply there."
      >
        {PERMISSIONS.map((p) => (
          <Form.Dropdown.Item key={p.value} value={p.value} title={p.title} />
        ))}
      </Form.Dropdown>
    </Form>
  );
}

interface Row {
  key: string;
  item: WorkItem;
  title: string;
  subtitle?: string;
  icon: List.Item.Props["icon"];
  accessories?: List.Item.Accessory[];
  url?: string;
}

// What to start in a folder. With a Quick Start its launcher, place and message count.
export function StartWork(props: { dir: string; quickStart?: QuickStart }) {
  const { dir, quickStart } = props;
  const Q = useQuickStarts();
  const L = useLaunchers();
  const { terminal, readFirst, defaultPermission } = prefs();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState("");
  // A folder you saved keeps its permissions and issues here too.
  const q =
    Q.quickStarts.find((x) => x.id === quickStart?.id) ??
    quickStart ??
    Q.quickStarts.find((x) => fullPath(x.folder) === dir);
  const byId = (id?: string) => L.launchers.find((l) => l.id === id);
  const launcher =
    byId(picked) ??
    (quickStart ? byId(quickStart.launcher) : (L.lastFor(dir) ?? byId(q?.launcher))) ??
    L.defaultLauncher;
  const place = placeOf(launcher, quickStart && launcher.id === quickStart.launcher ? q : undefined);
  const mode = q?.permission ?? defaultPermission;
  const desktop = isDesktop(launcher);

  const repo = useCachedPromise(repoInfo, [dir]);
  const github = repo.data?.github;
  const src = issueSource(q?.issues, github);
  const failed = (title: string) => ({ failureToastOptions: { title } });
  const prs = useCachedPromise(listPrs, [github ?? ""], {
    execute: !!github,
    ...failed("Couldn't load pull requests"),
  });
  const issues = useCachedPromise(
    (repo: string, labels: string) => listIssues({ repo, labels: labels ? labels.split("\n") : [] }),
    [src?.repo ?? "", src?.labels.join("\n") ?? ""],
    { execute: !!src, ...failed("Couldn't load issues") },
  );
  const branches = useCachedPromise(listBranches, [repo.data?.root ?? "", [repo.data?.defaultBranch ?? "main"]], {
    execute: !!repo.data,
  });

  const sections = useMemo(() => {
    const r = repo.data;
    const t = text.trim().toLowerCase();
    const hit = (...s: (string | number)[]) => !t || t.split(/\s+/).every((w) => s.join(" ").toLowerCase().includes(w));
    const open = (item: WorkItem) => {
      const w = r && !cloudOnly(item) && findWorkspace(item, r);
      return w ? [{ tag: w.main ? "Open in the Main Folder" : "Has a Workspace" }] : [];
    };
    const taken = r
      ? takenNames(
          r.worktrees,
          (branches.data ?? []).map((b) => b.branch),
        )
      : [];
    const typed = nameSlug(text);

    const fresh: Row[] = r
      ? [
          {
            key: "new",
            item: { kind: "new", name: typed || undefined },
            title: typed ? `New Workspace "${typed}"` : "New Workspace",
            subtitle: typed ? undefined : workspaceName({ kind: "new" }, r.root, taken),
            icon: { source: Icon.PlusCircle, tintColor: Color.Green },
            accessories: r.changed
              ? [
                  {
                    text: `${r.changed} uncommitted stay behind`,
                    tooltip: `A new workspace starts from the committed ${r.defaultBranch}. Uncommitted files stay in ${short(r.root)}.`,
                  },
                ]
              : [],
          },
        ]
      : [];
    const branch = r && branchAt(dir, r);
    const here: Row[] =
      desktop || hit("open here folder", basename(dir), branch ?? "")
        ? [
            {
              key: "folder",
              item: { kind: "folder" },
              title: desktop ? launcher.title : branch ? `Work Directly on ${branch}` : "Work in the Folder",
              subtitle: desktop ? undefined : "Not isolated",
              icon: Icon.Folder,
            },
          ]
        : [];
    // The Claude app opens a folder. It has no link for a workspace, pull request or branch.
    if (desktop) return [{ title: "Start", rows: here }];
    const prRows = (prs.data ?? []).filter((p) => hit("#" + p.number, p.title, p.branch));
    const issueRows = (issues.data ?? []).filter((i) => hit("#" + i.number, i.title));
    const prBranches = new Set((prs.data ?? []).filter((p) => !p.fork).map((p) => p.branch));
    const agents = new Set((r?.worktrees ?? []).filter(isAgentWorktree).map((w) => w.branch));
    const branchRows = (branches.data ?? []).filter(
      (b) => !prBranches.has(b.branch) && !agents.has(b.branch) && hit(b.branch),
    );
    const work: { title: string; rows: Row[] }[] = [
      {
        title: "Pull Requests",
        rows: prRows.map((p) => ({
          key: `pr-${p.number}`,
          item: p,
          title: p.title,
          subtitle: p.branch,
          url: p.url,
          icon: { source: Icon.CodeBlock, tintColor: p.draft ? Color.SecondaryText : Color.Green },
          accessories: [
            ...open(p),
            ...(p.fork ? [{ tag: "Fork, Cloud Only" }] : []),
            ...(p.draft ? [{ tag: "Draft" }] : []),
            { text: `#${p.number}` },
          ],
        })),
      },
      {
        title: "Issues",
        rows: issueRows.map((i) => ({
          key: `issue-${i.number}`,
          item: i,
          title: i.title,
          url: i.url,
          icon: { source: Icon.CircleProgress, tintColor: Color.Blue },
          accessories: [...open(i), { text: `#${i.number}` }],
        })),
      },
      {
        title: "Branches",
        rows: branchRows.slice(0, t ? 50 : 15).map((b) => ({
          key: `branch-${b.branch}`,
          item: b,
          title: b.branch,
          icon: Icon.Switch,
          accessories: open(b),
        })),
      },
    ];
    const start = { title: "Start", rows: startsInFolder(dir, r, place) ? [...here, ...fresh] : [...fresh, ...here] };
    // While typing, matches come first. A name that matches nothing leaves only the new workspace.
    return t ? [...work, start] : [start, ...work];
  }, [repo.data, prs.data, issues.data, branches.data, text, dir, launcher, place]);

  // Raycast keeps the row it selected first, also when a better one appears above it. So wait
  // for the repo before showing rows, and point at the top row when the search changes.
  const ready = !L.isLoading && (!repo.isLoading || repo.data !== undefined);
  const firstRow = ready ? sections.flatMap((s) => s.rows)[0]?.key : undefined;

  // The menu says where each launcher opens.
  const groups: { title: string; items: Launcher[] }[] = [];
  for (const l of L.launchers) {
    const title = isDesktop(l) ? "Claude App" : `Opens in ${placeName(placeOf(l), l)}`;
    const g = groups.find((g) => g.title === title) ?? groups[groups.push({ title, items: [] }) - 1];
    g.items.push(l);
  }

  const alwaysOpenIn = async (p: Place) => {
    try {
      L.setPlace(launcher, p);
      const name = p === "terminal" ? terminalLabel(terminal) : placeName(p, launcher);
      await showToast({ title: `${launcher.title} now opens in ${name}` });
    } catch (e) {
      await showFailureToast(e, { title: "Couldn't change launchers.json" });
    }
  };

  const actionsFor = (row: Row) => {
    const start = async (opts: Partial<Target> = {}) => {
      await L.remember(launcher, dir);
      return launchWork(row.item, launcher, { dir, place, mode, message: quickStart?.message, ...opts });
    };
    const fork = cloudOnly(row.item);
    const reads = row.item.kind === "pr" || row.item.kind === "issue";
    const local = !fork && !desktop;
    const to = desktop ? "the Claude App" : placeName(fork ? "cloud" : place, launcher);
    return (
      <ActionPanel title={row.title}>
        <ActionPanel.Section>
          <Action title={`Start in ${to}`} icon={Icon.Play} onAction={() => start()} />
          <Action.Push
            title="Start with a Message or Permissions…"
            icon={Icon.Message}
            shortcut={{ modifiers: ["cmd"], key: "m" }}
            target={
              <OptionsForm
                title={row.title}
                message={quickStart?.message}
                mode={mode}
                onStart={(message, mode) => start({ message, mode })}
              />
            }
          />
          {local && place !== "cloud" && github && (
            <Action
              title="Start in the Cloud"
              icon={Icon.Cloud}
              shortcut={{ modifiers: ["opt"], key: "return" }}
              onAction={() => start({ place: "cloud" })}
            />
          )}
          {local && place !== "orca" && orcaBin() && (
            <Action
              title="Start in Orca"
              icon={Icon.AppWindow}
              shortcut={place === "terminal" ? { modifiers: ["cmd"], key: "t" } : undefined}
              onAction={() => start({ place: "orca" })}
            />
          )}
          {local && place !== "terminal" && (
            <Action
              title={`Start in ${placeName("terminal", launcher)}`}
              icon={Icon.Terminal}
              shortcut={{ modifiers: ["cmd"], key: "t" }}
              onAction={() => start({ place: "terminal" })}
            />
          )}
          {reads && readFirst && (
            <Action
              title="Start Without a First Message"
              icon={Icon.SpeechBubble}
              onAction={() => start({ readFirst: false, message: "" })}
            />
          )}
        </ActionPanel.Section>
        <ActionPanel.Section title={launcher.title}>
          {!desktop && (
            <ActionPanel.Submenu title="Always Open In" icon={Icon.Pin}>
              {(["orca", "terminal", "cloud"] as const).map((p) => (
                <Action
                  key={p}
                  title={p === "terminal" ? terminalLabel(terminal) : placeName(p, launcher)}
                  icon={launcherPlace(launcher) === p ? Icon.Checkmark : undefined}
                  onAction={() => alwaysOpenIn(p)}
                />
              ))}
            </ActionPanel.Submenu>
          )}
          {launcher.id !== L.defaultLauncher?.id && (
            <Action
              title="Make This the Default Launcher"
              icon={Icon.Star}
              shortcut={{ modifiers: ["cmd"], key: "d" }}
              onAction={async () => {
                await L.setDefault(launcher);
                await showToast({ title: `${launcher.title} is now the default` });
              }}
            />
          )}
          <Action
            title="Edit Launchers…"
            icon={Icon.Pencil}
            shortcut={Keyboard.Shortcut.Common.Edit}
            onAction={editLaunchers}
          />
        </ActionPanel.Section>
        <ActionPanel.Section>
          {row.url && <Action.OpenInBrowser url={row.url} shortcut={Keyboard.Shortcut.Common.Open} />}
          <Action.Push
            title="Save as Quick Start…"
            icon={Icon.Rocket}
            shortcut={Keyboard.Shortcut.Common.Save}
            target={
              <QuickStartForm
                initial={{
                  title: `New ${basename(dir)} Session`,
                  folder: dir,
                  launcher: launcher.id,
                  permission: desktop ? undefined : mode,
                  issues: q?.issues,
                }}
                onSaved={Q.reload}
              />
            }
          />
          {q && (
            <Action.Push
              title="Edit Its Quick Start"
              icon={Icon.Pencil}
              target={<QuickStartForm initial={q} editId={q.id} onSaved={Q.reload} />}
            />
          )}
          {row.item.kind === "folder" && (
            <Action.CopyToClipboard
              title={desktop ? "Copy Link" : "Copy Command"}
              content={
                desktop ? desktopLink(launcher, dir) : `cd ${shellQuote(dir)} && ${buildCommand(launcher, mode)}`
              }
              shortcut={Keyboard.Shortcut.Common.Copy}
            />
          )}
          <Action
            title="Reload"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={() => {
              L.reload();
              repo.revalidate();
              prs.revalidate();
              issues.revalidate();
              branches.revalidate();
            }}
          />
        </ActionPanel.Section>
      </ActionPanel>
    );
  };

  return (
    <List
      isLoading={L.isLoading || repo.isLoading || prs.isLoading || issues.isLoading || branches.isLoading}
      filtering={false}
      selectedItemId={firstRow}
      searchText={text}
      onSearchTextChange={setText}
      navigationTitle={`${quickStart?.title ?? "New AI Session"}: ${short(dir)}`}
      searchBarPlaceholder="Enter to start, or type a name, pull request, issue or branch"
      searchBarAccessory={
        <List.Dropdown
          tooltip="Launcher (⌘P)"
          value={launcher.id}
          onChange={(id) => id !== launcher.id && setPicked(id)}
        >
          {groups.map((g) => (
            <List.Dropdown.Section key={g.title} title={g.title}>
              {g.items.map((l) => (
                <List.Dropdown.Item key={l.id} value={l.id} title={l.title} />
              ))}
            </List.Dropdown.Section>
          ))}
        </List.Dropdown>
      }
    >
      {ready &&
        sections.map((s) => (
          <List.Section key={s.title} title={s.title}>
            {s.rows.map((row) => (
              <List.Item
                key={row.key}
                id={row.key}
                title={row.title}
                subtitle={row.subtitle}
                icon={row.icon}
                accessories={row.accessories}
                actions={actionsFor(row)}
              />
            ))}
          </List.Section>
        ))}
      {ready && L.problems.length > 0 && (
        <List.Section title="Launchers File">
          <List.Item
            icon={{ source: Icon.Warning, tintColor: Color.Orange }}
            title="Some launchers couldn't be read"
            subtitle={L.problems.join(" ")}
            actions={
              <ActionPanel>
                <Action title="Edit Launchers…" icon={Icon.Pencil} onAction={editLaunchers} />
                <Action title="Reload Launchers" icon={Icon.ArrowClockwise} onAction={L.reload} />
              </ActionPanel>
            }
          />
        </List.Section>
      )}
    </List>
  );
}
