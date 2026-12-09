import {
  Action,
  ActionPanel,
  Color,
  Form,
  Icon,
  Keyboard,
  List,
  Toast,
  environment,
  showHUD,
  showToast,
  useNavigation,
} from "@raycast/api";
import { showFailureToast, useCachedPromise, useLocalStorage } from "@raycast/utils";
import { execFile } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { useMemo, useState } from "react";
import { listConvos } from "./lib/convos";
import { expandHome, pathQuery, recentDirs, tildify } from "./lib/folders";
import { shellQuote, terminalLabel, timeLabel, fullTime } from "./lib/format";
import { appPath, startSession } from "./lib/launch";
import {
  PERMISSIONS,
  buildCommand,
  desktopLink,
  isDesktop,
  isPermissionMode,
  loadLaunchers,
  terminalFor,
  type Launcher,
  type PermissionMode,
} from "./lib/launchers";
import { prefs } from "./lib/prefs";

const HOME = homedir();
const LAUNCHERS_FILE = join(environment.supportPath, "launchers.json");
const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const DEFAULT_PINNED = ["~/dev/vibe-code", "~/dev/ikea/rms"].map((p) => expandHome(p, HOME)).filter(isDir);
const short = (p: string) => tildify(p, HOME);

// ── shared state ────────────────────────────────────────────────────────────
function useLaunchers() {
  const [{ launchers, problems }, setLoaded] = useState(() => loadLaunchers(LAUNCHERS_FILE));
  const def = useLocalStorage<string>("default-launcher", "");
  const last = useLocalStorage<Record<string, string>>("last-launcher", {});
  const byId = (id?: string) => launchers.find((l) => l.id === id);
  const defaultLauncher = byId(def.value) ?? launchers[0];
  return {
    launchers,
    problems,
    isLoading: def.isLoading || last.isLoading,
    defaultLauncher,
    setDefault: (l: Launcher) => def.setValue(l.id),
    lastFor: (dir: string) => byId(last.value?.[dir]),
    async start(l: Launcher, dir: string, mode: PermissionMode, message = "") {
      const toast = await showToast({ style: Toast.Style.Animated, title: "Starting…" });
      try {
        const r = await startSession(l, dir, mode, message, prefs().terminal);
        await last.setValue({ ...(last.value ?? {}), [dir]: l.id });
        await toast.hide();
        await showHUD(r.message); // also closes Raycast
      } catch (e) {
        await toast.hide();
        await showFailureToast(e, { title: `Couldn't start ${l.title}` });
      }
    },
    reload: () => setLoaded(loadLaunchers(LAUNCHERS_FILE)),
  };
}

function editLaunchers() {
  // -t: the default text editor, whatever opens .json files.
  execFile("/usr/bin/open", ["-t", LAUNCHERS_FILE]);
}

function makeFolder(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
    return true;
  } catch (e) {
    showFailureToast(e, { title: `Couldn't create ${short(dir)}` });
    return false;
  }
}

