import { config } from "@/lib/agent/loop";
import { listSources } from "@/lib/data/sources";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const c = config();
  return json({
    model: c.model,
    effort: c.effort,
    hasApiKey: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
    sources: listSources().length,
  });
}
