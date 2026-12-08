# Architecture

## The three levels of generative UI, and where this sits

| Level | Who decides the UI | Example | Here |
| --- | --- | --- | --- |
| Controlled | Developer prebuilds components; agent picks one | "show weather card" | Not used |
| Declarative | Agent emits a spec against a fixed schema; app renders it | JSON widget specs | **Core of the canvas** |
| Open | Agent or tool ships arbitrary UI (HTML, MCP Apps) | `ui://` resources | Roadmap |

Declarative with a **fixed schema** is the default because it is safe (no generated code runs), consistent (one design system), and editable (a person can change any field by hand). The trade-off is expressiveness: a new widget type means a schema entry plus a renderer.

## Shared state

The canvas is the shared state between person and agent.

- Server is the source of truth (`lib/canvas/store.ts`).
- Agent changes arrive as `STATE_SNAPSHOT` events during a run.
- Person changes go through `PATCH /api/canvases/:id`.
- Both paths call the same pure functions in `lib/canvas/ops.ts`, which take an undo snapshot and apply layout rules.

Snapshots are whole-canvas for simplicity. If canvases get large, switch to `STATE_DELTA` with JSON Patch; the event names already follow AG-UI.

## Agent loop (`lib/agent/loop.ts`)

A manual streaming tool-use loop on the Anthropic SDK:

1. Build the user turn: `<canvas_state>`, `<mode>`, optional `<approved_plan>` and `<focus>`, attached images, then the person's text.
2. Stream the model. Text and thinking deltas go straight to the browser.
3. Run each tool call; append the assistant message and the tool results **together**, so saved history is always valid even if the run is aborted.
4. Repeat until the model ends its turn or `AGENT_MAX_STEPS` is reached.

Things that are deliberate:

- **Stable prefix.** System prompt and tool list are byte-identical across requests (MCP tools sorted), with a cache breakpoint on the system prompt. Per-turn facts go in the user message.
- **Append-only history.** Never edit or reorder stored messages; Claude's thinking blocks are bound to the history that produced them.
- **Rules in code, not just prompts.** Plan mode and widget focus are enforced in `tools.ts`. The prompt explains them; the code guarantees them.
- **Validate before saving.** `add_widget` / `update_widget` run the query and check that plotted columns exist. Errors return to the model as `is_error` tool results, which is what lets it fix its own SQL.
- **Truncation safety.** If the model hits `max_tokens` mid tool call, that call is not executed.

## Layout (`lib/canvas/layout.ts`)

12-column grid. Sizes map to `w×h` (`s` 3×3, `m` 6×5, `l` 9×6, `xl` 12×6). New widgets take the first gap that fits, scanning rows top to bottom. Resizes keep `x/y` when possible; if not, only the edited widget moves. Drag/resize positions are saved on drop and are not undo steps.

## Filters

Filters are canvas-level. Widget SQL references them as `{{id}}`. They are bound as real parameters (`$n::text` on Postgres, `@f_id` on SQLite), never interpolated. An unset filter is `NULL`, so `({{region}} IS NULL OR region = {{region}})` means "All".

## Extending

| To add | Touch |
| --- | --- |
| A widget type | `schema.ts` (spec), `components/widgets/Widgets.tsx` (renderer), `WidgetCard.tsx` (switch), prompt guidance |
| A database | `drivers.ts` (implement `Driver`), `sources.ts` (`parseUrl`, constructor switch) |
| An agent tool | `tools.ts` (`TOOLS` entry with a zod schema). It is exposed to the model automatically |
| A model provider | `loop.ts` is the only file that talks to the model |
| Auth | `src/proxy.ts` |
