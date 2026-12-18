import {
  Action,
  ActionPanel,
  Color,
  Form,
  Icon,
  List,
  Toast,
  environment,
  showToast,
  useNavigation,
} from "@raycast/api";
import { createDeeplink, showFailureToast } from "@raycast/utils";
import { execFile } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { useEffect, useRef, useState } from "react";
import { expandHome, tildify } from "../lib/folders";
import { PERMISSIONS, isDesktop, isPermissionMode, slug, type PermissionMode } from "../lib/launchers";
import { prefs } from "../lib/prefs";
import { loadQuickStarts, saveQuickStarts, upsertQuickStart, type QuickStart } from "../lib/quickstarts";
import { useLaunchers } from "./use-launchers";

const HOME = homedir();
export const QUICK_STARTS_FILE = join(environment.supportPath, "quickstarts.json");
export const short = (p: string) => tildify(p, HOME);
export const fullPath = (p: string) => expandHome(p, HOME);
export const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

// The link a Raycast quicklink stores. Only the id: edits to the Quick Start
// reach the hotkey without making the quicklink again.
export const quickStartLink = (q: QuickStart) =>
  createDeeplink({ command: "new-session", context: { quickStart: q.id } });

export function editQuickStartsFile() {
  execFile("/usr/bin/open", ["-t", QUICK_STARTS_FILE]);
}

