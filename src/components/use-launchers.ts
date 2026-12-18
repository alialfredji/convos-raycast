import { Toast, environment, showHUD, showToast } from "@raycast/api";
import { showFailureToast, useLocalStorage } from "@raycast/utils";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { useState } from "react";
import { startSession } from "../lib/launch";
import { loadLaunchers, type Launcher, type PermissionMode } from "../lib/launchers";
import { prefs } from "../lib/prefs";

export const LAUNCHERS_FILE = join(environment.supportPath, "launchers.json");

export function useLaunchers() {
  const [{ launchers, problems }, setLoaded] = useState(() => loadLaunchers(LAUNCHERS_FILE));
  const def = useLocalStorage<string>("default-launcher", "");
  const last = useLocalStorage<Record<string, string>>("last-launcher", {});
  const byId = (id?: string) => launchers.find((l) => l.id === id);
  const defaultLauncher = byId(def.value) ?? launchers[0];
  return {
    launchers,
    problems,
    isLoading: def.isLoading || last.isLoading,
    defaultLauncher,
    setDefault: (l: Launcher) => def.setValue(l.id),
    lastFor: (dir: string) => byId(last.value?.[dir]),
    async start(l: Launcher, dir: string, mode: PermissionMode, message = "") {
      const toast = await showToast({ style: Toast.Style.Animated, title: "Starting…" });
      try {
        const r = await startSession(l, dir, mode, message, prefs().terminal);
        await last.setValue({ ...(last.value ?? {}), [dir]: l.id });
        await toast.hide();
        await showHUD(r.message); // also closes Raycast
      } catch (e) {
        await toast.hide();
        await showFailureToast(e, { title: `Couldn't start ${l.title}` });
      }
    },
    reload: () => setLoaded(loadLaunchers(LAUNCHERS_FILE)),
  };
}

export function editLaunchers() {
  // -t: the default text editor, whatever opens .json files.
  execFile("/usr/bin/open", ["-t", LAUNCHERS_FILE]);
}
