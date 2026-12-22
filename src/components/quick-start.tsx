import { Action, ActionPanel, Color, Icon, List, Toast, showToast } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { mkdirSync } from "node:fs";
import { useEffect, useRef, useState } from "react";
import { isDesktop } from "../lib/launchers";
import { prefs } from "../lib/prefs";
import { realPath, repoInfo } from "../lib/work";
import { QuickStartForm, fullPath, isDir, short, useQuickStarts } from "./quick-start-form";
import { StartWork, launchWork, placeOf } from "./start-work";
import { useLaunchers } from "./use-launchers";

// ── launch from a quicklink ─────────────────────────────────────────────────
export function QuickStartLaunch(props: { id: string }) {
  const L = useLaunchers();
  const Q = useQuickStarts();
  const ran = useRef(false);
  const [problem, setProblem] = useState<{ title: string; detail: string; create?: string; retry?: boolean }>();
  const q = Q.quickStarts.find((x) => x.id === props.id);
  const launcher = q && L.launchers.find((l) => l.id === q.launcher);
  const dir = q ? fullPath(q.folder) : "";

  const list = q?.opens === "list" && launcher && !isDesktop(launcher) && isDir(dir);

  const go = async () => {
    if (!q || !launcher) return;
    const place = placeOf(q);
    if (isDesktop(launcher) || (place === "terminal" && (q.opens ?? "folder") === "folder"))
      return L.start(launcher, dir, q.permission ?? prefs().defaultPermission, q.message ?? "");
    // Without git there are no workspaces, only the folder. A folder inside a repo opens
    // itself too, unless a workspace was asked for: that one starts at the top of the repo.
    const repo = q.opens === "folder" ? undefined : await repoInfo(dir);
    const top = repo?.worktrees.some((w) => realPath(w.path) === realPath(dir));
    const workspace = repo && (top || q.opens === "workspace");
    const ok = await launchWork(workspace ? { kind: "new" } : { kind: "folder" }, q, launcher);
    if (!ok) setProblem({ title: "Couldn't start", detail: "Press Enter to try again.", retry: true });
  };

  useEffect(() => {
    if (ran.current || L.isLoading || list) return;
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

  if (list) return <StartWork quickStart={q} />;

  return (
    <List isLoading={!problem} searchBarPlaceholder={q ? `Starting ${q.title}…` : "Starting…"}>
      {problem && (
        <List.EmptyView
          icon={{ source: Icon.Warning, tintColor: Color.Orange }}
          title={problem.title}
          description={problem.detail}
          actions={
            <ActionPanel>
              {problem.retry && <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={go} />}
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
