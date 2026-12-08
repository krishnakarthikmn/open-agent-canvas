/**
 * Events streamed from the agent to the browser over SSE.
 *
 * Names follow the AG-UI protocol (https://docs.ag-ui.com) so the stream is
 * easy to map onto AG-UI clients later: lifecycle, text, tool calls, and
 * STATE_SNAPSHOT for the shared canvas state.
 */
import type { Canvas, Plan } from "../canvas/schema";

export type AgentEvent =
  | { type: "RUN_STARTED"; runId: string }
  | { type: "TEXT_MESSAGE_START"; messageId: string }
  | { type: "TEXT_MESSAGE_CONTENT"; messageId: string; delta: string }
  | { type: "TEXT_MESSAGE_END"; messageId: string }
  | { type: "THINKING_CONTENT"; delta: string }
  | { type: "TOOL_CALL_START"; toolCallId: string; toolName: string }
  | { type: "TOOL_CALL_END"; toolCallId: string }
  | { type: "TOOL_CALL_RESULT"; toolCallId: string; summary: string; isError: boolean }
  | { type: "STATE_SNAPSHOT"; snapshot: Canvas }
  | { type: "CUSTOM"; name: "plan_proposed"; value: Plan }
  | { type: "CUSTOM"; name: "widget_changed"; value: { widgetId: string; action: "added" | "updated" | "removed" } }
  | { type: "RUN_ERROR"; message: string }
  | { type: "RUN_FINISHED"; stopReason: string };

export type Emit = (e: AgentEvent) => void;
