import { Action, ActionPanel, Clipboard, Color, Icon, List, Toast, showToast } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useMemo, useRef, useState } from "react";
import { ConvoActions } from "./components/actions";
import { FindView } from "./components/find-view";
import { Preview, iconFor } from "./components/preview";
import { ConvosMissing, listConvos, searchConvos } from "./lib/convos";
import { SECTIONS, fullTime, isActive, keywordsFor, sectionOf, timeLabel, toolLabel } from "./lib/format";
import { prefs } from "./lib/prefs";
import type { Convo, Hit } from "./lib/types";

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

  // Ask Claude to find it by meaning. Opens with what's typed so far.
  const askAction = (
    <Action.Push
      title="Ask Claude to Find It"
      icon={Icon.Stars}
      shortcut={{ modifiers: ["cmd"], key: "j" }}
      target={<FindView query={query.trim()} />}
    />
  );
  const askRow = query.trim() ? (
    <List.Section title="Ask Claude">
      <List.Item
        id="__ask"
        icon={{ source: Icon.Stars, tintColor: Color.Purple }}
        title={`Ask Claude: “${query.trim()}”`}
        subtitle="Finds sessions by meaning, about 15 s"
        keywords={[query]}
        detail={
          <List.Item.Detail markdown="Claude searches your sessions with convos (read-only) and lists the best matches, each with a line on why it fits." />
        }
        actions={
          <ActionPanel>
            <Action.Push title="Ask Claude" icon={Icon.Stars} target={<FindView query={query.trim()} />} />
          </ActionPanel>
        }
      />
    </List.Section>
  ) : null;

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
          extra={<ActionPanel.Section>{askAction}</ActionPanel.Section>}
        />
      }
    />
  );

  return (
    <List
      isShowingDetail={items.length > 0 || query.trim().length > 0}
      isLoading={list.isLoading || (inside && search.isLoading)}
      filtering={!inside}
      throttle={inside}
      searchText={query}
      onSearchTextChange={setQuery}
      onSelectionChange={setSelectedId}
      navigationTitle={inside ? "Search Inside AI Sessions" : "Search AI Sessions"}
      searchBarPlaceholder={inside ? "Search inside every session…" : "Search AI sessions, or describe one for Claude…"}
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
              {askAction}
            </ActionPanel>
          }
        />
      )}
      {askRow}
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