// ── step 2: how to start ────────────────────────────────────────────────────
function LauncherList(props: { dir: string }) {
  const { dir } = props;
  const { terminal, defaultPermission } = prefs();
  const L = useLaunchers();
  const [message, setMessage] = useState("");
  const [mode, setMode] = useState<PermissionMode>(defaultPermission);
  const preselect = (L.lastFor(dir) ?? L.defaultLauncher)?.id;

  const sections: { title: string; items: Launcher[] }[] = [];
  for (const l of L.launchers) {
    const title = isDesktop(l) ? "Claude App" : terminalLabel(terminalFor(l, terminal));
    const sec = sections.find((s) => s.title === title) ?? sections[sections.push({ title, items: [] }) - 1];
    sec.items.push(l);
  }

  const commandFor = (l: Launcher) =>
    isDesktop(l) ? desktopLink(l, dir, message) : `cd ${shellQuote(dir)} && ${buildCommand(l, mode, message)}`;

  const detail = (l: Launcher) => {
    const where = short(dir);
    if (isDesktop(l)) {
      return [
        `### ${l.title}`,
        l.in === "desktop-chat" ? "Opens a new chat in the Claude app." : `Opens the Claude app in \`${where}\`.`,
        "```\n" + desktopLink(l, dir, message) + "\n```",
        "_Permissions are set in the Claude app, so the menu above doesn't apply here._",
      ].join("\n\n");
    }
    const app = terminalLabel(terminalFor(l, terminal));
    return [
      `### ${l.title}`,
      `Opens a new ${app} tab and runs:`,
      "```sh\ncd " + where + "\n" + buildCommand(l, mode, message) + "\n```",
      message.trim() ? "" : "_Type a first message in the search bar to send it right away._",
    ].join("\n\n");
  };

  const permTitle = PERMISSIONS.find((p) => p.value === mode)?.title ?? mode;

  return (
    <List
      isLoading={L.isLoading}
      isShowingDetail
      filtering={false}
      searchText={message}
      onSearchTextChange={setMessage}
      selectedItemId={L.isLoading ? undefined : preselect}
      navigationTitle={`New AI Session · ${short(dir)}`}
      searchBarPlaceholder="First message (optional), then Enter…"
      searchBarAccessory={
        <List.Dropdown tooltip="Permissions (⌘P)" value={mode} onChange={(v) => isPermissionMode(v) && setMode(v)}>
          <List.Dropdown.Section title="Permissions">
            {PERMISSIONS.map((p) => (
              <List.Dropdown.Item
                key={p.value}
                value={p.value}
                title={p.value === defaultPermission ? `${p.title} (Default)` : p.title}
              />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
    >
      {L.problems.length > 0 && (
        <List.Section title="Launchers File">
          <List.Item
            id="__problems"
            icon={{ source: Icon.Warning, tintColor: Color.Orange }}
            title="Some launchers couldn't be read"
            detail={<List.Item.Detail markdown={L.problems.map((p) => `- ${p}`).join("\n")} />}
            actions={
              <ActionPanel>
                <Action title="Edit Launchers…" icon={Icon.Pencil} onAction={editLaunchers} />
                <Action title="Reload Launchers" icon={Icon.ArrowClockwise} onAction={L.reload} />
              </ActionPanel>
            }
          />
        </List.Section>
      )}
      {sections.map((sec) => (
        <List.Section key={sec.title} title={sec.title}>
          {sec.items.map((l) => {
            const isDefault = l.id === L.defaultLauncher?.id;
            const isLast = l.id === L.lastFor(dir)?.id;
            return (
              <List.Item
                key={l.id}
                id={l.id}
                title={l.title}
                icon={
                  isDesktop(l)
                    ? { fileIcon: appPath("claude") }
                    : terminalFor(l, terminal) === "terminal"
                      ? { fileIcon: "/System/Applications/Utilities/Terminal.app" }
                      : { fileIcon: appPath(terminalFor(l, terminal) as "warp" | "iterm") }
                }
                accessories={[
                  ...(isLast ? [{ tag: "Last Used Here" }] : []),
                  ...(isDefault ? [{ icon: { source: Icon.Star, tintColor: Color.Yellow }, tooltip: "Default" }] : []),
                ]}
                detail={<List.Item.Detail markdown={detail(l)} />}
                actions={
                  <ActionPanel>
                    <ActionPanel.Section>
                      <Action
                        title={isDesktop(l) ? `Open ${l.title}` : `Start · ${permTitle}`}
                        icon={Icon.Play}
                        onAction={() => L.start(l, dir, mode, message)}
                      />
                      {!isDefault && (
                        <Action
                          title="Make This the Default"
                          icon={Icon.Star}
                          shortcut={{ modifiers: ["cmd"], key: "d" }}
                          onAction={async () => {
                            await L.setDefault(l);
                            await showToast({ title: `${l.title} is now the default` });
                          }}
                        />
                      )}
                      <Action.CopyToClipboard
                        title={isDesktop(l) ? "Copy Link" : "Copy Command"}
                        content={commandFor(l)}
                        shortcut={Keyboard.Shortcut.Common.Copy}
                      />
                    </ActionPanel.Section>
                    <ActionPanel.Section>
                      <Action
                        title="Edit Launchers…"
                        icon={Icon.Pencil}
                        shortcut={Keyboard.Shortcut.Common.Edit}
                        onAction={editLaunchers}
                      />
                      <Action
                        title="Reload Launchers"
                        icon={Icon.ArrowClockwise}
                        shortcut={Keyboard.Shortcut.Common.Refresh}
                        onAction={L.reload}
                      />
                    </ActionPanel.Section>
                  </ActionPanel>
                }
              />
            );
          })}
        </List.Section>
      ))}
    </List>
  );
}

// ── folder pickers ──────────────────────────────────────────────────────────
function ChooseFolderForm() {
  const { push } = useNavigation();
  return (
    <Form
      navigationTitle="Choose Folder"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Continue"
            icon={Icon.ArrowRight}
            onSubmit={(v: { folder: string[] }) => {
              const dir = v.folder?.[0];
              if (dir && isDir(dir)) push(<LauncherList dir={dir} />);
              else showToast({ style: Toast.Style.Failure, title: "Pick a folder first" });
            }}
          />
        </ActionPanel>
      }
    >
      <Form.FilePicker
        id="folder"
        title="Folder"
        allowMultipleSelection={false}
        canChooseDirectories
        canChooseFiles={false}
      />
    </Form>
  );
}

function NewFolderForm(props: { parent?: string }) {
  const { push } = useNavigation();
  const [nameError, setNameError] = useState<string>();
  return (
    <Form
      navigationTitle="New Folder"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Create and Continue"
            icon={Icon.NewFolder}
            onSubmit={(v: { parent: string[]; name: string }) => {
              const name = v.name?.trim();
              const parent = v.parent?.[0] ?? props.parent ?? HOME;
              if (!name || name.includes("/")) return setNameError("A folder name, without /");
              const dir = join(parent, name);
              if (makeFolder(dir)) push(<LauncherList dir={dir} />);
            }}
          />
        </ActionPanel>
      }
    >
      <Form.FilePicker
        id="parent"
        title="Inside"
        allowMultipleSelection={false}
        canChooseDirectories
        canChooseFiles={false}
        defaultValue={[props.parent ?? HOME]}
      />
      <Form.TextField
        id="name"
        title="Name"
        placeholder="my-idea"
        error={nameError}
        onChange={() => setNameError(undefined)}
      />
    </Form>
  );
}

// ── step 1: where ───────────────────────────────────────────────────────────
export default function Command() {
  const { convosPath, defaultPermission } = prefs();
  const L = useLaunchers();
  const { push } = useNavigation();
  const [text, setText] = useState("");
  const pinned = useLocalStorage<string[]>("pinned-folders", DEFAULT_PINNED);
  const hidden = useLocalStorage<string[]>("hidden-folders", []);
  const list = useCachedPromise((pref: string) => listConvos({ pref }), [convosPath], {
    keepPreviousData: true,
    failureToastOptions: { title: "Couldn't load recent folders" },
  });

  const pinnedDirs = useMemo(() => (pinned.value ?? []).filter(isDir), [pinned.value]);
  const lastActive = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of list.data ?? []) m.set(c.dir, Math.max(m.get(c.dir) ?? 0, c.end));
    return m;
  }, [list.data]);
  const recent = useMemo(
    () => recentDirs(list.data ?? [], { hidden: hidden.value, pinned: pinnedDirs }),
    [list.data, hidden.value, pinnedDirs],
  );
  const pq = useMemo(() => pathQuery(text, HOME), [text]);

  const setPinned = (dirs: string[]) => pinned.setValue([...new Set(dirs)]);
  const common = (opts: { parent?: string; skip?: "choose" | "new" } = {}) => (
    <ActionPanel.Section>
      {opts.skip !== "choose" && (
        <Action.Push
          title="Choose Folder…"
          icon={Icon.Finder}
          shortcut={Keyboard.Shortcut.Common.Open}
          target={<ChooseFolderForm />}
        />
      )}
      {opts.skip !== "new" && (
        <Action.Push
          title="New Folder…"
          icon={Icon.NewFolder}
          shortcut={Keyboard.Shortcut.Common.New}
          target={<NewFolderForm parent={opts.parent} />}
        />
      )}
      {(hidden.value?.length ?? 0) > 0 && (
        <Action title="Show Hidden Folders Again" icon={Icon.Eye} onAction={() => hidden.setValue([])} />
      )}
    </ActionPanel.Section>
  );

  const folderRow = (dir: string, kind: "pinned" | "recent" | "disk" | "start", extra?: { complete?: boolean }) => {
    const isPinned = pinnedDirs.includes(dir);
    const when = lastActive.get(dir);
    const def = L.defaultLauncher;
    return (
      <List.Item
        key={`${kind}:${dir}`}
        id={`${kind}:${dir}`}
        title={kind === "start" ? `Start in ${short(dir)}` : short(dir)}
        keywords={[basename(dir)]}
        icon={
          kind === "pinned"
            ? { source: Icon.Pin, tintColor: Color.Orange }
            : kind === "start"
              ? { source: Icon.ArrowRight, tintColor: Color.Blue }
              : Icon.Folder
        }
        accessories={when ? [{ text: timeLabel(when), tooltip: `Last session ${fullTime(when)}` }] : []}
        actions={
          <ActionPanel title={short(dir)}>
            <ActionPanel.Section>
              <Action.Push title="Choose How to Start" icon={Icon.ArrowRight} target={<LauncherList dir={dir} />} />
              {def && (
                <Action
                  title={`Start ${def.title} Now`}
                  icon={Icon.Play}
                  shortcut={{ modifiers: ["cmd"], key: "return" }}
                  onAction={() => L.start(def, dir, defaultPermission)}
                />
              )}
              {extra?.complete && (
                <Action
                  title="Complete Path"
                  icon={Icon.ArrowRight}
                  shortcut={{ modifiers: [], key: "tab" }}
                  onAction={() => setText(short(dir) + "/")}
                />
              )}
            </ActionPanel.Section>
            <ActionPanel.Section>
              <Action
                title={isPinned ? "Unpin Folder" : "Pin Folder"}
                icon={isPinned ? Icon.PinDisabled : Icon.Pin}
                shortcut={{ modifiers: ["cmd", "shift"], key: "p" }}
                onAction={() => setPinned(isPinned ? pinnedDirs.filter((d) => d !== dir) : [...pinnedDirs, dir])}
              />
              {kind === "recent" && (
                <Action
                  title="Hide Folder"
                  icon={Icon.EyeDisabled}
                  shortcut={{ modifiers: ["cmd", "shift"], key: "h" }}
                  onAction={() => hidden.setValue([...(hidden.value ?? []), dir])}
                />
              )}
              <Action.ShowInFinder path={dir} shortcut={{ modifiers: ["cmd", "shift"], key: "f" }} />
              <Action.CopyToClipboard title="Copy Path" content={dir} shortcut={Keyboard.Shortcut.Common.Copy} />
            </ActionPanel.Section>
            {common({ parent: dir })}
          </ActionPanel>
        }
      />
    );
  };

  const createRow = (dir: string) => (
    <List.Item
      key={`create:${dir}`}
      id={`create:${dir}`}
      title={`Create ${short(dir)} and start there`}
      icon={{ source: Icon.NewFolder, tintColor: Color.Green }}
      actions={
        <ActionPanel>
          <Action
            title="Create Folder and Continue"
            icon={Icon.NewFolder}
            onAction={() => makeFolder(dir) && push(<LauncherList dir={dir} />)}
          />
          {common()}
        </ActionPanel>
      }
    />
  );

  return (
    <List
      isLoading={list.isLoading || pinned.isLoading || hidden.isLoading}
      filtering={pq === null}
      searchText={text}
      onSearchTextChange={setText}
      navigationTitle="New AI Session"
      searchBarPlaceholder="Pick a folder, or type a path like ~/dev/…"
    >
      {pq ? (
        <>
          {pq.exists && <List.Section title="Start">{folderRow(pq.target, "start")}</List.Section>}
          {pq.completions.length > 0 && (
            <List.Section title="On Disk" subtitle="Tab completes">
              {pq.completions.map((d) => folderRow(d, "disk", { complete: true }))}
            </List.Section>
          )}
          {!pq.exists && !pq.blocked && (
            <List.Section title={pq.completions.length ? "Or" : "New Folder"}>{createRow(pq.target)}</List.Section>
          )}
          {pq.blocked && (
            <List.Section title="Start">
              <List.Item id="__file" icon={Icon.Warning} title={`${short(pq.target)} is a file, not a folder`} />
            </List.Section>
          )}
        </>
      ) : (
        <>
          <List.Section title="Start From">
            <List.Item
              id="__choose"
              icon={Icon.Finder}
              title="Choose Folder…"
              accessories={[{ text: "⌘O" }]}
              actions={
                <ActionPanel>
                  <Action.Push title="Choose Folder…" icon={Icon.Finder} target={<ChooseFolderForm />} />
                  {common({ skip: "choose" })}
                </ActionPanel>
              }
            />
            <List.Item
              id="__new"
              icon={Icon.NewFolder}
              title="New Folder…"
              accessories={[{ text: "⌘N" }]}
              actions={
                <ActionPanel>
                  <Action.Push title="New Folder…" icon={Icon.NewFolder} target={<NewFolderForm />} />
                  {common({ skip: "new" })}
                </ActionPanel>
              }
            />
          </List.Section>
          <List.Section title="Pinned">{pinnedDirs.map((d) => folderRow(d, "pinned"))}</List.Section>
          <List.Section title="Recent">{recent.map((d) => folderRow(d, "recent"))}</List.Section>
        </>
      )}
    </List>
  );
}
