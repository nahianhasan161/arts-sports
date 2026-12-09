/**
 * WebMCP: the browser API through which a page offers "tools" (named actions
 * with a JSON-schema input) to the AI assistant built into the browser.
 * Draft W3C standard; Chrome only so far, behind a flag / origin trial.
 *
 * The API is still moving, so this file is the only place that touches it:
 *  - the entry point was `navigator.modelContext`, the 2026 drafts moved it to
 *    `document.modelContext` (Chrome 150 deprecates the old name): try both;
 *  - `registerTool()` has returned an `{ unregister }` handle, nothing (with
 *    `unregisterTool(name)` to undo it) and taken `{ signal }`: all handled;
 *  - the first drafts only had `provideContext({ tools })` / `clearContext()`.
 * No polyfill on purpose: without the browser's own permission prompts an
 * injected agent could drive the page unchecked.
 */

export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

export interface WebMcpTool {
  name: string;
  /** What the agent reads to decide when to call it. */
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
  execute: (input: Record<string, unknown>) => Promise<ToolResult>;
}

interface ModelContext {
  registerTool?: (tool: WebMcpTool, options?: { signal?: AbortSignal }) => unknown;
  unregisterTool?: (name: string) => void;
  provideContext?: (ctx: { tools: WebMcpTool[] }) => void;
  clearContext?: () => void;
}

/** The browser's model context, or null when it has none (every browser but a recent Chrome with it switched on). */
export function getModelContext(): ModelContext | null {
  if (typeof window === "undefined") return null;
  const d = document as Document & { modelContext?: ModelContext };
  const n = navigator as Navigator & { modelContext?: ModelContext };
  const mc = d.modelContext ?? n.modelContext ?? null;
  return mc && (typeof mc.registerTool === "function" || typeof mc.provideContext === "function") ? mc : null;
}

/** Registers the tools; returns a function that takes them away again. */
export function registerTools(mc: ModelContext, tools: WebMcpTool[]): () => void {
  if (typeof mc.registerTool !== "function") {
    mc.provideContext?.({ tools });
    return () => mc.clearContext?.();
  }
  const abort = new AbortController();
  const undo: (() => void)[] = [];
  for (const tool of tools) {
    try {
      const handle = mc.registerTool(tool, { signal: abort.signal }) as { unregister?: () => void } | undefined;
      if (handle && typeof handle.unregister === "function") undo.push(() => handle.unregister!());
      else if (typeof mc.unregisterTool === "function") undo.push(() => mc.unregisterTool!(tool.name));
    } catch (err) {
      // A name already taken (hot reload) or a schema this browser refuses: skip that one tool.
      console.warn(`[webmcp] could not register ${tool.name}:`, err);
    }
  }
  return () => {
    abort.abort();
    for (const fn of undo) {
      try {
        fn();
      } catch {
        // Already gone.
      }
    }
  };
}

/** A tool answer: JSON the agent can read. */
export function ok(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

/** A tool error the agent can explain to the shopper. */
export function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}
