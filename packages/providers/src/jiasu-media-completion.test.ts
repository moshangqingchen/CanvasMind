import { describe, expect, it, vi } from "vitest";
import { uploadJiasuMedia } from "./jiasu-media.js";
const connection = { id: "offline", provider: "openai", baseUrl: "https://ai.jiasuapi.com/v1", apiKey: "fixture-key" };
const assets = [{ id: "original", kind: "image" as const, mimeType: "image/png", data: new Uint8Array([1, 2, 3]) }];
describe("Jiasu media session completion", () => {
  it.each([Response.json({ success: false }), Response.json({ success: true, data: { url: "file:///bad.png" } }), new Response("unavailable", { status: 503 })])("does not probe or submit an incomplete original", async completed => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
      if (String(url).endsWith("/media/uploads")) return Response.json({ success: true, data: { items: [{ upload_id: "fixture_123", url: "https://media.example/original.png", put: { url: "https://storage.example/put", method: "PUT", headers: { "x-storage": "ticket" } } }] } });
      if (init?.method === "PUT") { expect(new Headers(init.headers).has("authorization")).toBe(false); return new Response(null, { status: 204 }); }
      expect(String(url)).toBe("https://ai.jiasuapi.com/v1/media/uploads/fixture_123/complete");
      expect(init?.body).toBe("{}"); expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture-key"); return completed;
    });
    await expect(uploadJiasuMedia(connection, assets, { fetch })).rejects.toMatchObject({ name: "MaterialPreparationError", stage: "upload" });
    expect(fetch).toHaveBeenCalledTimes(3); expect(fetch.mock.calls.some(([, init]) => init?.method === "GET")).toBe(false);
  });
  it("rejects a missing session identity before PUT", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ success: true, data: { items: [{ url: "https://media.example/original.png", put: { url: "https://storage.example/put" } }] } }));
    await expect(uploadJiasuMedia(connection, assets, { fetch })).rejects.toMatchObject({ name: "MaterialPreparationError", stage: "initialize" }); expect(fetch).toHaveBeenCalledTimes(1);
  });
});
