# Open Agent Canvas

**Ask a question about your data. Get an answer in chat and a live canvas you can rearrange, filter, and edit one widget at a time.**

Bring your own database and API key. Use the built-in Claude agent, or switch the engine to LangGraph, CopilotKit or the Vercel AI SDK.

Open Agent Canvas is an open-source starter for building agentic analytics products. Clone it, add a Claude API key, point it at your database, and go from zero to an agent that answers questions with SQL and builds dashboards for you. Then make it yours.

![A sample canvas built on the demo dataset](docs/screenshot.png)

## What you get

| Area | What works out of the box |
| --- | --- |
| **Agent** | Claude tool-use loop with streaming, adaptive thinking, self-correction (bad SQL or a missing column goes back to the model as an error to fix) |
| **Canvas** | Drag, resize, filter bar, KPI / bar / line / area / pie / scatter / table / text / image widgets, undo, hand-edit any widget's spec |
| **Point-and-edit** | Hover a widget, press ✦, and ask for a change. The agent can only touch that widget |
| **Plan first** | Toggle *Plan first* and the agent proposes the widgets it will build. Approve, or reply with changes, before anything is created |
| **Data** | Postgres and SQLite connectors, CSV upload (becomes a table), a bundled demo dataset so you get answers before connecting anything |
| **MCP** | Connect MCP servers (local stdio or remote Streamable HTTP). Their tools show up for the agent automatically |
| **Images** | Attach images in chat for the model to read, or drop them onto the canvas as widgets |
| **Protocol** | Events stream as Server-Sent Events using [AG-UI](https://docs.ag-ui.com) event names, so you can swap in an AG-UI client later |
| **Frameworks** | Built-in Claude loop by default; a tested LangGraph adapter, plus guides for CopilotKit and the Vercel AI SDK |

## Quick start

Requires Node.js 20.9+.

```bash
git clone https://github.com/krishnakarthikmn/open-agent-canvas.git
cd open-agent-canvas
npm install
npm run setup        # demo database, a sample canvas, and .env.local
```

Add Claude credentials, either:

```bash
ant auth login       # browser sign-in with the Anthropic CLI; no key to copy
# or put ANTHROPIC_API_KEY=... in .env.local (https://platform.claude.com)
```

Then:

```bash
npm run dev          # http://localhost:3000
```

Open the sample canvas to see it working without a key, or create a new canvas and ask: *"Which marketing channels drive the most won revenue per dollar spent?"*

## Connect your own data

Pick one:

- **Environment:** set `DATABASE_URL` in `.env.local` (`postgres://...` or `sqlite:./file.db`).
- **In the app:** Settings → *Connect a database*. Connections are tested, then saved to `data/sources.json`.
- **CSV:** press ＋ in the chat box and pick a `.csv`. It becomes a table in the `uploads` source and the agent takes a first look.

Use a read-only database user. The app also enforces read-only access in three layers: a SQL guard (one `SELECT`, no DDL/DML or side-effect functions), a `READ ONLY` transaction with a statement timeout on Postgres, and read-only file handles on SQLite.

## Connect MCP servers

Local servers (they run as child processes) go in `mcp.config.json`. Copy the example:

```bash
cp mcp.config.example.json mcp.config.json
```

```json
{
  "servers": {
    "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "./data/uploads"] },
    "crm": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer ${CRM_TOKEN}" } }
  }
}
```

`${VAR}` is read from the environment. Remote servers can also be added in Settings. The browser can never launch a local command; only the config file can.

## How it works

```
Browser                         Next.js server                         Outside
┌──────────────┐  POST /api/agent ┌────────────────────────────┐
│ Chat panel   │ ───────────────▶ │ Agent loop (lib/agent)     │ ──▶ Claude API
│              │ ◀─────────────── │  ├ data tools ─────────────┼──▶ Postgres / SQLite
│ Canvas grid  │   SSE events     │  ├ canvas tools → ops.ts   │
│  (widgets)   │  (AG-UI names)   │  └ MCP tools ──────────────┼──▶ MCP servers
└──────────────┘                  │ Canvas store (data/*.json) │
        ▲   PATCH /api/canvases   └────────────────────────────┘
        └── drag, filter, edit, undo
```

1. You send a message. The server adds the current canvas state, the mode (plan or build) and any focused widget to the turn.
2. Claude explores with `list_sources`, `describe_source` and `run_sql`, then changes the canvas only through tools: `add_widget`, `update_widget`, `remove_widget`, `set_filters`, `propose_plan`.
3. Each canvas tool validates the widget spec, **runs its query first**, saves, and streams a `STATE_SNAPSHOT`. You watch widgets appear one by one.
4. Your own edits (drag, filter, hand-edit, undo) go through the same `ops.ts`, so agent and human changes follow the same rules.

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Design choices worth knowing

These come from what tends to go wrong in agent-built dashboards:

- **No layout drift.** Widget specs have no coordinates. The agent picks a size (`s`, `m`, `l`, `xl`); a deterministic placer finds the first free slot. Agent edits never move what you arranged.
- **Piece-by-piece edits.** Pointing at a widget scopes the agent to it, enforced in code, not just in the prompt.
- **Single-shot or step-by-step.** *Build* mode goes straight to widgets. *Plan first* shows a plan card and waits.
- **Declarative widgets, not generated code.** The agent writes JSON that validates against a fixed [schema](src/lib/canvas/schema.ts). Safer, consistent, and editable by hand.
- **Append-only history.** Conversations are stored server-side and only appended to, which keeps Claude's thinking blocks valid across turns and keeps the prompt cache warm.

## Switch to LangGraph, CopilotKit or another framework

The built-in loop is small on purpose. The canvas tools, not the loop, are the contract, so you can swap the engine without touching the canvas:

- **LangGraph (TypeScript, same app):** a tested drop-in adapter lives in [examples/langgraph](examples/langgraph). Install four packages, copy one file, change one import. It also opens the door to any LangChain chat model.
- **LangGraph as a Python service:** expose your graph over AG-UI with `ag-ui-langgraph` and proxy `/api/agent` to it. Events already use AG-UI names.
- **CopilotKit:** map the canvas to shared agent state and widget edits to actions.
- **Vercel AI SDK:** rebuild the loop with `streamText` and the same zod tool schemas.

Trade-offs and step-by-step guides: [docs/FRAMEWORKS.md](docs/FRAMEWORKS.md).

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | | Claude API key (or use `ant auth login`) |
| `AGENT_MODEL` | `claude-opus-5-5` | Any Claude model id. Sonnet or Haiku cost less |
| `AGENT_EFFORT` | `medium` | `low` … `max`. Higher is more thorough and slower |
| `AGENT_THINKING` | on | Set `off` only for models without adaptive thinking |
| `AGENT_MAX_STEPS` | `24` | Tool round-trips per message |
| `DATABASE_URL` | | One database from the environment |
| `QUERY_ROW_LIMIT` | `500` | Max rows per query |
| `QUERY_TIMEOUT_MS` | `15000` | Statement timeout |
| `DATA_DIR` | `./data` | Where canvases, uploads and saved connections live |
| `APP_PASSWORD` | | Turns on HTTP Basic auth for every route |

## Security

This app runs SQL and MCP tools on your behalf. Run it locally, or behind auth (`APP_PASSWORD` at minimum) with a read-only database role. Saved connection strings in `data/sources.json` are plain text on disk. There are no user accounts or per-user permissions yet; see the roadmap.

## Project layout

```
src/
  app/                 pages and API routes
  components/          Workspace, CanvasGrid, WidgetCard, ChatPanel, Settings
  lib/agent/           loop.ts (Claude loop), tools.ts, prompt.ts, events.ts
  lib/canvas/          schema.ts, ops.ts, layout.ts, store.ts
  lib/data/            drivers.ts, sources.ts, sqlguard.ts, template.ts
  lib/mcp/manager.ts   MCP client
scripts/               seed-demo.ts, demo-canvas.ts
tests/                 unit tests + an end-to-end agent test with a scripted model
examples/langgraph/    drop-in LangGraph engine
docs/                  ARCHITECTURE.md, FRAMEWORKS.md
```

## Development

```bash
npm test             # unit tests and a full agent-loop test (no API key needed)
npm run typecheck
npm run build
```

## Roadmap

Good first extensions, roughly in order of value:

- [ ] More connectors: MySQL, BigQuery, Snowflake, DuckDB (implement `Driver` in `lib/data/drivers.ts`)
- [ ] Users, workspaces, and per-source permissions; move the store to Postgres
- [ ] Share and export canvases (PNG, PDF, public link)
- [ ] Scheduled refresh and alerts on KPI thresholds
- [ ] Open generative UI: render MCP Apps (`ui://` resources) in sandboxed widgets
- [ ] Semantic layer: named metrics the agent must reuse, so "revenue" means one thing
- [ ] Context compaction for very long canvas conversations
- [ ] Evals: a fixed question set over the demo data, scored for SQL correctness

## Contributing

Issues and PRs welcome. Please run `npm test` and `npm run typecheck` before opening a PR.

## License

MIT
