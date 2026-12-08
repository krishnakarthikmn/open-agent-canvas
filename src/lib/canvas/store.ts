/**
 * File-backed store for canvases and their conversations.
 *
 * Deliberately simple (one JSON file per canvas) so the starter runs with no
 * infrastructure. Swap this module for Postgres/Redis when you deploy: the
 * rest of the app only uses the functions exported here.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { dataDir } from "../paths";
import type { Canvas } from "./schema";

const dir = () => dataDir("canvases");
const file = (id: string) => {
  if (!/^[a-z0-9_-]{4,64}$/i.test(id)) throw new Error("Invalid canvas id");
  return path.join(dir(), `${id}.json`);
};
const convoFile = (id: string) => file(id).replace(/\.json$/, ".messages.json");
const toolLogFile = (id: string) => file(id).replace(/\.json$/, ".tools.json");

export interface CanvasSummary {
  id: string;
  title: string;
  updatedAt: string;
  widgetCount: number;
}

export function listCanvases(): CanvasSummary[] {
  return fs
    .readdirSync(dir())
    .filter((f) => f.endsWith(".json") && !f.endsWith(".messages.json") && !f.endsWith(".tools.json"))
    .map((f) => {
      const c = JSON.parse(fs.readFileSync(path.join(dir(), f), "utf8")) as Canvas;
      return { id: c.id, title: c.title, updatedAt: c.updatedAt, widgetCount: c.widgets.length };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function createCanvas(title = "Untitled canvas"): Canvas {
  const now = new Date().toISOString();
  const canvas: Canvas = {
    id: `c_${randomUUID().slice(0, 12)}`,
    title,
    createdAt: now,
    updatedAt: now,
    widgets: [],
    layout: [],
    filters: [],
    filterValues: {},
    history: [],
  };
  saveCanvas(canvas);
  return canvas;
}

export function getCanvas(id: string): Canvas | null {
  try {
    return JSON.parse(fs.readFileSync(file(id), "utf8")) as Canvas;
  } catch {
    return null;
  }
}

export function saveCanvas(canvas: Canvas): void {
  const target = file(canvas.id);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(canvas, null, 2));
  fs.renameSync(tmp, target);
}

export function deleteCanvas(id: string): void {
  for (const f of [file(id), convoFile(id), toolLogFile(id)]) fs.rmSync(f, { force: true });
}

/**
 * Conversation history is kept server-side and only ever appended to. Claude's
 * thinking blocks are bound to the exact history that produced them, so the
 * client never resends or edits past turns.
 */
export function getMessages(id: string): Anthropic.MessageParam[] {
  try {
    return JSON.parse(fs.readFileSync(convoFile(id), "utf8"));
  } catch {
    return [];
  }
}

export function appendMessages(id: string, messages: Anthropic.MessageParam[]): void {
  const all = [...getMessages(id), ...messages];
  fs.writeFileSync(convoFile(id), JSON.stringify(all));
}

export function clearMessages(id: string): void {
  fs.rmSync(convoFile(id), { force: true });
  fs.rmSync(toolLogFile(id), { force: true });
}

/** Human-readable tool summaries for the chat timeline, keyed by tool_use id. */
export type ToolLog = Record<string, { summary: string; isError: boolean }>;

export function getToolLog(id: string): ToolLog {
  try {
    return JSON.parse(fs.readFileSync(toolLogFile(id), "utf8"));
  } catch {
    return {};
  }
}

export function appendToolLog(id: string, entries: ToolLog): void {
  fs.writeFileSync(toolLogFile(id), JSON.stringify({ ...getToolLog(id), ...entries }));
}
