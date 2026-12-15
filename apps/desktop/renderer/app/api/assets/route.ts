import { publicAsset, repository } from "../../../lib/server";
import { z } from "zod";

const querySchema = z.object({
  paged: z.literal("1"), limit: z.coerce.number().int().min(1).max(200).default(80),
  cursor: z.string().max(2000).optional(), ids: z.string().max(140000).optional(),
  canvasId: z.string().min(1).max(128).optional(), query: z.string().max(500).optional(),
  kind: z.enum(["image", "video", "audio"]).optional(),
  review: z.enum(["unreviewed", "candidate", "approved", "rejected"]).optional(),
  historicalOnly: z.enum(["0", "1"]).optional(), mediaOnly: z.enum(["0", "1"]).optional(), oldest: z.enum(["0", "1"]).optional(),
}).strict();

export async function GET(request?: Request) {
  const params = request ? new URL(request.url).searchParams : undefined;
  if (params?.has("paged")) {
    const parsed = querySchema.safeParse(Object.fromEntries(params));
    if (!parsed.success) return Response.json({ error: "素材查询参数无效" }, { status: 400 });
    const { paged: _, ids, historicalOnly, mediaOnly, oldest, ...query } = parsed.data;
    void _;
    const assetIds = ids === undefined ? undefined : [...new Set(ids.split(",").filter(Boolean))];
    if (assetIds?.some(id => id.length > 128) || (assetIds?.length ?? 0) > 1000)
      return Response.json({ error: "素材查询范围过大" }, { status: 400 });
    try {
      const page = await repository.queryAssets({ ...query, ids: assetIds, historicalOnly: historicalOnly === "1", mediaOnly: mediaOnly === "1", oldest: oldest === "1" });
      return Response.json({ ...page, items: page.items.map(publicAsset) });
    } catch (error) {
      if (error instanceof Error && error.message === "素材分页已失效，请重新读取")
        return Response.json({ error: error.message }, { status: 400 });
      return Response.json({ error: "素材读取失败，请重试" }, { status: 500 });
    }
  }
  return Response.json((await repository.listAssets())
    .filter(asset => asset.metadata?.purpose !== "supplier-verification")
    .map(publicAsset));
}

/** Read-only query body for large favorite selections; never changes assets. */
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 160000) return Response.json({ error: "素材查询范围过大" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return Response.json({ error: "素材查询参数无效" }, { status: 400 }); }
  const parsed = querySchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "素材查询参数无效" }, { status: 400 });
  const url = new URL(request.url);
  url.search = new URLSearchParams(Object.entries(parsed.data).map(([key, value]) => [key, String(value)])).toString();
  return GET(new Request(url));
}
