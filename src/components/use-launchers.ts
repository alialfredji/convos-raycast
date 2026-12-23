import { environment } from "@raycast/api";
import { useLocalStorage } from "@raycast/utils";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { useState } from "react";
import { loadLaunchers, saveLauncherPlace, type Launcher, type LauncherPlace } from "../lib/launchers";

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
    remember: (l: Launcher, dir: string) => last.setValue({ ...(last.value ?? {}), [dir]: l.id }),
    setPlace(l: Launcher, place: LauncherPlace) {
      saveLauncherPlace(LAUNCHERS_FILE, l.id, place);
      setLoaded(loadLaunchers(LAUNCHERS_FILE));
    },
    reload: () => setLoaded(loadLaunchers(LAUNCHERS_FILE)),
  };
}

export function editLaunchers() {
  // -t: the default text editor, whatever opens .json files.
  execFile("/usr/bin/open", ["-t", LAUNCHERS_FILE]);
}
