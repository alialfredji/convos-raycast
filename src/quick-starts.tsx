import { Action, ActionPanel, Alert, Color, Icon, Keyboard, List, confirmAlert, showToast } from "@raycast/api";
import { appPath } from "./lib/launch";
import { PERMISSIONS, isDesktop, terminalFor } from "./lib/launchers";
import { prefs } from "./lib/prefs";
import { terminalLabel } from "./lib/format";
import {
  QuickStartForm,
  editQuickStartsFile,
  fullPath,
  isDir,
  quickStartLink,
  short,
  useQuickStarts,
} from "./components/quick-start-form";
import { QuickStartLaunch } from "./components/quick-start";
import { StartWork, placeOf } from "./components/start-work";
import { PLACES } from "./lib/work";
import { useLaunchers } from "./components/use-launchers";

export default function Command() {
  const Q = useQuickStarts();
  const L = useLaunchers();
  const { terminal, defaultPermission } = prefs();

  const newAction = (
    <Action.Push
      title="New Quick Start"
      icon={Icon.Plus}
      shortcut={Keyboard.Shortcut.Common.New}
      target={<QuickStartForm onSaved={Q.reload} />}
    />
  );
  const fileActions = (
    <ActionPanel.Section>
      <Action title="Edit Quick Starts File…" icon={Icon.Code} onAction={editQuickStartsFile} />
      <Action
        title="Reload"
        icon={Icon.ArrowClockwise}
        shortcut={Keyboard.Shortcut.Common.Refresh}
        onAction={Q.reload}
      />
    </ActionPanel.Section>
  );

  return (
    <List isLoading={L.isLoading} navigationTitle="Quick Starts" searchBarPlaceholder="Search your Quick Starts">
      <List.EmptyView
        icon={Icon.Rocket}
        title="No Quick Starts"
        description="Press ⌘N to make one: a folder and a way to start, launched in one step."
        actions={
          <ActionPanel>
            {newAction}
            {fileActions}
          </ActionPanel>
        }
      />
      {Q.problems.length > 0 && (
        <List.Section title="File">
          <List.Item
            icon={{ source: Icon.Warning, tintColor: Color.Orange }}
            title="Some Quick Starts couldn't be read"
            subtitle={Q.problems.join(" ")}
            actions={<ActionPanel>{fileActions}</ActionPanel>}
          />
        </List.Section>
      )}
      <List.Section title="Quick Starts" subtitle="⌘K for Add to Raycast, Edit, Delete">
        {Q.quickStarts.map((q, i) => {
          const l = L.launchers.find((x) => x.id === q.launcher);
          const dir = fullPath(q.folder);
          const missing = !isDir(dir);
          const mode = q.permission ?? defaultPermission;
          const place = placeOf(q);
          const where = !l
            ? ""
            : isDesktop(l)
              ? "Claude app"
              : place === "terminal"
                ? terminalLabel(terminalFor(l, terminal))
                : PLACES.find((p) => p.value === place)?.title;
          return (
            <List.Item
              key={q.id}
              title={q.title}
              subtitle={short(dir)}
              keywords={[q.folder, q.launcher, l?.title ?? ""]}
              icon={
                !l
                  ? { source: Icon.Warning, tintColor: Color.Orange }
                  : isDesktop(l)
                    ? { fileIcon: appPath("claude") }
                    : Icon.Terminal
              }
              accessories={[
                ...(missing ? [{ tag: { value: "Folder missing", color: Color.Orange } }] : []),
                { text: l ? l.title : `Unknown launcher "${q.launcher}"` },
                ...(l && !isDesktop(l)
                  ? [{ text: PERMISSIONS.find((p) => p.value === mode)?.title, tooltip: `Opens in ${where}` }]
                  : []),
              ]}
              actions={
                <ActionPanel title={q.title}>
                  <ActionPanel.Section>
                    {l && <Action.Push title="Start Now" icon={Icon.Play} target={<QuickStartLaunch id={q.id} />} />}
                    {l && !isDesktop(l) && !missing && (
                      <Action.Push
                        title="Start from PR, Issue or Branch…"
                        icon={Icon.List}
                        shortcut={{ modifiers: ["cmd"], key: "return" }}
                        target={<StartWork quickStart={q} />}
                      />
                    )}
                    <Action.CreateQuicklink
                      title="Add to Raycast (Alias and Hotkey)"
                      icon={Icon.Link}
                      shortcut={{ modifiers: ["cmd", "shift"], key: "a" }}
                      quicklink={{ name: q.title, link: quickStartLink(q) }}
                    />
                  </ActionPanel.Section>
                  <ActionPanel.Section>
                    <Action.Push
                      title="Edit"
                      icon={Icon.Pencil}
                      shortcut={Keyboard.Shortcut.Common.Edit}
                      target={<QuickStartForm initial={q} editId={q.id} onSaved={Q.reload} />}
                    />
                    <Action.Push
                      title="Duplicate"
                      icon={Icon.CopyClipboard}
                      shortcut={Keyboard.Shortcut.Common.Duplicate}
                      target={<QuickStartForm initial={{ ...q, title: `${q.title} Copy` }} onSaved={Q.reload} />}
                    />
                    {newAction}
                    {i > 0 && (
                      <Action
                        title="Move up"
                        icon={Icon.ArrowUp}
                        shortcut={Keyboard.Shortcut.Common.MoveUp}
                        onAction={() => Q.move(q.id, -1)}
                      />
                    )}
                    {i < Q.quickStarts.length - 1 && (
                      <Action
                        title="Move Down"
                        icon={Icon.ArrowDown}
                        shortcut={Keyboard.Shortcut.Common.MoveDown}
                        onAction={() => Q.move(q.id, 1)}
                      />
                    )}
                    <Action
                      title="Delete"
                      icon={Icon.Trash}
                      style={Action.Style.Destructive}
                      shortcut={Keyboard.Shortcut.Common.Remove}
                      onAction={async () => {
                        const ok = await confirmAlert({
                          title: `Delete "${q.title}"?`,
                          message: "Its Raycast quicklink will stop working. Delete that in Raycast too.",
                          primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
                        });
                        if (!ok) return;
                        Q.remove(q.id);
                        await showToast({ title: `Deleted ${q.title}` });
                      }}
                    />
                  </ActionPanel.Section>
                  <ActionPanel.Section>
                    <Action.CopyToClipboard title="Copy Deeplink" content={quickStartLink(q)} />
                  </ActionPanel.Section>
                  {fileActions}
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}
