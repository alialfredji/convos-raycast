import { Detail } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { transcript } from "../lib/convos";
import { fullTime, opensIn, shortDir, toolLabel, transcriptMarkdown } from "../lib/format";
import { prefs } from "../lib/prefs";
import type { Convo } from "../lib/types";
import { ConvoActions } from "./actions";

export function ConversationView({ convo: c }: { convo: Convo }) {
  const { terminal, convosPath } = prefs();
  const { data, isLoading, error } = useCachedPromise((id: string) => transcript(id, { pref: convosPath }), [c.id]);

  const markdown = error
    ? `# ${c.title}\n\nCouldn't read this conversation.\n\n\`${error.message}\``
    : data
      ? transcriptMarkdown(c, data)
      : `# ${c.title}\n\n_Loading…_`;

  return (
    <Detail
      navigationTitle={c.title}
      isLoading={isLoading}
      markdown={markdown}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="Opens In" text={opensIn(c, terminal)} />
          <Detail.Metadata.Label title="Tool" text={toolLabel(c.tool)} />
          <Detail.Metadata.Label title="Folder" text={shortDir(c.dir)} />
          <Detail.Metadata.Label title="Started" text={fullTime(c.start)} />
          <Detail.Metadata.Label title="Last Active" text={fullTime(c.end)} />
          <Detail.Metadata.Label title="Messages" text={String(c.msgCount)} />
          <Detail.Metadata.Label title="Session ID" text={c.id} />
        </Detail.Metadata>
      }
      actions={<ConvoActions convo={c} inDetail />}
    />
  );
}
