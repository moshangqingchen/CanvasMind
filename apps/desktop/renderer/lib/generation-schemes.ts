import { fetchConnections, type ProviderConnectionView } from "./client-api";
import { fetchSuppliers } from "./client-suppliers";
import type { ModelDescriptor, ProviderOperation } from "@super-canvas/providers";
import type { GenerationNodeType } from "./graph-ui";
import { GenerationSchemeSchema, generationSchemeIdentity, validateGenerationScheme, type GenerationScheme } from "./generation-scheme-contract";
export { GenerationSchemeSchema, generationSchemeIdentity, validateGenerationScheme } from "./generation-scheme-contract";
export type { GenerationScheme } from "./generation-scheme-contract";
export interface GenerationSchemeList { revision: number; schemes: GenerationScheme[] }
export async function readGenerationSchemes(): Promise<GenerationSchemeList> {
  const response = await fetch("/api/generation-schemes", { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("无法读取常用方案，请稍后重试。");
  return response.json();
}
export async function changeGenerationSchemes(change: { action: "save"; scheme: GenerationScheme } | { action: "rename"; id: string; name: string } | { action: "delete"; id: string }, revision: number): Promise<GenerationSchemeList> {
  const response = await fetch("/api/generation-schemes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...change, expectedRevision: revision }), signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(response.status === 409 ? "方案列表或名称已变化，请重新打开列表后再保存。" : "方案保存未完成，请重新读取列表核对；不要重复覆盖。");
  return response.json();
}
/** Every read is local saved state; this never scans, repairs, refreshes or generates. */
export async function resolveGenerationSchemeForApply(scheme: GenerationScheme, nodeType: GenerationNodeType, operation?: ProviderOperation): Promise<{ scheme: GenerationScheme; connection: ProviderConnectionView; model: ModelDescriptor }> {
  const parsed = GenerationSchemeSchema.safeParse(scheme);
  if (!parsed.success) throw new Error("常用方案格式无效，请重新保存。");
  const [connections, suppliers] = await Promise.all([fetchConnections(), fetchSuppliers()]);
  const connection = connections.find(item => item.id === scheme.connectionId);
  if (!connection) throw new Error("方案原连接已删除或归档，当前节点未改变。");
  const response = await fetch(`/api/providers/${encodeURIComponent(connection.id)}/models?cached=1&readonly=1`, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("方案原 Key 的已保存目录不可用，请检查原连接；没有改用其他 Key。");
  const models: unknown = await response.json();
  if (!Array.isArray(models)) throw new Error("已保存目录格式无效，当前节点未改变。");
  const model = validateGenerationScheme(parsed.data, { connection, supplier: suppliers.find(item => item.id === scheme.supplierId), models,
    nodeType, operation, scanStatus: response.headers.get("X-Model-Scan-Status") ?? undefined, complete: response.headers.get("X-Model-Scan-Complete") === "true" });
  const [latestConnections, latestSuppliers] = await Promise.all([fetchConnections(), fetchSuppliers()]);
  const latest = latestConnections.find(item => item.id === connection.id);
  if (!latest || JSON.stringify(generationSchemeIdentity(latest)) !== JSON.stringify(generationSchemeIdentity(connection)) ||
      JSON.stringify(latest.config) !== JSON.stringify(connection.config)) throw new Error("核对期间连接已变化，请重新应用；当前节点未改变。");
  validateGenerationScheme(parsed.data, { connection: latest, supplier: latestSuppliers.find(item => item.id === scheme.supplierId), models, nodeType, operation });
  return { scheme: structuredClone(parsed.data), connection: latest, model };
}
