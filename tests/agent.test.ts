/**
 * Drives the real agent loop and tools against the demo database with a
 * scripted fake model, so the whole pipeline is tested without an API key.
 */
import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import type { AgentEvent } from "@/lib/agent/events";
import { runAgent, type ModelStream, type StreamFn } from "@/lib/agent/loop";
import { createCanvas, getCanvas, getMessages } from "@/lib/canvas/store";

type Block = { type: "text"; text: string } | { type: "tool_use"; name: string; input: unknown };

function scripted(turns: Block[][]): { fn: StreamFn; calls: Anthropic.MessageStreamParams[] } {
  const calls: Anthropic.MessageStreamParams[] = [];
  let n = 0;
  const fn: StreamFn = (params) => {
    calls.push(structuredClone(params));
    const blocks = turns[n++] ?? [{ type: "text", text: "done" }];
    const content = blocks.map((b, i) =>
      b.type === "text"
        ? { type: "text" as const, text: b.text, citations: null }
        : { type: "tool_use" as const, id: `tu_${n}_${i}`, name: b.name, input: b.input, caller: { type: "direct" } },
    ) as unknown as Anthropic.ContentBlock[];
    const message = {
      id: `msg_${n}`,
      type: "message",
      role: "assistant",
      model: "fake",
      content,
      stop_reason: blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn",
      stop_sequence: null,
      usage: {},
    } as unknown as Anthropic.Message;
    const events: Anthropic.MessageStreamEvent[] = [];
    content.forEach((c, index) => {
      events.push({ type: "content_block_start", index, content_block: c } as Anthropic.MessageStreamEvent);
      if (c.type === "text") {
        events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: c.text } } as Anthropic.MessageStreamEvent);
      }
      events.push({ type: "content_block_stop", index } as Anthropic.MessageStreamEvent);
    });
    const stream: ModelStream = {
      async *[Symbol.asyncIterator]() {
        yield* events;
      },
      finalMessage: async () => message,
    };
    return stream;
  };
  return { fn, calls };
}

const pipelineWidget = {
  type: "chart",
  title: "Won revenue by segment",
  size: "m",
  source: "demo",
  query:
    "SELECT a.segment, SUM(o.amount) AS won FROM opportunities o JOIN accounts a ON a.id = o.account_id WHERE o.is_won = 1 AND ({{region}} IS NULL OR a.region = {{region}}) GROUP BY 1 ORDER BY 2 DESC",
  chartType: "bar",
  x: "segment",
  y: ["won"],
};

