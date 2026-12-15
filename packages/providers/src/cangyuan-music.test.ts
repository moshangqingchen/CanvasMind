import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver } from "./credentials.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";
import { cangyuanMusicRecoveryTransport } from "./cangyuan-music.js";

const savedConfig: RestConnectorConfig = { submit: { path: "/v1/music", method: "POST" }, output: { path: "$.music_url", kind: "audio" }, auth: { type: "bearer" } };
const resolver = new StaticConnectionResolver([{ id: "historical", provider: "rest", apiKey: "isolated-history-key", baseUrl: "https://ai.cangyuansuanli.cn", settings: { connector: savedConfig } }]);

describe("historical music compatibility", () => {
  it.each(["lyria-3-pro", "lyria-3.5", "suno", "suno-v6-mini"])("rejects new %s generation before any network request", async model => {
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new GenericRestAdapter(resolver, { fetch: fetcher });
    await expect(adapter.submit({ connectionId: "historical", operation: "music.generate", model, prompt: "preserved draft", idempotencyKey: "new-task" })).rejects.toThrow("音乐生成功能已移除");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([["mp3", "audio/mpeg"], ["wav", "audio/wav"], ["m4a", "audio/mp4"]])("recovers an existing %s task using only GET and preserves its format", async (format, mimeType) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "audio_original", status: "completed", music_url: ["https://cdn.example.test/one", "https://cdn.example.test/two"] }));
    const adapter = new GenericRestAdapter(resolver, { fetch: fetcher });
    const config = { ...savedConfig, ...cangyuanMusicRecoveryTransport(format, "lyria-3-pro") };
    const original = { providerTaskId: "audio_original", status: "running" as const,
      result: { connectionId: "historical", baseUrl: "https://ai.cangyuansuanli.cn", config, remote: {}, taskId: "audio_original" } };
    const state = await adapter.poll(original);
    expect(state.status).toBe("succeeded");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://ai.cangyuansuanli.cn/v1/music/audio_original");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(await adapter.extractOutputs(state.result)).toEqual([
      { kind: "audio", url: "https://cdn.example.test/one", mimeType },
      { kind: "audio", url: "https://cdn.example.test/two", mimeType },
    ]);
  });
});
