"use client";
/**
 * Streams agent events from /api/agent and folds them into chat state.
 * Canvas state arrives as STATE_SNAPSHOT events and is handed to onCanvas.
 */
import { useCallback, useRef, useState } from "react";
import type { AgentEvent } from "../agent/events";
import type { Canvas, Plan } from "../canvas/schema";

export type ChatItem =
  | { kind: "user"; text: string; images: string[] }
  | { kind: "assistant"; id: string; text: string }
  | { kind: "tool"; id: string; name: string; summary?: string; isError?: boolean; done: boolean }
  | { kind: "plan"; plan: Plan }
  | { kind: "error"; text: string };

export interface SendOptions {
  mode: "plan" | "build";
  focusWidgetId?: string;
  images?: { name: string; url: string }[];
}

export function useAgent(canvasId: string, onCanvas: (c: Canvas) => void, onWidgetChanged: (id: string) => void) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [running, setRunning] = useState(false);
  const [thinking, setThinking] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const apply = useCallback(
    (e: AgentEvent) => {
      switch (e.type) {
        case "TEXT_MESSAGE_START":
          setItems((xs) => [...xs, { kind: "assistant", id: e.messageId, text: "" }]);
          break;
        case "TEXT_MESSAGE_CONTENT":
          setThinking("");
          setItems((xs) =>
            xs.map((x) => (x.kind === "assistant" && x.id === e.messageId ? { ...x, text: x.text + e.delta } : x)),
          );
          break;
        case "THINKING_CONTENT":
          setThinking((t) => (t + e.delta).slice(-600));
          break;
        case "TOOL_CALL_START":
          setThinking("");
          setItems((xs) => [...xs, { kind: "tool", id: e.toolCallId, name: e.toolName, done: false }]);
          break;
        case "TOOL_CALL_RESULT":
          setItems((xs) =>
            xs.map((x) =>
              x.kind === "tool" && x.id === e.toolCallId ? { ...x, summary: e.summary, isError: e.isError, done: true } : x,
            ),
          );
          break;
        case "STATE_SNAPSHOT":
          onCanvas(e.snapshot);
          break;
        case "CUSTOM":
          if (e.name === "plan_proposed") setItems((xs) => [...xs, { kind: "plan", plan: e.value }]);
          if (e.name === "widget_changed") onWidgetChanged(e.value.widgetId);
          break;
        case "RUN_ERROR":
          setItems((xs) => [...xs, { kind: "error", text: e.message }]);
          break;
      }
    },
    [onCanvas, onWidgetChanged],
  );

  const send = useCallback(
    async (text: string, opts: SendOptions) => {
      if (running) return;
      setRunning(true);
      setItems((xs) => [...xs, { kind: "user", text, images: (opts.images ?? []).map((i) => i.url) }]);
      const ac = new AbortController();
      abortRef.current = ac;
      try {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            canvasId,
            text,
            mode: opts.mode,
            focusWidgetId: opts.focusWidgetId,
            images: opts.images?.map((i) => i.name),
          }),
          signal: ac.signal,
        });
        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? `Agent request failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf("\n\n")) >= 0) {
            const chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const line = chunk.split("\n").find((l) => l.startsWith("data: "));
            if (line) apply(JSON.parse(line.slice(6)) as AgentEvent);
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setItems((xs) => [...xs, { kind: "error", text: (err as Error).message }]);
        }
      } finally {
        setRunning(false);
        setThinking("");
        abortRef.current = null;
      }
    },
    [apply, canvasId, running],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  return { items, setItems, running, thinking, send, stop };
}
