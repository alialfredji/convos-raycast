import { showHUD } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";
import { listConvos } from "./lib/convos";
import { resumeWhereStarted } from "./lib/launch";
import { prefs } from "./lib/prefs";

export default async function Command() {
  const { terminal, convosPath } = prefs();
  try {
    const [latest] = await listConvos({ limit: 1, pref: convosPath });
    if (!latest) {
      await showHUD("No conversations found");
      return;
    }
    const r = await resumeWhereStarted(latest, terminal, convosPath);
    await showHUD(`${r.message}: ${latest.title}`);
  } catch (e) {
    await showFailureToast(e, { title: "Couldn't resume the last conversation" });
  }
}
