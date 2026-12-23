import { Action, ActionPanel, Color, Form, Icon, Keyboard, List, Toast, showHUD, showToast } from "@raycast/api";
import { showFailureToast, useCachedPromise } from "@raycast/utils";
import { basename } from "node:path";
import { useMemo, useState } from "react";
import { terminalLabel } from "../lib/format";
import { startWork } from "../lib/launch";
import { isDesktop, terminalFor, type Launcher } from "../lib/launchers";
import { findWorkspace } from "../lib/orca";
import { prefs } from "../lib/prefs";
import type { QuickStart } from "../lib/quickstarts";
import {
  cloudOnly,
  isAgentWorktree,
  issueSource,
  listBranches,
  listIssues,
  listPrs,
  nameSlug,
  repoInfo,
  takenNames,
  workspaceName,
  type Place,
  type WorkItem,
} from "../lib/work";
import { QuickStartForm, fullPath, short, useQuickStarts } from "./quick-start-form";
import { useLaunchers } from "./use-launchers";

// The place this Quick Start opens in. The Claude app has its own links, so its
// launchers don't take part here.
export const placeOf = (q?: QuickStart): Place => q?.place ?? prefs().workPlace;

export const workLauncher = (launchers: Launcher[], q?: QuickStart): Launcher | undefined => {
  const own = launchers.find((l) => l.id === q?.launcher);
  return own && !isDesktop(own) ? own : launchers.find((l) => !isDesktop(l));
};

interface LaunchOptions {
  place?: Place;
  message?: string;
  readFirst?: boolean;
}

// Making a workspace takes seconds. A second Enter in that time must not make another one.
let launching = false;

// False when it didn't start.
export async function launchWork(
  item: WorkItem,
  q: QuickStart,
  launcher: Launcher,
  opts: LaunchOptions = {},
): Promise<boolean> {
  if (launching) return true;
  launching = true;
  try {
    return await launchOnce(item, q, launcher, opts);
  } finally {
    launching = false;
  }
}

async function launchOnce(item: WorkItem, q: QuickStart, launcher: Launcher, opts: LaunchOptions): Promise<boolean> {
  const p = prefs();
  const toast = await showToast({ style: Toast.Style.Animated, title: "Starting…" });
  try {
    const r = await startWork({
      item,
      dir: fullPath(q.folder),
      place: opts.place ?? placeOf(q),
      launcher,
      mode: q.permission ?? p.defaultPermission,
      message: opts.message ?? q.message ?? "",
      readFirst: opts.readFirst ?? p.readFirst,
      terminal: p.terminal,
    });
    await toast.hide();
    await showHUD(r.message); // also closes Raycast
    return true;
  } catch (e) {
    await toast.hide();
    await showFailureToast(e, { title: "Couldn't start" });
    return false;
  }
}

