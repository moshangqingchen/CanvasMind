import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { backendEnvironment, sessionProviderProxyFromArguments, validateSessionProviderProxy } from "../src/policy.mjs";

test("only an explicit session flag selects the local provider/artifact proxy", () => {
  assert.equal(sessionProviderProxyFromArguments(["SuperCanvas.exe"]), undefined);
  assert.equal(sessionProviderProxyFromArguments(["SuperCanvas.exe", "--session-provider-proxy=http://127.0.0.1:10090"]), "http://127.0.0.1:10090");
  assert.equal(validateSessionProviderProxy("http://localhost:7897/"), "http://localhost:7897");
  assert.equal(validateSessionProviderProxy("http://[::1]:10090"), "http://[::1]:10090");
  for (const argv of [
    ["--session-provider-proxy"], ["--session-provider-proxy="],
    ["--session-provider-proxy=http://127.0.0.1:10090", "--session-provider-proxy=http://127.0.0.1:10090"],
  ]) assert.throws(() => sessionProviderProxyFromArguments(argv));
});

test("invalid proxy input rejects before backend environment creation and cannot fall back", () => {
  const secrets = { masterKey: "fixture", network: { ARTIFACT_HTTP_PROXY: "http://127.0.0.1:7897" } };
  for (const value of [undefined, null, "", " http://127.0.0.1:10090", "http://127.0.0.1:10090 ",
    "https://127.0.0.1:10090", "socks5://127.0.0.1:10090", "http://example.com:10090", "http://127.0.0.1.example.com:10090",
    "http://user:secret@127.0.0.1:10090", "http://127.0.0.1:10090/proxy", "http://127.0.0.1:10090/../",
    "http://127.0.0.1:10090?", "http://127.0.0.1:10090?x=1", "http://127.0.0.1:10090#", "http://127.0.0.1:10090#x",
    "http://127.0.0.1", "http://127.0.0.1:0", "http://127.0.0.1:65536", "http://127.1:10090", "http://2130706433:10090",
    "http://localhost.:10090", "http://[::ffff:127.0.0.1]:10090", "http:\\\\127.0.0.1:10090",
  ]) {
    assert.throws(() => validateSessionProviderProxy(value), String(value));
    if (value !== undefined) assert.throws(() => backendEnvironment({}, resolve("fixture"), 43210, "token", secrets, { sessionProviderProxy: value }), String(value));
  }
});

test("a session overlay changes only two proxy variables and a later default launch preserves saved settings", () => {
  const secrets = { masterKey: "fixture", network: { ARTIFACT_HTTP_PROXY: "http://127.0.0.1:7897", PROVIDER_HTTP_PROXY: "http://127.0.0.1:7898",
    HTTPS_PROXY: "http://127.0.0.1:7899", NODE_USE_ENV_PROXY: "1" } };
  const parent = { PROVIDER_HTTP_PROXY: "http://foreign.invalid:1", ARTIFACT_HTTP_PROXY: "http://foreign.invalid:2", HTTPS_PROXY: "http://foreign.invalid:3" };
  const saved = structuredClone(secrets), ambient = structuredClone(parent);
  const make = options => backendEnvironment(parent, resolve("fixture"), 43210, "token", secrets, options);
  const normal = make();
  const session = make({ sessionProviderProxy: sessionProviderProxyFromArguments(["--session-provider-proxy=http://127.0.0.1:10090"]) });
  assert.deepEqual(session, { ...normal, PROVIDER_HTTP_PROXY: "http://127.0.0.1:10090", ARTIFACT_HTTP_PROXY: "http://127.0.0.1:10090" });
  assert.deepEqual(make(), normal, "a new launch without the explicit flag returns to the saved network");
  assert.deepEqual(secrets, saved);
  assert.deepEqual(parent, ambient);
  assert.equal(normal.PROVIDER_HTTP_PROXY, saved.network.PROVIDER_HTTP_PROXY);
  assert.equal(normal.ARTIFACT_HTTP_PROXY, saved.network.ARTIFACT_HTTP_PROXY);
  const withoutSavedNetwork = backendEnvironment(parent, resolve("fixture"), 43210, "token", { masterKey: "fixture" });
  assert.equal(withoutSavedNetwork.PROVIDER_HTTP_PROXY, undefined);
  assert.equal(withoutSavedNetwork.ARTIFACT_HTTP_PROXY, undefined);
  assert.equal(withoutSavedNetwork.HTTPS_PROXY, undefined);
});
