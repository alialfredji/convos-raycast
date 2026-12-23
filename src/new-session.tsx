import {
  Action,
  ActionPanel,
  Color,
  Form,
  Icon,
  Keyboard,
  List,
  Toast,
  showToast,
  useNavigation,
  type LaunchProps,
} from "@raycast/api";
import { showFailureToast, useCachedPromise, useLocalStorage } from "@raycast/utils";
import { mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { useMemo, useState } from "react";
import { listConvos } from "./lib/convos";
import { expandHome, pathQuery, recentDirs, tildify } from "./lib/folders";
import { timeLabel, fullTime } from "./lib/format";
import { prefs } from "./lib/prefs";
import { QuickStartLaunch } from "./components/quick-start";
import { fullPath, useQuickStarts } from "./components/quick-start-form";
import { StartWork, launchNow, placeOf } from "./components/start-work";
import { useLaunchers } from "./components/use-launchers";

const HOME = homedir();
const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const DEFAULT_PINNED = ["~/dev/vibe-code", "~/dev/work/api"].map((p) => expandHome(p, HOME)).filter(isDir);
const short = (p: string) => tildify(p, HOME);

function makeFolder(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
    return true;
  } catch (e) {
    showFailureToast(e, { title: `Couldn't create ${short(dir)}` });
    return false;
  }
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
              if (dir && isDir(dir)) push(<StartWork dir={dir} />);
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
              if (makeFolder(dir)) push(<StartWork dir={dir} />);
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

// ── entry: a Quick Start quicklink skips every step ─────────────────────────
export default function Command(props: LaunchProps<{ launchContext?: { quickStart?: string } }>) {
  const id = props.launchContext?.quickStart;
  return id ? <QuickStartLaunch id={id} /> : <PickFolder />;
}

// ── step 1: where ───────────────────────────────────────────────────────────
function PickFolder() {
  const { convosPath, defaultPermission } = prefs();
  const L = useLaunchers();
  const Q = useQuickStarts();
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
    const l = L.lastFor(dir) ?? L.defaultLauncher;
    const saved = Q.quickStarts.find((q) => fullPath(q.folder) === dir);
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
              <Action.Push title="Choose What to Start" icon={Icon.ArrowRight} target={<StartWork dir={dir} />} />
              {l && (
                <Action
                  title={`Start ${l.title} Now`}
                  icon={Icon.Play}
                  shortcut={{ modifiers: ["cmd"], key: "return" }}
                  onAction={() =>
                    launchNow(l, { dir, place: placeOf(l), mode: saved?.permission ?? defaultPermission })
                  }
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
            onAction={() => makeFolder(dir) && push(<StartWork dir={dir} />)}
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