export function useQuickStarts() {
  const [{ quickStarts, problems }, setLoaded] = useState(() => loadQuickStarts(QUICK_STARTS_FILE));
  const write = (next: QuickStart[]) => {
    saveQuickStarts(QUICK_STARTS_FILE, next);
    setLoaded(loadQuickStarts(QUICK_STARTS_FILE));
  };
  return {
    quickStarts,
    problems,
    reload: () => setLoaded(loadQuickStarts(QUICK_STARTS_FILE)),
    // Reads the file again first, so two open windows never undo each other.
    save(q: QuickStart, replaceId?: string) {
      write(upsertQuickStart(loadQuickStarts(QUICK_STARTS_FILE).quickStarts, q, replaceId));
    },
    remove(id: string) {
      write(loadQuickStarts(QUICK_STARTS_FILE).quickStarts.filter((x) => x.id !== id));
    },
    move(id: string, by: -1 | 1) {
      const list = loadQuickStarts(QUICK_STARTS_FILE).quickStarts;
      const i = list.findIndex((x) => x.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      write(list);
    },
  };
}

// ── add / edit ──────────────────────────────────────────────────────────────
interface FormValues {
  title: string;
  folder: string[];
  launcher: string;
  permission: string;
  message: string;
}

export function QuickStartForm(props: {
  initial?: Partial<QuickStart>;
  editId?: string; // set when editing: keeps the id so existing quicklinks keep working
  onSaved?: () => void;
}) {
  const { pop } = useNavigation();
  const L = useLaunchers();
  const Q = useQuickStarts();
  const { defaultPermission } = prefs();
  const init = props.initial ?? {};
  const [launcherId, setLauncherId] = useState(init.launcher ?? L.defaultLauncher?.id ?? "");
  const [titleError, setTitleError] = useState<string>();
  const [folderError, setFolderError] = useState<string>();
  const chosen = L.launchers.find((l) => l.id === launcherId);
  const initFolder = init.folder ? fullPath(init.folder) : undefined;

  return (
    <Form
      navigationTitle={props.editId ? "Edit Quick Start" : "New Quick Start"}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Quick Start"
            icon={Icon.SaveDocument}
            onSubmit={async (v: FormValues) => {
              const title = v.title.trim();
              // Editing and no new pick: keep the saved folder, even one not made yet.
              const folder = v.folder?.[0] ?? (props.editId ? initFolder : undefined);
              if (!title) return setTitleError("Give it a name");
              if (!folder) return setFolderError("Pick a folder");
              const q: QuickStart = {
                id: props.editId ?? slug(title.replace(/^new\s+/i, "").replace(/\s+session$/i, "")),
                title,
                folder: short(folder),
                launcher: v.launcher,
                permission: isPermissionMode(v.permission) ? v.permission : undefined,
                message: v.message.trim() || undefined,
              };
              try {
                Q.save(q, props.editId);
              } catch (e) {
                await showFailureToast(e, { title: "Couldn't save the Quick Start" });
                return;
              }
              await showToast({
                title: props.editId ? "Quick Start updated" : "Quick Start saved",
                message: props.editId ? undefined : "Open Quick Starts and press ⌘K, Add to Raycast",
              });
              props.onSaved?.();
              pop();
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="title"
        title="Name"
        placeholder="New Home Session"
        defaultValue={init.title}
        error={titleError}
        onChange={() => setTitleError(undefined)}
        info="What you type in Raycast to find it. You can add an alias and hotkey after saving."
      />
      <Form.FilePicker
        id="folder"
        title="Folder"
        allowMultipleSelection={false}
        canChooseDirectories
        canChooseFiles={false}
        defaultValue={initFolder && isDir(initFolder) ? [initFolder] : undefined}
        error={folderError}
        onChange={() => setFolderError(undefined)}
        info={
          initFolder && !isDir(initFolder)
            ? `Saved: ${short(initFolder)} (doesn't exist yet). Leave empty to keep it, or pick another.`
            : undefined
        }
      />
      <Form.Dropdown id="launcher" title="Start With" value={launcherId} onChange={setLauncherId}>
        {L.launchers.map((l) => (
          <Form.Dropdown.Item key={l.id} value={l.id} title={l.title} />
        ))}
      </Form.Dropdown>
      {chosen && !isDesktop(chosen) && (
        <Form.Dropdown id="permission" title="Permissions" defaultValue={init.permission ?? ""}>
          <Form.Dropdown.Item value="" title={`Use Default (${titleOf(defaultPermission)})`} />
          {PERMISSIONS.map((p) => (
            <Form.Dropdown.Item key={p.value} value={p.value} title={p.title} />
          ))}
        </Form.Dropdown>
      )}
      <Form.TextField
        id="message"
        title="First Message"
        placeholder="Optional, e.g. read TODAY.md and tell me what's next"
        defaultValue={init.message}
      />
    </Form>
  );
}

const titleOf = (m: PermissionMode) => PERMISSIONS.find((p) => p.value === m)?.title ?? m;

// ── launch from a quicklink ─────────────────────────────────────────────────
export function QuickStartLaunch(props: { id: string }) {
  const L = useLaunchers();
  const Q = useQuickStarts();
  const ran = useRef(false);
  const [problem, setProblem] = useState<{ title: string; detail: string; create?: string }>();
  const q = Q.quickStarts.find((x) => x.id === props.id);
  const launcher = q && L.launchers.find((l) => l.id === q.launcher);
  const dir = q ? fullPath(q.folder) : "";

  const go = () => {
    if (!q || !launcher) return;
    return L.start(launcher, dir, q.permission ?? prefs().defaultPermission, q.message ?? "");
  };

  useEffect(() => {
    if (ran.current || L.isLoading) return;
    ran.current = true;
    if (!q) {
      setProblem({
        title: "This Quick Start was deleted",
        detail: "Remove the quicklink in Raycast, or make a new Quick Start.",
      });
    } else if (!launcher) {
      setProblem({
        title: `"${q.launcher}" isn't in your launchers`,
        detail: `Edit "${q.title}" and pick how to start.`,
      });
    } else if (!isDir(dir)) {
      setProblem({
        title: `${short(dir)} doesn't exist yet`,
        detail: "Create it and start, or edit the Quick Start.",
        create: dir,
      });
    } else {
      go();
    }
  }, [L.isLoading]);

  useEffect(() => {
    if (problem) showToast({ style: Toast.Style.Failure, title: problem.title });
  }, [problem]);

  return (
    <List isLoading={!problem} searchBarPlaceholder={q ? `Starting ${q.title}…` : "Starting…"}>
      {problem && (
        <List.EmptyView
          icon={{ source: Icon.Warning, tintColor: Color.Orange }}
          title={problem.title}
          description={problem.detail}
          actions={
            <ActionPanel>
              {problem.create && (
                <Action
                  title="Create Folder and Start"
                  icon={Icon.NewFolder}
                  onAction={() => {
                    try {
                      mkdirSync(problem.create as string, { recursive: true });
                    } catch (e) {
                      return showFailureToast(e, { title: `Couldn't create ${short(problem.create as string)}` });
                    }
                    go();
                  }}
                />
              )}
              {q && (
                <Action.Push
                  title="Edit Quick Start"
                  icon={Icon.Pencil}
                  target={<QuickStartForm initial={q} editId={q.id} />}
                />
              )}
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}