describe("agent loop", () => {
  it("explores, sets filters, self-corrects a bad widget, and streams state", async () => {
    const canvas = createCanvas("Test");
    const events: AgentEvent[] = [];
    const { fn, calls } = scripted([
      [
        { type: "text", text: "Let me look at your data." },
        { type: "tool_use", name: "list_sources", input: {} },
        { type: "tool_use", name: "describe_source", input: { source: "demo" } },
      ],
      [
        {
          type: "tool_use",
          name: "set_filters",
          input: {
            filters: [
              { id: "region", label: "Region", kind: "select", source: "demo", optionsQuery: "SELECT DISTINCT region FROM accounts ORDER BY 1" },
            ],
          },
        },
        { type: "tool_use", name: "add_widget", input: { widget: { ...pipelineWidget, y: ["revenue"] } } },
      ],
      [{ type: "tool_use", name: "add_widget", input: { widget: pipelineWidget } }],
      [{ type: "text", text: "Enterprise leads won revenue." }],
    ]);

    await runAgent({ canvasId: canvas.id, text: "Show won revenue by segment", mode: "build", emit: (e) => events.push(e) }, fn);

    const after = getCanvas(canvas.id)!;
    expect(after.filters.map((f) => f.id)).toEqual(["region"]);
    expect(after.widgets).toHaveLength(1);
    expect(after.widgets[0]).toMatchObject({ title: "Won revenue by segment", createdBy: "agent" });
    expect(after.layout).toHaveLength(1);

    const results = events.filter((e) => e.type === "TOOL_CALL_RESULT");
    expect(results.map((r) => r.isError)).toEqual([false, false, false, true, false]);
    expect(results[3].summary).toMatch(/does not return column\(s\) revenue/);
    expect(events.some((e) => e.type === "STATE_SNAPSHOT")).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "RUN_FINISHED", stopReason: "end_turn" });

    // The error was fed back to the model, which is what lets it self-correct.
    const third = calls[2].messages.at(-1)!;
    expect(JSON.stringify(third.content)).toContain("does not return column");

    // History alternates user/assistant and ends with the final answer.
    const history = getMessages(canvas.id);
    expect(history.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant", "user", "assistant"]);
    // Every request carries identical tools and system prompt (cache-friendly).
    expect(new Set(calls.map((c) => JSON.stringify([c.system, c.tools]))).size).toBe(1);
  });

  it("blocks canvas edits in plan mode and records the proposed plan", async () => {
    const canvas = createCanvas("Plan");
    const events: AgentEvent[] = [];
    const { fn } = scripted([
      [{ type: "tool_use", name: "add_widget", input: { widget: pipelineWidget } }],
      [
        {
          type: "tool_use",
          name: "propose_plan",
          input: { goal: "Revenue mix", steps: [{ title: "Won by segment", widgetType: "chart", rationale: "Where revenue comes from" }] },
        },
      ],
      [{ type: "text", text: "Here's the plan." }],
    ]);
    await runAgent({ canvasId: canvas.id, text: "Plan a revenue canvas", mode: "plan", emit: (e) => events.push(e) }, fn);
    const after = getCanvas(canvas.id)!;
    expect(after.widgets).toHaveLength(0);
    expect(after.plan?.status).toBe("proposed");
    expect(events.find((e) => e.type === "TOOL_CALL_RESULT")).toMatchObject({ isError: true });
    expect(events.some((e) => e.type === "CUSTOM" && e.name === "plan_proposed")).toBe(true);
  });

  it("only lets the agent change the widget the person pointed at", async () => {
    const canvas = createCanvas("Focus");
    const { fn: build } = scripted([
      [
        { type: "tool_use", name: "set_filters", input: { filters: [{ id: "region", label: "Region", kind: "text" }] } },
        { type: "tool_use", name: "add_widget", input: { widget: pipelineWidget } },
        { type: "tool_use", name: "add_widget", input: { widget: { ...pipelineWidget, title: "Second" } } },
      ],
    ]);
    await runAgent({ canvasId: canvas.id, text: "build", mode: "build", emit: () => {} }, build);
    const [first, second] = getCanvas(canvas.id)!.widgets;
    const layoutBefore = getCanvas(canvas.id)!.layout;

    const events: AgentEvent[] = [];
    const { fn: edit, calls } = scripted([
      [
        { type: "tool_use", name: "update_widget", input: { id: second.id, patch: { chartType: "pie" } } },
        { type: "tool_use", name: "update_widget", input: { id: first.id, patch: { chartType: "line" } } },
      ],
    ]);
    await runAgent(
      { canvasId: canvas.id, text: "make it a line chart", mode: "build", focusWidgetId: first.id, emit: (e) => events.push(e) },
      edit,
    );
    const after = getCanvas(canvas.id)!;
    expect(after.widgets.find((w) => w.id === first.id)).toMatchObject({ chartType: "line", version: 2 });
    expect(after.widgets.find((w) => w.id === second.id)).toMatchObject({ chartType: "bar", version: 1 });
    expect(after.layout).toEqual(layoutBefore);
    const userTurn = JSON.stringify(calls[0].messages.at(-1)!.content);
    expect(userTurn).toContain(`<focus widget_id=\\"${first.id}\\">`);
  });
});

describe("tool concurrency", () => {
  it("serializes parallel tool calls on one canvas so no write is lost", async () => {
    const { runBuiltinTool } = await import("@/lib/agent/tools");
    const canvas = createCanvas("Parallel");
    const ctx = { canvasId: canvas.id, mode: "build" as const, emit: () => {} };
    const specs = ["A", "B", "C", "D"].map((t) => ({ widget: { ...pipelineWidget, title: t, query: "SELECT segment, COUNT(*) AS won FROM accounts GROUP BY 1" } }));
    const out = await Promise.all(specs.map((s) => runBuiltinTool("add_widget", s, ctx)));
    expect(out.every((o) => !o.isError)).toBe(true);
    expect(getCanvas(canvas.id)!.widgets.map((w) => w.title).sort()).toEqual(["A", "B", "C", "D"]);
  });
});
