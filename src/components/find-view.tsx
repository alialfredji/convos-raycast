import { Action, ActionPanel, Color, Icon, List } from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useRef, useState } from "react";
import { listConvos, searchConvos } from "../lib/convos";
import { runFinder } from "../lib/finder";
import { fullTime, timeLabel } from "../lib/format";
import { prefs } from "../lib/prefs";
import type { Convo } from "../lib/types";
import { ConvoActions } from "./actions";
import { Preview, iconFor } from "./preview";

interface Match {
  convo: Convo;
  why: string;
}

// Ask Claude to find sessions from a plain-words description.
export function FindView(props: { query: string }) {
  const { terminal, convosPath, finderModel } = prefs();
  const [draft, setDraft] = useState(props.query);
  const [asked, setAsked] = useState(props.query.trim());
  const [steps, setSteps] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const abortable = useRef<AbortController>(null);

  const { data, isLoading, error, revalidate } = usePromise(
    async (question: string, model: string, pref: string): Promise<Match[]> => {
      setSteps([]);
      const signal = abortable.current?.signal;
      // New sessions become searchable first. A failed refresh still searches the old index.
      await searchConvos("", { all: true, refresh: true, limit: 1, pref, signal }).catch((e) => {
        if ((e as Error).name === "AbortError") throw e;
      });
      const found = await runFinder(question, {
        model,
        signal,
        onStep: (s) => setSteps((prev) => [...prev, s]),
      });
      const byId = new Map((await listConvos({ all: true, pref })).map((c) => [c.id, c]));
      return found.flatMap((f) => {
        const convo = byId.get(f.id);
        return convo ? [{ convo, why: f.why }] : [];
      });
    },
    [asked, finderModel, convosPath],
    { execute: asked.length > 0, abortable, failureToastOptions: { title: "Claude couldn't search" } },
  );

  const ask = () => {
    const q = draft.trim();
    if (!q) return;
    if (q === asked) revalidate();
    else setAsked(q);
  };
  const changed = draft.trim() && draft.trim() !== asked;
  const askAction = (
    <Action
      title={changed || !asked ? "Ask Claude" : "Ask Again"}
      icon={Icon.Stars}
      shortcut={changed || !asked ? undefined : { modifiers: ["cmd"], key: "r" }}
      onAction={ask}
    />
  );
  const results = isLoading ? [] : (data ?? []);
  const model = finderModel === "sonnet" ? "Sonnet" : "Haiku";

  return (
    <List
      isLoading={isLoading}
      isShowingDetail={results.length > 0}
      filtering={false}
      searchText={draft}
      onSearchTextChange={setDraft}
      onSelectionChange={setSelectedId}
      navigationTitle="Find AI Session with Claude"
      searchBarPlaceholder="Describe the session, then press Enter…"
    >
      {(changed || !asked) && (
        <List.Section title="Ask Claude">
          <List.Item
            id="__ask"
            icon={{ source: Icon.Stars, tintColor: Color.Purple }}
            title={draft.trim() ? `Ask Claude: “${draft.trim()}”` : "Type what you remember about the session"}
            subtitle={draft.trim() ? `${model} searches your sessions, about 15 s` : undefined}
            detail={
              <List.Item.Detail markdown="Claude reads your sessions with convos (read-only) and lists the best matches." />
            }
            actions={draft.trim() ? <ActionPanel>{askAction}</ActionPanel> : undefined}
          />
        </List.Section>
      )}
      {isLoading && (
        <List.Section title="Claude Is Looking…" subtitle={asked}>
          {steps.length === 0 ? (
            <List.Item id="__start" icon={Icon.Clock} title="Updating the search index and starting Claude…" />
          ) : (
            steps.map((s, i) => (
              <List.Item
                key={i}
                id={`__step${i}`}
                icon={{ source: Icon.MagnifyingGlass, tintColor: Color.SecondaryText }}
                title={s}
                subtitle="convos"
              />
            ))
          )}
        </List.Section>
      )}
      {!isLoading && results.length > 0 && (
        <List.Section title={`Claude Found ${results.length}`} subtitle={asked}>
          {results.map(({ convo: c, why }) => (
            <List.Item
              key={c.id}
              id={c.id}
              icon={iconFor(c, terminal)}
              title={c.title}
              accessories={[{ text: timeLabel(c.end), tooltip: fullTime(c.end) }]}
              detail={
                <Preview
                  convo={c}
                  selected={selectedId === c.id}
                  snippet={why ? `Why: ${why}` : undefined}
                  terminal={terminal}
                  pref={convosPath}
                />
              }
              actions={<ConvoActions convo={c} extra={<ActionPanel.Section>{askAction}</ActionPanel.Section>} />}
            />
          ))}
        </List.Section>
      )}
      {!isLoading && asked && (
        <List.EmptyView
          icon={error ? Icon.Warning : Icon.MagnifyingGlass}
          title={error ? "Claude couldn't search" : "Claude found nothing that fits"}
          description={error ? error.message : "Try other words: a file, a tool, a folder or roughly when."}
          actions={<ActionPanel>{askAction}</ActionPanel>}
        />
      )}
    </List>
  );
}
