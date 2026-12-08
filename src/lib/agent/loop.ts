/**
 * The agent loop: a manual Claude tool-use loop with streaming.
 *
 * Why manual (not a framework): the canvas needs control at every step.
 * Each tool call mutates shared state and streams a snapshot to the UI, plan
 * mode and widget focus are enforced in code, and history is append-only so
 * Claude's thinking blocks stay valid across turns.
 */
import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { appendMessages, appendToolLog, getCanvas, getMessages, type ToolLog } from "../canvas/store";
import { callMcpTool, mcpTools } from "../mcp/manager";
import { readUpload } from "../uploads";
import type { Emit } from "./events";
import { SYSTEM_PROMPT, turnContext } from "./prompt";
import { BUILTIN_TOOL_DEFS, runBuiltinTool, type ToolContext } from "./tools";

export interface RunInput {
  canvasId: string;
  text: string;
  mode: "plan" | "build";
  focusWidgetId?: string;
  /** Upload names (from /api/uploads) to show the model as images. */
  images?: string[];
  signal?: AbortSignal;
  emit: Emit;
}

/** The subset of the SDK stream the loop uses, so tests can script a fake model. */
export interface ModelStream extends AsyncIterable<Anthropic.MessageStreamEvent> {
  finalMessage(): Promise<Anthropic.Message>;
}
export type StreamFn = (params: Anthropic.MessageStreamParams, signal?: AbortSignal) => ModelStream;

let client: Anthropic | null = null;
const defaultStream: StreamFn = (params, signal) => {
  client ??= new Anthropic();
  return client.messages.stream(params, { signal });
};

export const config = () => ({
  model: process.env.AGENT_MODEL || "claude-opus-5-5",
  effort: (process.env.AGENT_EFFORT || "medium") as "low" | "medium" | "high" | "xhigh" | "max",
  maxSteps: Number(process.env.AGENT_MAX_STEPS || 24),
  thinking: process.env.AGENT_THINKING !== "off",
});

