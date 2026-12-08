# Open Agent Canvas

Next.js 16 (App Router) + TypeScript starter: a Claude agent that answers questions over SQL data and builds an editable canvas of declarative widgets.

## Commands

- `npm run setup` – demo DB (`data/demo.db`), sample canvas, `.env.local`
- `npm run dev` – dev server on :3000
- `npm test` – vitest (unit + scripted end-to-end agent test; no API key needed)
- `npm run typecheck`, `npm run build`

## Map

- `src/lib/agent/loop.ts` – the only place that calls Claude (Anthropic SDK, streaming manual tool loop)
- `src/lib/agent/tools.ts` – all agent tools; zod schemas become tool JSON schemas
- `src/lib/canvas/ops.ts` – every canvas mutation (agent and user); undo snapshots
- `src/lib/canvas/schema.ts` – widget specs; layout is not part of a spec
- `src/lib/data/*` – drivers, SQL guard, filter binding
- `src/lib/mcp/manager.ts` – MCP client
- `src/components/*` – UI (react-grid-layout v2, recharts v3, Tailwind v4)

## Rules for changes

- Canvas changes go through `ops.ts`. Do not mutate canvases elsewhere.
- Never add x/y to widget specs or let agent tools set positions.
- Stored conversation history is append-only. Do not edit or reorder messages.
- Keep the system prompt and tool list deterministic across requests (prompt caching).
- Keep SQL read-only in all three layers (guard, driver transaction, read-only handle).
- Enforce scope rules (plan mode, widget focus) in tools, not only in the prompt.
- Add a test in `tests/` for any new tool or op. `tests/agent.test.ts` shows how to script the model.
