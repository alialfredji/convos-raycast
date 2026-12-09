// Shapes printed by the convos CLI (convos 0.6+). Keep in step with convos/export.ts.

export type Origin = "terminal" | "orca" | "desktop" | "vscode" | "automation";

export interface Convo {
  id: string;
  tool: string; // claude, opencode, omp, cursor, copilot-cli, copilot-vscode, codex
  dir: string;
  title: string;
  firstPrompt: string;
  start: number;
  end: number;
  msgCount: number;
  file: string;
  origin?: Origin;
  entrypoint?: string;
  appSessionId?: string;
  appLink?: string;
}

export interface Hit extends Convo {
  snippet: string;
  score: number;
}

export interface ToolCall {
  name: string;
  input: unknown;
}

export interface Turn {
  role: "user" | "assistant";
  text: string;
  tools?: ToolCall[];
}

export interface ResumeCmd {
  argv: string[];
  shell: string;
}

export type TerminalApp = "warp" | "iterm" | "terminal";
