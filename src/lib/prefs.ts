import { getPreferenceValues } from "@raycast/api";
import { pickTerminal } from "./launch";
import { isPermissionMode, type PermissionMode } from "./launchers";
import type { TerminalApp } from "./types";

interface Prefs {
  terminal?: string;
  showAutomation?: boolean;
  convosPath?: string;
  defaultPermission?: string;
  finderModel?: string;
}

export function prefs(): {
  terminal: TerminalApp;
  showAutomation: boolean;
  convosPath: string;
  defaultPermission: PermissionMode;
  finderModel: string;
} {
  const p = getPreferenceValues<Prefs>();
  return {
    terminal: pickTerminal(p.terminal),
    showAutomation: Boolean(p.showAutomation),
    convosPath: p.convosPath?.trim() ?? "",
    defaultPermission: isPermissionMode(p.defaultPermission) ? p.defaultPermission : "bypassPermissions",
    finderModel: p.finderModel === "sonnet" ? "sonnet" : "haiku",
  };
}
