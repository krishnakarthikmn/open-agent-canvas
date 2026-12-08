/** Turn stored Claude messages into a simple chat transcript for the UI. */
import type Anthropic from "@anthropic-ai/sdk";

export type TranscriptItem =
  | { kind: "user"; text: string; images: string[] }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; name: string; summary: string; isError: boolean };

export function toTranscript(
  messages: Anthropic.MessageParam[],
  toolLog: Record<string, { summary: string; isError: boolean }> = {},
): TranscriptItem[] {
  const out: TranscriptItem[] = [];
  const toolNames = new Map<string, string>();
  for (const m of messages) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content } as const] : m.content;
    if (m.role === "user") {
      const results = blocks.filter((b) => b.type === "tool_result") as Anthropic.ToolResultBlockParam[];
      for (const r of results) {
        const text = typeof r.content === "string" ? r.content : (r.content ?? []).map((c) => ("text" in c ? c.text : "")).join(" ");
        const logged = toolLog[r.tool_use_id];
        out.push({
          kind: "tool",
          name: toolNames.get(r.tool_use_id) ?? "tool",
          summary: logged?.summary ?? text.split("\n")[0].slice(0, 160),
          isError: logged?.isError ?? Boolean(r.is_error),
        });
      }
      if (results.length) continue;
      const texts = blocks.filter((b) => b.type === "text") as Anthropic.TextBlockParam[];
      const images = texts
        .flatMap((t) => [...t.text.matchAll(/uploaded at (\/api\/uploads\/[\w.-]+)/g)].map((x) => x[1]));
      // First text block is the injected canvas context; the last is what the person typed.
      out.push({ kind: "user", text: texts.at(-1)?.text ?? "", images });
    } else {
      for (const b of blocks) {
        if (b.type === "text" && b.text.trim()) out.push({ kind: "assistant", text: b.text });
        if (b.type === "tool_use") toolNames.set(b.id, b.name);
      }
    }
  }
  return out;
}
