import { Action, ActionPanel, Clipboard, Color, Icon, List, Toast, showToast } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useMemo, useRef, useState } from "react";
import { ConvoActions } from "./components/actions";
import { ConvosMissing, listConvos, searchConvos, transcript } from "./lib/convos";
import {
  SECTIONS,
  fullTime,
  isActive,
  keywordsFor,
  opensIn,
  previewMarkdown,
  sectionOf,
  shortDir,
  timeLabel,
  toolLabel,
} from "./lib/format";
import { appPath } from "./lib/launch";
import { prefs } from "./lib/prefs";
import type { Convo, Hit, TerminalApp } from "./lib/types";

// The app icon of where Enter will take you.
function iconFor(c: Convo, terminal: TerminalApp): List.Item.Props["icon"] {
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

// Dropdown filter: "all", "tool:<name>" or "origin:<where>".
function matchesFilter(c: Convo, filter: string): boolean {
  if (!filter || filter === "all") return true;
  const [kind, value] = filter.split(":");
  return kind === "tool" ? c.tool === value : c.origin === value;
}

function FilterDropdown(props: { convos: Convo[]; onChange: (v: string) => void }) {
  const tools = [...new Set(props.convos.map((c) => c.tool))];
  const has = (o: string) => props.convos.some((c) => c.origin === o);
  return (
    <List.Dropdown tooltip="Filter" storeValue onChange={props.onChange}>
      <List.Dropdown.Item title="All Tools" value="all" />
      <List.Dropdown.Section title="Opens In">
        {has("terminal") && <List.Dropdown.Item title="Terminal" value="origin:terminal" />}
        {has("desktop") && <List.Dropdown.Item title="Claude Desktop" value="origin:desktop" />}
        {has("orca") && <List.Dropdown.Item title="Orca" value="origin:orca" />}
        {has("vscode") && <List.Dropdown.Item title="VS Code" value="origin:vscode" />}
        {has("automation") && <List.Dropdown.Item title="Script Runs" value="origin:automation" />}
      </List.Dropdown.Section>
      <List.Dropdown.Section title="Tool">
        {tools.map((t) => (
          <List.Dropdown.Item key={t} title={toolLabel(t)} value={`tool:${t}`} />
        ))}
      </List.Dropdown.Section>
    </List.Dropdown>
  );
}

function Preview(props: { convo: Convo; selected: boolean; snippet?: string; terminal: TerminalApp; pref: string }) {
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

export default function Command() {
  const { terminal, showAutomation, convosPath } = prefs();
  const [inside, setInside] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // One index refresh per open, shared by every keystroke. Keystroke searches
  // never write the index, so they can't fight over it.
  const indexing = useRef<Promise<unknown> | null>(null);
  const searchAbort = useRef<AbortController>(null);

  const list = useCachedPromise(
    (all: boolean, pref: string) => listConvos({ all, pref }),
    [showAutomation, convosPath],
    { keepPreviousData: true, failureToastOptions: { title: "Couldn't load conversations" } },
  );

  const search = useCachedPromise(
    async (q: string, all: boolean, pref: string) => {
      const signal = searchAbort.current?.signal;
      if (!indexing.current) {
        indexing.current = (async () => {
          const toast = await showToast({ style: Toast.Style.Animated, title: "Updating search index…" });
          try {
            await searchConvos("", { all, refresh: true, limit: 1, pref });
          } catch {
            // Search what is already indexed; the next open tries again.
          } finally {
            await toast.hide();
          }
        })();
      }
      await indexing.current;
      return searchConvos(q, { all, refresh: false, pref, signal });
    },
    [query, showAutomation, convosPath],
    {
      execute: inside,
      keepPreviousData: true,
      abortable: searchAbort,
      failureToastOptions: { title: "Search failed" },
    },
  );

  const convos = list.data ?? [];
  const items: (Convo | Hit)[] = useMemo(() => {
    const src = inside ? (search.data ?? []) : convos;
    return src.filter((c) => matchesFilter(c, filter));
  }, [inside, search.data, convos, filter]);

  const missing = list.error instanceof ConvosMissing ? list.error : undefined;
  const toggleInside = () => {
    setInside((v) => !v);
    setSelectedId(null);
  };

  const renderItem = (c: Convo | Hit) => (
    <List.Item
      key={c.id}
      id={c.id}
      title={c.title}
      icon={iconFor(c, terminal)}
      keywords={inside ? undefined : keywordsFor(c)}
      accessories={[
        ...(isActive(c)
          ? [{ icon: { source: Icon.CircleFilled, tintColor: Color.Green }, tooltip: "Active now" }]
          : []),
        { text: timeLabel(c.end), tooltip: fullTime(c.end) },
      ]}
      detail={
        <Preview
          convo={c}
          selected={selectedId === c.id}
          snippet={"snippet" in c ? c.snippet : undefined}
          terminal={terminal}
          pref={convosPath}
        />
      }
      actions={
        <ConvoActions
          convo={c}
          inside={inside}
          onToggleInside={toggleInside}
          onReload={() => (inside ? search.revalidate() : list.revalidate())}
        />
      }
    />
  );

  return (
    <List
      isShowingDetail={items.length > 0}
      isLoading={list.isLoading || (inside && search.isLoading)}
      filtering={!inside}
      throttle={inside}
      searchText={inside ? query : undefined}
      onSearchTextChange={inside ? setQuery : undefined}
      onSelectionChange={setSelectedId}
      navigationTitle={inside ? "Search Inside Conversations" : "Search Conversations"}
      searchBarPlaceholder={inside ? "Search inside every conversation…" : "Search conversations…"}
      searchBarAccessory={<FilterDropdown convos={convos} onChange={setFilter} />}
    >
      {missing ? (
        <List.EmptyView
          icon={Icon.Warning}
          title={missing.found ? "convos needs an update" : "convos not found"}
          description={`${missing.message}\nRun: brew upgrade --fetch-HEAD convos`}
          actions={
            <ActionPanel>
              <Action
                title="Copy Update Command"
                icon={Icon.CopyClipboard}
                onAction={() => Clipboard.copy("brew upgrade --fetch-HEAD convos")}
              />
            </ActionPanel>
          }
        />
      ) : (
        <List.EmptyView
          icon={Icon.MagnifyingGlass}
          title={inside ? "No matches inside conversations" : "No conversations match"}
          description={inside ? "Press ⌘F to search titles instead." : "Press ⌘F to search inside them."}
          actions={
            <ActionPanel>
              <Action
                title={inside ? "Search Titles Instead" : "Search Inside Conversations"}
                icon={Icon.MagnifyingGlass}
                shortcut={{ modifiers: ["cmd"], key: "f" }}
                onAction={toggleInside}
              />
            </ActionPanel>
          }
        />
      )}
      {inside ? (
        <List.Section title="Matches" subtitle={String(items.length)}>
          {items.map(renderItem)}
        </List.Section>
      ) : (
        SECTIONS.map((sec) => {
          const rows = items.filter((c) => sectionOf(c.end) === sec);
          return rows.length ? (
            <List.Section key={sec} title={sec}>
              {rows.map(renderItem)}
            </List.Section>
          ) : null;
        })
      )}
    </List>
  );
}
