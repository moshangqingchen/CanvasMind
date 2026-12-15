import { repository } from "../../../lib/server";
import { MAX_SMALL_JSON_BODY_BYTES, parseJsonRequest } from "../../../lib/api-validation";
import { createGenerationSchemeStore, GenerationSchemeChangeSchema, GenerationSchemeConflict } from "../../../lib/generation-schemes-store";
const schemes = createGenerationSchemeStore(repository);
export async function GET() {
  try { return Response.json(await schemes.read(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ error: "常用方案记录无法读取，原记录已保留。" }, { status: 500 }); }
}
export async function POST(request: Request) {
  const parsed = await parseJsonRequest(request, GenerationSchemeChangeSchema, MAX_SMALL_JSON_BODY_BYTES);
  if (!parsed.success) return parsed.response;
  try { return Response.json(await schemes.change(parsed.data), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ error: error instanceof GenerationSchemeConflict ? "方案列表或名称已变化，请重新读取。" : "方案保存未完成，请重新读取核对。" }, { status: error instanceof GenerationSchemeConflict ? 409 : 500 }); }
}