export async function runAgent(input: RunInput, stream: StreamFn = defaultStream): Promise<void> {
  const { emit } = input;
  const cfg = config();
  const canvas = getCanvas(input.canvasId);
  if (!canvas) throw new Error("Canvas not found");
  const focus = input.focusWidgetId ? canvas.widgets.find((w) => w.id === input.focusWidgetId) : undefined;

  const userContent: Anthropic.ContentBlockParam[] = [
    { type: "text", text: turnContext({ canvas, mode: input.mode, focus }) },
  ];
  for (const name of input.images ?? []) {
    const img = readUpload(name);
    if (img) {
      userContent.push({
        type: "image",
        source: {
          type: "base64",
          media_type: img.mediaType as "image/png",
          data: img.buf.toString("base64"),
        },
      });
      userContent.push({ type: "text", text: `(The image above is uploaded at /api/uploads/${name}.)` });
    }
  }
  userContent.push({ type: "text", text: input.text });

  const history = getMessages(input.canvasId);
  const turn: Anthropic.MessageParam[] = [{ role: "user", content: userContent }];

  const mcp = await mcpTools().catch(() => ({ tools: [], resolve: new Map() }));
  const tools = [...BUILTIN_TOOL_DEFS, ...mcp.tools.sort((a, b) => a.name.localeCompare(b.name))];
  const ctx: ToolContext = {
    canvasId: input.canvasId,
    mode: input.mode,
    focusWidgetId: focus?.id,
    emit,
  };

  const toolLog: ToolLog = {};
  let stopReason = "end_turn";
  let retries = 0;
  try {
    for (let step = 0; step < cfg.maxSteps; step++) {
      const params: Anthropic.MessageStreamParams = {
        model: cfg.model,
        max_tokens: 64000,
        system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        tools,
        messages: [...history, ...turn],
        ...(cfg.thinking ? { thinking: { type: "adaptive", display: "summarized" } as const } : {}),
        ...(cfg.effort ? { output_config: { effort: cfg.effort } } : {}),
      };

      const s = stream(params, input.signal);
      let messageId: string | null = null;
      let message: Anthropic.Message;
      try {
        for await (const ev of s) {
          if (ev.type === "content_block_start") {
            if (ev.content_block.type === "text") {
              messageId = randomUUID();
              emit({ type: "TEXT_MESSAGE_START", messageId });
            } else if (ev.content_block.type === "tool_use") {
              emit({ type: "TOOL_CALL_START", toolCallId: ev.content_block.id, toolName: ev.content_block.name });
            }
          } else if (ev.type === "content_block_delta") {
            if (ev.delta.type === "text_delta" && messageId) {
              emit({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: ev.delta.text });
            } else if (ev.delta.type === "thinking_delta") {
              emit({ type: "THINKING_CONTENT", delta: ev.delta.thinking });
            }
          } else if (ev.type === "content_block_stop" && messageId) {
            emit({ type: "TEXT_MESSAGE_END", messageId });
            messageId = null;
          }
        }
        message = await s.finalMessage();
        retries = 0;
      } catch (err) {
        // API errors are real failures. Anything else (an unparseable streamed
        // tool input, a dropped connection) is retried a couple of times.
        if (err instanceof Anthropic.APIError || input.signal?.aborted || retries++ >= 2) throw err;
        continue;
      }

      stopReason = message.stop_reason ?? "end_turn";
      const toolUses = message.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");

      if (stopReason === "refusal") {
        turn.push({ role: "assistant", content: message.content.filter((b) => b.type !== "tool_use") });
        emitNote(emit, "The model declined this request. Try rephrasing it.");
        break;
      }

      if (!toolUses.length) {
        turn.push({ role: "assistant", content: message.content });
        if (stopReason === "max_tokens") emitNote(emit, "(Reply cut off at the output limit.)");
        break;
      }

      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        emit({ type: "TOOL_CALL_END", toolCallId: tu.id });
        if (stopReason === "max_tokens") {
          // The last tool input may be truncated: never run it.
          results.push({
            type: "tool_result",
            tool_use_id: tu.id,
            is_error: true,
            content: "Your output hit the token limit before this call was complete. Retry with a smaller input.",
          });
          continue;
        }
        const outcome = tu.name.startsWith("mcp__")
          ? await runMcp(tu, mcp.resolve)
          : await runBuiltinTool(tu.name, tu.input, ctx);
        toolLog[tu.id] = { summary: outcome.summary, isError: Boolean(outcome.isError) };
        emit({
          type: "TOOL_CALL_RESULT",
          toolCallId: tu.id,
          summary: outcome.summary,
          isError: Boolean(outcome.isError),
        });
        results.push({
          type: "tool_result",
          tool_use_id: tu.id,
          content: outcome.content,
          ...(outcome.isError ? { is_error: true } : {}),
        });
      }
      // Assistant tool calls and their results are appended together, so the
      // saved history is always a valid conversation even if the run aborts.
      turn.push({ role: "assistant", content: message.content }, { role: "user", content: results });

      if (step === cfg.maxSteps - 1) {
        stopReason = "max_steps";
        emitNote(emit, `Stopped after ${cfg.maxSteps} steps. Say "continue" to keep going.`);
      }
    }
  } catch (err) {
    stopReason = "error";
    emit({ type: "RUN_ERROR", message: friendlyError(err) });
  } finally {
    // A run that failed before Claude replied leaves no trace, so a retry
    // does not stack two copies of the same question.
    if (turn.length > 1) {
      appendMessages(input.canvasId, turn);
      appendToolLog(input.canvasId, toolLog);
    }
    emit({ type: "RUN_FINISHED", stopReason });
  }
}

async function runMcp(tu: Anthropic.ToolUseBlock, resolve: Map<string, { server: string; tool: string }>) {
  const target = resolve.get(tu.name);
  if (!target) return { content: `Unknown MCP tool ${tu.name}`, isError: true, summary: `Unknown tool ${tu.name}` };
  try {
    const r = await callMcpTool(target.server, target.tool, (tu.input ?? {}) as Record<string, unknown>);
    return { content: r.content, isError: r.isError, summary: `${target.server}: ${target.tool}` };
  } catch (e) {
    const msg = (e as Error).message;
    return { content: msg, isError: true, summary: `${target.server}: ${msg.slice(0, 120)}` };
  }
}

function emitNote(emit: Emit, text: string) {
  const messageId = randomUUID();
  emit({ type: "TEXT_MESSAGE_START", messageId });
  emit({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: text });
  emit({ type: "TEXT_MESSAGE_END", messageId });
}

export function friendlyError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return "Claude rejected the credentials. Set ANTHROPIC_API_KEY in .env.local (or run `ant auth login`) and restart.";
  }
  if (err instanceof Anthropic.RateLimitError) return "Rate limited by the Claude API. Wait a moment and retry.";
  if (err instanceof Anthropic.NotFoundError) return `Model not found. Check AGENT_MODEL (currently ${config().model}).`;
  if (err instanceof Anthropic.APIError) return `Claude API error ${err.status ?? ""}: ${err.message}`;
  const msg = (err as Error)?.message ?? String(err);
  if (/api key|apiKey|credentials/i.test(msg)) {
    return "No Claude credentials found. Set ANTHROPIC_API_KEY in .env.local (or run `ant auth login`) and restart.";
  }
  return msg;
}
