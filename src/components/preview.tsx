import { Color, Icon, List } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useRef } from "react";
import { transcript } from "../lib/convos";
import { fullTime, isActive, opensIn, previewMarkdown, shortDir, toolLabel } from "../lib/format";
import { appPath } from "../lib/launch";
import type { Convo, TerminalApp } from "../lib/types";

// The app icon of where Enter will take you.
export function iconFor(c: Convo, terminal: TerminalApp): List.Item.Props["icon"] {
  switch (c.origin) {
    case "desktop":
      return { fileIcon: appPath("claude") };
    case "orca":
      return { fileIcon: appPath("orca") };
    case "vscode":
      return { fileIcon: appPath("vscode") };
    case "automation":
      return { source: Icon.Gear, tintColor: Color.SecondaryText };
    default:
      if (terminal === "warp") return { fileIcon: appPath("warp") };
      if (terminal === "iterm") return { fileIcon: appPath("iterm") };
      return { fileIcon: "/System/Applications/Utilities/Terminal.app" };
  }
}

export function Preview(props: {
  convo: Convo;
  selected: boolean;
  snippet?: string;
  terminal: TerminalApp;
  pref: string;
}) {
  const { convo: c } = props;
  // Only the highlighted row loads its messages. Moving on cancels the old load.
  const abortable = useRef<AbortController>(null);
  const { data } = useCachedPromise(
    (id: string) => transcript(id, { tail: 60, pref: props.pref, signal: abortable.current?.signal }),
    [c.id],
    { execute: props.selected, keepPreviousData: false, abortable },
  );
  return (
    <List.Item.Detail
      markdown={previewMarkdown(c, props.selected ? data : undefined, props.snippet)}
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.TagList title="Opens In">
            <List.Item.Detail.Metadata.TagList.Item
              text={opensIn(c, props.terminal) + (isActive(c) ? " · active now" : "")}
              color={isActive(c) ? Color.Green : undefined}
            />
          </List.Item.Detail.Metadata.TagList>
          <List.Item.Detail.Metadata.Label title="Tool" text={toolLabel(c.tool)} />
          <List.Item.Detail.Metadata.Label title="Folder" text={shortDir(c.dir)} />
          <List.Item.Detail.Metadata.Label title="Last Active" text={`${fullTime(c.end)} · ${c.msgCount} messages`} />
          <List.Item.Detail.Metadata.Label title="Session" text={c.id} />
        </List.Item.Detail.Metadata>
      }
    />
  );
}
