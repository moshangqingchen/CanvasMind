import { downloadRemoteArtifact } from "@super-canvas/runtime";
import { catalogScopedMap } from "./catalog-scope-cache";
import type { ModelDescriptor } from "@super-canvas/providers";

const cache = catalogScopedMap<string, { expires: number; text: Promise<string | undefined> }>("supplier-document", "auxiliary");

/** Supplier documentation is descriptive data; never execute its content. */
export async function readSupplierDocument(siteUrl: string, model: ModelDescriptor): Promise<string | undefined> {
  const raw = model.metadata?.documentationUrl ?? model.metadata?.docsUrl;
  if (typeof raw !== "string") return undefined;
  let url: URL;
  try { url = new URL(raw, siteUrl); } catch { return undefined; }
  if (url.protocol !== "https:" || url.username || url.password) return undefined;
  const cached = cache.get(url.href);
  if (cached && cached.expires > Date.now()) return cached.text;
  const text = (async () => {
    try {
      const response = await downloadRemoteArtifact(url.href, { maxBytes: 4 * 1024 * 1024, timeoutMs: 12000 });
      const body = new TextDecoder().decode(response.bytes);
      if (!/^\s*(?:<!doctype\s+html|<html\b|<body\b|<(?:main|article|section|div|h[1-6]|p)\b)/iu.test(body)) return body;
      return body
        .replace(/<script[^>]*>.*?<\/script>/gsui, "")
        .replace(/<style[^>]*>.*?<\/style>/gsui, "")
        .replace(/<h([1-6])\b[^>]*>/giu, (_, level: string) => `\n${"#".repeat(Number(level))} `)
        .replace(/<\/(?:p|div|tr|li|h[1-6])>|<br[^>]*>/giu, "\n")
        .replace(/<[^>]+>/gu, " ");
    } catch { return undefined; }
  })();
  if (cache.size >= 100) cache.delete(cache.keys().next().value!);
  cache.set(url.href, { expires: Date.now() + 300000, text });
  const result = await text;
  if (result === undefined && cache.get(url.href)?.text === text) cache.delete(url.href);
  return result;
}
