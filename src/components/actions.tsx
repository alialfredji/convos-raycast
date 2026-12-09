import { Action, ActionPanel, Clipboard, Icon, Toast, showHUD, showToast, Keyboard } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { existsSync } from "node:fs";
import type { ReactNode } from "react";
import { resumeCommand } from "../lib/convos";
import { primaryActionTitle, terminalLabel } from "../lib/format";
import { appInstalled, openInDesktop, resumeInTerminal, resumeWhereStarted, type LaunchResult } from "../lib/launch";
import { prefs } from "../lib/prefs";
import type { Convo } from "../lib/types";
import { ConversationView } from "./conversation-view";

async function launch(fn: () => Promise<LaunchResult>) {
  const toast = await showToast({ style: Toast.Style.Animated, title: "Opening…" });
  try {
    const r = await fn();
    await toast.hide();
    await showHUD(r.message); // also closes Raycast
  } catch (e) {
    await toast.hide();
    await showFailureToast(e, { title: "Couldn't open the conversation" });
  }
}

export function ConvoActions(props: {
  convo: Convo;
  inside?: boolean;
  onToggleInside?: () => void;
  onReload?: () => void;
  inDetail?: boolean;
  extra?: ReactNode; // a section shown below them
}) {
  const { convo: c } = props;
  const { terminal, convosPath } = prefs();
  const hasDir = c.dir.startsWith("/") && existsSync(c.dir);

  return (
    <ActionPanel title={c.title}>
      <ActionPanel.Section>
        <Action
          title={primaryActionTitle(c, terminal)}
          icon={Icon.ArrowRightCircle}
          onAction={() => launch(() => resumeWhereStarted(c, terminal, convosPath))}
        />
        {c.origin !== "terminal" &&
          c.origin !== "automation" &&
          c.origin !== undefined &&
          c.tool !== "copilot-vscode" && (
            <Action
              title={`Resume in ${terminalLabel(terminal)} Instead`}
              icon={Icon.Terminal}
              shortcut={{ modifiers: ["cmd"], key: "return" }}
              onAction={() => launch(() => resumeInTerminal(c, terminal, convosPath))}
            />
          )}
        {c.tool === "claude" && c.origin !== "desktop" && appInstalled("claude") && (
          <Action
            title="Open in Claude Desktop"
            icon={Icon.AppWindow}
            shortcut={{ modifiers: ["opt"], key: "return" }}
            onAction={() => launch(() => openInDesktop(c))}
          />
        )}
        {!props.inDetail && (
          <Action.Push
            title="Read Full Conversation"
            icon={Icon.Text}
            shortcut={Keyboard.Shortcut.Common.ToggleQuickLook}
            target={<ConversationView convo={c} />}
          />
        )}
      </ActionPanel.Section>
      <ActionPanel.Section>
        {props.onToggleInside && (
          <Action
            title={props.inside ? "Search Titles Instead" : "Search Inside Conversations"}
            icon={Icon.MagnifyingGlass}
            shortcut={{ modifiers: ["cmd"], key: "f" }}
            onAction={props.onToggleInside}
          />
        )}
        <Action
          title="Copy Resume Command"
          icon={Icon.CopyClipboard}
          shortcut={Keyboard.Shortcut.Common.Copy}
          onAction={async () => {
            try {
              const { shell } = await resumeCommand(c.id, convosPath);
              await Clipboard.copy(shell);
              await showHUD("Copied resume command");
            } catch (e) {
              await showFailureToast(e, { title: "Couldn't get the resume command" });
            }
          }}
        />
        <Action.CopyToClipboard title="Copy Session ID" content={c.id} shortcut={Keyboard.Shortcut.Common.CopyName} />
        {hasDir && appInstalled("vscode") && (
          <Action.Open
            title="Open Folder in VS Code"
            icon={Icon.Code}
            target={c.dir}
            application="Visual Studio Code"
            shortcut={Keyboard.Shortcut.Common.OpenWith}
          />
        )}
        {hasDir && <Action.ShowInFinder path={c.dir} shortcut={{ modifiers: ["cmd", "shift"], key: "f" }} />}
        <Action.Open
          title="Open Transcript File"
          icon={Icon.Document}
          target={c.file}
          shortcut={{ modifiers: ["cmd", "shift"], key: "t" }}
        />
        {props.onReload && (
          <Action
            title="Reload"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={props.onReload}
          />
        )}
      </ActionPanel.Section>
      {props.extra}
    </ActionPanel>
  );
}
