import { getPreferenceValues } from "@raycast/api";
import { pickTerminal } from "./launch";
import type { TerminalApp } from "./types";

interface Prefs {
  terminal?: string;
  showAutomation?: boolean;
  convosPath?: string;
}

export function prefs(): { terminal: TerminalApp; showAutomation: boolean; convosPath: string } {
  const p = getPreferenceValues<Prefs>();
  return {
    terminal: pickTerminal(p.terminal),
    showAutomation: Boolean(p.showAutomation),
    convosPath: p.convosPath?.trim() ?? "",
  };
}
