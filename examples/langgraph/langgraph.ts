/**
 * Alternative engine: the same tools and prompt, run by a LangGraph agent
 * (LangChain v1 `createAgent`, which builds a LangGraph graph). Drop-in for
 * runAgent in app/api/agent/route.ts.
 */
import { randomUUID } from "node:crypto";
import { createAgent, tool } from "langchain";
import { ChatAnthropic } from "@langchain/anthropic";
import { MemorySaver } from "@langchain/langgraph";
import { getCanvas } from "../canvas/store";
import type { RunInput } from "./loop";
import { SYSTEM_PROMPT, turnContext } from "./prompt";
import { TOOLS, runBuiltinTool, type ToolContext } from "./tools";

// One checkpointer per server process; swap for a Postgres checkpointer in production.
const checkpointer = new MemorySaver();

export async function runLangGraphAgent(input: RunInput): Promise<void> {
  const { emit } = input;
  const canvas = getCanvas(input.canvasId);
  if (!canvas) throw new Error("Canvas not found");
  const focus = input.focusWidgetId ? canvas.widgets.find((w) => w.id === input.focusWidgetId) : undefined;
  const ctx: ToolContext = { canvasId: canvas.id, mode: input.mode, focusWidgetId: focus?.id, emit };

  // Reuse the starter's tools unchanged: same zod schemas, same canvas rules.
  const tools = Object.entries(TOOLS).map(([name, def]) =>
    tool(
      async (args: unknown) => {
        const callId = randomUUID();
        emit({ type: "TOOL_CALL_START", toolCallId: callId, toolName: name });
        const out = await runBuiltinTool(name, args, ctx);
        emit({ type: "TOOL_CALL_RESULT", toolCallId: callId, summary: out.summary, isError: Boolean(out.isError) });
        const text = typeof out.content === "string" ? out.content : JSON.stringify(out.content);
        return out.isError ? `Error: ${text}` : text;
      },
      { name, description: def.description, schema: def.input },
    ),
  );

  const agent = createAgent({
    model: new ChatAnthropic({ model: process.env.AGENT_MODEL || "claude-opus-5-5" }),
    tools,
    systemPrompt: SYSTEM_PROMPT,
    checkpointer,
  });

  const content = `${turnContext({ canvas, mode: input.mode, focus })}\n\n${input.text}`;
  const stream = await agent.stream(
    { messages: [{ role: "user", content }] },
    { streamMode: "messages", configurable: { thread_id: canvas.id }, signal: input.signal },
  );

  let messageId: string | null = null;
  try {
    for await (const [chunk] of stream) {
      // Anthropic chunks carry content blocks; keep only the text deltas.
      const text =
        typeof chunk.content === "string"
          ? chunk.content
          : chunk.content.map((b) => (b.type === "text" && typeof b.text === "string" ? b.text : "")).join("");
      if (chunk.getType() !== "ai" || !text) continue;
      if (!messageId) {
        messageId = randomUUID();
        emit({ type: "TEXT_MESSAGE_START", messageId });
      }
      emit({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: text });
    }
    if (messageId) emit({ type: "TEXT_MESSAGE_END", messageId });
    emit({ type: "RUN_FINISHED", stopReason: "end_turn" });
  } catch (err) {
    emit({ type: "RUN_ERROR", message: (err as Error).message });
    emit({ type: "RUN_FINISHED", stopReason: "error" });
  }
}
