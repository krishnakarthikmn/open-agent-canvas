# LangGraph engine

A drop-in replacement for the built-in agent loop that runs the **same tools, prompt and canvas rules** on a LangGraph agent (LangChain v1 `createAgent`, which compiles to a LangGraph graph).

Tested with `langchain` 1.6, `@langchain/langgraph` 1.7, `@langchain/anthropic` 1.6 against a scripted model: tools run, widgets stream onto the canvas, and parallel tool calls are serialized per canvas.

## Switch to it

```bash
npm i langchain @langchain/core @langchain/langgraph @langchain/anthropic
cp examples/langgraph/langgraph.ts src/lib/agent/langgraph.ts
```

In `src/app/api/agent/route.ts`, swap the engine:

```diff
-import { runAgent } from "@/lib/agent/loop";
+import { runLangGraphAgent as runAgent } from "@/lib/agent/langgraph";
```

Restart `npm run dev`. Nothing in the UI changes: the adapter emits the same AG-UI style events.

## Use another model

Replace `ChatAnthropic` with any LangChain chat model that supports tool calling, for example:

```ts
import { ChatOpenAI } from "@langchain/openai";
model: new ChatOpenAI({ model: "<model id>" })
```

## What you gain and what you give up

| | Built-in loop | LangGraph engine |
| --- | --- | --- |
| Dependencies | Anthropic SDK only | LangChain + LangGraph |
| Model providers | Claude | Any LangChain chat model |
| Orchestration | One tool loop | Graphs: sub-agents, branches, human-in-the-loop interrupts, middleware |
| Memory | Append-only history in `data/canvases` (survives restarts, shows on reload) | `MemorySaver` in process. Use a persistent checkpointer (e.g. Postgres) for production |
| Claude thinking, prompt caching | Built in | Configure on `ChatAnthropic` yourself |
| Chat transcript after reload | Yes | Not yet: read it from the checkpointer if you need it |

The canvas tools are the contract. Whatever engine you use, keep every canvas change going through `runBuiltinTool` so plan mode, widget focus, validation and undo keep working.