function MessageForm(props: { title: string; initial?: string; onStart: (message: string) => Promise<boolean> }) {
  return (
    <Form
      navigationTitle={props.title}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Start"
            icon={Icon.Play}
            onSubmit={(v: { message: string }) => props.onStart(v.message)}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea id="message" title="First Message" placeholder="What should it do?" defaultValue={props.initial} />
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

export function StartWork(props: { quickStart?: QuickStart }) {
  const Q = useQuickStarts();
  const L = useLaunchers();
  const { terminal, readFirst } = prefs();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(props.quickStart?.id ?? "");
  const q = Q.quickStarts.find((x) => x.id === picked) ?? props.quickStart ?? Q.quickStarts[0];
  const dir = q ? fullPath(q.folder) : "";
  const place = placeOf(q);
  const launcher = workLauncher(L.launchers, q);

  const repo = useCachedPromise(repoInfo, [dir], { execute: dir !== "" });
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

  const placeTitle = (p: Place) =>
    p === "orca"
      ? "Orca"
      : p === "cloud"
        ? "the Cloud"
        : terminalLabel(launcher ? terminalFor(launcher, terminal) : terminal);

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
    const here: Row[] =
      dir && hit("open here folder", basename(dir), r?.currentBranch ?? "")
        ? [
            {
              key: "folder",
              item: { kind: "folder" },
              title: r?.currentBranch ? `Work Directly on ${r.currentBranch}` : "Work in the Folder",
              subtitle: "Not isolated",
              icon: Icon.Folder,
            },
          ]
        : [];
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
    const start = { title: "Start", rows: [...fresh, ...here] };
    // While typing, matches come first. A name that matches nothing leaves only the new workspace.
    return t ? [...work, start] : [start, ...work];
  }, [repo.data, prs.data, issues.data, branches.data, text, dir]);

  // Raycast keeps the row it selected first, also when a better one appears above it. So wait
  // for the repo before showing rows, and point at the top row when the search changes.
  const ready = !repo.isLoading || repo.data !== undefined;
  const firstRow = ready ? sections.flatMap((s) => s.rows)[0]?.key : undefined;

  const actionsFor = (row: Row) => {
    if (!q || !launcher) return undefined;
    const start = (opts: LaunchOptions = {}, l = launcher) => launchWork(row.item, q, l, opts);
    const fork = cloudOnly(row.item);
    const reads = row.item.kind === "pr" || row.item.kind === "issue";
    return (
      <ActionPanel title={row.title}>
        <ActionPanel.Section>
          <Action title={`Start in ${placeTitle(fork ? "cloud" : place)}`} icon={Icon.Play} onAction={() => start()} />
          <Action.Push
            title="Start with a Message…"
            icon={Icon.Message}
            shortcut={{ modifiers: ["cmd"], key: "m" }}
            target={<MessageForm title={row.title} initial={q.message} onStart={(message) => start({ message })} />}
          />
          {!fork && place !== "cloud" && github && (
            <Action
              title="Start in the Cloud"
              icon={Icon.Cloud}
              shortcut={{ modifiers: ["opt"], key: "return" }}
              onAction={() => start({ place: "cloud" })}
            />
          )}
          {!fork && place !== "orca" && (
            <Action title="Start in Orca" icon={Icon.AppWindow} onAction={() => start({ place: "orca" })} />
          )}
          {!fork && place !== "terminal" && (
            <Action
              title={`Start in ${placeTitle("terminal")}`}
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
          <ActionPanel.Submenu title="Start with Another Launcher" icon={Icon.Switch}>
            {L.launchers
              .filter((l) => !isDesktop(l) && l.id !== launcher.id)
              .map((l) => (
                <Action key={l.id} title={l.title} onAction={() => start({}, l)} />
              ))}
          </ActionPanel.Submenu>
        </ActionPanel.Section>
        <ActionPanel.Section>
          {row.url && <Action.OpenInBrowser url={row.url} shortcut={Keyboard.Shortcut.Common.Open} />}
          <Action.Push
            title="Edit This Quick Start"
            icon={Icon.Pencil}
            shortcut={Keyboard.Shortcut.Common.Edit}
            target={<QuickStartForm initial={q} editId={q.id} onSaved={Q.reload} />}
          />
          <Action
            title="Reload"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={() => {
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
      navigationTitle={q ? `Start Work: ${q.title}` : "Start Work"}
      searchBarPlaceholder="Enter to start, or type a name, pull request, issue or branch"
      searchBarAccessory={
        props.quickStart || Q.quickStarts.length < 2 ? undefined : (
          <List.Dropdown tooltip="Project" storeValue onChange={setPicked}>
            {Q.quickStarts.map((x) => (
              <List.Dropdown.Item key={x.id} value={x.id} title={short(fullPath(x.folder))} keywords={[x.title]} />
            ))}
          </List.Dropdown>
        )
      }
    >
      {!q && (
        <List.EmptyView
          icon={Icon.Rocket}
          title="No Projects Yet"
          description="Press Enter to make a Quick Start: a folder and how to start in it."
          actions={
            <ActionPanel>
              <Action.Push title="New Quick Start" icon={Icon.Plus} target={<QuickStartForm onSaved={Q.reload} />} />
            </ActionPanel>
          }
        />
      )}
      {q &&
        ready &&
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
    </List>
  );
}
