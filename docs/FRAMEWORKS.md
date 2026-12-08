# Switching agent frameworks

The starter ships with a small, dependency-light agent loop on the Anthropic SDK. You can swap it for LangGraph, CopilotKit, the Vercel AI SDK or your own orchestrator without touching the canvas, because the boundary is narrow:

```
            ┌──────────── swap this ────────────┐
Browser ◀── AgentEvent (SSE) ◀── engine(input) ──▶ runBuiltinTool(name, args, ctx)
                                                    (canvas rules, SQL guard, undo)
```

An engine is any function that takes a `RunInput` (`src/lib/agent/loop.ts`), calls a model, executes tool calls through `runBuiltinTool`, and emits `AgentEvent`s (`src/lib/agent/events.ts`). Keep the tools; replace the loop.

## Options

| Option | Best when | Effort | Notes |
| --- | --- | --- | --- |
| **Built-in loop** (default) | You use Claude and want the least code | none | Append-only history, prompt caching, adaptive thinking |
| **LangGraph, in process (TypeScript)** | You want graphs, sub-agents, interrupts, or non-Claude models | small: [ready-made adapter](../examples/langgraph) | Same Next.js app, same tools |
| **LangGraph, separate Python service** | Your agent team works in Python or already runs LangGraph | medium | Expose the graph over AG-UI with the `ag-ui-langgraph` package; implement the canvas tools in Python or call this app's APIs |
| **CopilotKit** | You want prebuilt chat UI, shared state hooks and frontend tools | medium | CopilotKit speaks AG-UI. Map canvas state to `useCoAgent` shared state and widget edits to frontend actions |
| **Vercel AI SDK** | You want many providers behind one API | small | Re-create the loop with `streamText` and the same zod tool schemas |

## LangGraph in this app

See [examples/langgraph](../examples/langgraph): copy one file, install four packages, change one import.

## A separate LangGraph service over AG-UI

1. Build the graph in Python with LangGraph. Port the tool contract from `src/lib/agent/tools.ts` (the zod schemas map one-to-one to Pydantic models), or have the Python tools call this app's HTTP API (`PATCH /api/canvases/:id`, `POST /api/canvases/:id/data`).
2. Serve it as an AG-UI endpoint (`pip install ag-ui-langgraph`).
3. In this app, replace the body of `POST /api/agent` with a proxy to that endpoint, or point an AG-UI client in the browser at it. The event names already match AG-UI (`TEXT_MESSAGE_*`, `TOOL_CALL_*`, `STATE_SNAPSHOT`, `RUN_*`), so `useAgent.ts` needs few changes.
4. Send canvas state to the graph as AG-UI state, and emit `STATE_SNAPSHOT` (or `STATE_DELTA`) after each canvas tool.

## CopilotKit

CopilotKit sits on the frontend and talks AG-UI to an agent backend (LangGraph, its own runtime, or others). A sensible mapping:

| This app | CopilotKit concept |
| --- | --- |
| Canvas (`Canvas` type) | Shared agent state (`useCoAgent`) |
| `add_widget`, `update_widget` | Backend tools in your agent, or frontend actions if you want the browser to apply them |
| ✦ focus on a widget | Pass `focusWidgetId` in agent state; keep the server-side guard in `tools.ts` |
| Plan card | Human-in-the-loop interrupt |

## Rules that must survive any switch

- Every canvas change goes through `ops.ts` (via `runBuiltinTool`). This is what keeps layout, undo and validation consistent.
- Widget specs never carry positions.
- Plan mode and widget focus are enforced in tool code, not only in prompts.
- SQL stays read-only in all three layers.
