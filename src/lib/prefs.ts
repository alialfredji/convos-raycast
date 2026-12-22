import { getPreferenceValues } from "@raycast/api";
import { pickTerminal } from "./launch";
import { isPermissionMode, type PermissionMode } from "./launchers";
import { orcaBin } from "./orca";
import type { TerminalApp } from "./types";
import { isPlace, type Place } from "./work";

interface Prefs {
  terminal?: string;
  showAutomation?: boolean;
  convosPath?: string;
  defaultPermission?: string;
  finderModel?: string;
  workPlace?: string;
  readFirst?: boolean;
}

export function prefs(): {
  terminal: TerminalApp;
  showAutomation: boolean;
  convosPath: string;
  defaultPermission: PermissionMode;
  finderModel: string;
  workPlace: Place;
  readFirst: boolean;
} {
  const p = getPreferenceValues<Prefs>();
  const place = isPlace(p.workPlace) ? p.workPlace : "orca";
  return {
    terminal: pickTerminal(p.terminal),
    showAutomation: Boolean(p.showAutomation),
    convosPath: p.convosPath?.trim() ?? "",
    defaultPermission: isPermissionMode(p.defaultPermission) ? p.defaultPermission : "bypassPermissions",
    finderModel: p.finderModel === "sonnet" ? "sonnet" : "haiku",
    workPlace: place === "orca" && !orcaBin() ? "terminal" : place,
    readFirst: p.readFirst ?? true,
  };
}
