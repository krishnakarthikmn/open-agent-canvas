import { fail, json } from "@/lib/http";
import { IMAGE_TYPES, importCsv, saveImage } from "@/lib/uploads";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail("Send a file in the 'file' field");
  try {
    if (IMAGE_TYPES[file.type]) {
      return json({ kind: "image", ...saveImage(Buffer.from(await file.arrayBuffer()), file.type) }, 201);
    }
    if (file.type === "text/csv" || file.name.toLowerCase().endsWith(".csv")) {
      return json({ kind: "table", source: "uploads", ...importCsv(file.name, await file.text()) }, 201);
    }
    return fail("Upload an image (PNG, JPEG, GIF, WebP) or a CSV file");
  } catch (e) {
    return fail((e as Error).message);
  }
}
