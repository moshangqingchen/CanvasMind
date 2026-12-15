import { randomBytes } from "node:crypto";
import { join } from "node:path";

export const APP_ID = "com.supercanvas.desktop";
export const UPDATE_REPOSITORY = "moshangqingchen/CanvasMind";
export const [UPDATE_OWNER, UPDATE_REPO] = UPDATE_REPOSITORY.split("/");
export const UPDATE_INTERVAL = 6 * 60 * 60 * 1000;
export const TOKEN_HEADER = "x-supercanvas-desktop-token";

/** Session callbacks can arrive after the owning BrowserWindow is destroyed. */
export function liveWindowContents(window) {
  if (!window || window.isDestroyed()) return undefined;
  const contents = window.webContents;
  return contents && !contents.isDestroyed() ? contents : undefined;
}

export function windowRequestHeaders(details, window, origin, development, token) {
  const headers = { ...details.requestHeaders };
  for (const key of Object.keys(headers)) if (key.toLowerCase() === TOKEN_HEADER) delete headers[key];
  const contents = liveWindowContents(window);
  if (contents && isAppRequestUrl(details.url, origin, development) && details.webContentsId === contents.id)
    headers[TOKEN_HEADER] = token;
  return headers;
}

export function isAppUrl(value, origin) {
  try { return Boolean(origin) && new URL(value).origin === origin; } catch { return false; }
}

/** Only the development HMR websocket may receive the desktop session header. */
export function isAppRequestUrl(value, origin, development = false) {
  if (isAppUrl(value, origin)) return true;
  if (!development || !origin) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "ws:" || url.pathname !== "/_next/hmr") return false;
    url.protocol = "http:";
    return !url.username && !url.password && url.origin === origin;
  } catch { return false; }
}

export function externalUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** Explicit process-lifetime override; never read from or save into a profile. */
export function validateSessionProviderProxy(value) {
  // Validate the original syntax as well as URL normalization: credentials,
  // encoded/short-form hosts, non-root paths and even empty query/hash markers
  // must not be silently normalized into an accepted address.
  if (typeof value !== "string" || !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})\/?$/iu.test(value))
    throw new Error("会话供应商代理必须是带端口的本机 HTTP 地址，且不能含凭据、路径、查询或片段");
  const url = new URL(value);
  const port = Number(/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)/iu.exec(value)?.[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || url.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname.toLowerCase()) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash)
    throw new Error("会话供应商代理地址无效；未启动画布服务");
  return url.origin;
}

export function sessionProviderProxyFromArguments(argv) {
  const flag = "--session-provider-proxy";
  const values = argv.filter(value => value === flag || value.startsWith(`${flag}=`));
  if (!values.length) return undefined;
  if (values.length !== 1 || !values[0].startsWith(`${flag}=`))
    throw new Error("会话供应商代理参数必须且只能使用一次 --session-provider-proxy=http://127.0.0.1:端口");
  return validateSessionProviderProxy(values[0].slice(flag.length + 1));
}

// Do not inherit development databases, public URLs, Node injection options or credentials.
export function backendEnvironment(parent, root, port, token, secrets, { sessionProviderProxy } = {}) {
  // Reject invalid explicit overrides before producing an environment or
  // allowing the caller to spawn any backend/development child.
  const sessionProxy = sessionProviderProxy === undefined ? undefined : validateSessionProviderProxy(sessionProviderProxy);
  const env = {};
  for (const name of ["SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "PATH", "COMSPEC", "PATHEXT"]) {
    if (parent[name]) env[name] = parent[name];
  }
  const profile = join(root, "profile");
  Object.assign(env, {
    NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port),
    SUPERCANVAS_DESKTOP: "true", SUPERCANVAS_DESKTOP_TOKEN: token,
    SUPERCANVAS_DESKTOP_ORIGIN: `http://127.0.0.1:${port}`,
    MASTER_KEY: secrets.masterKey, USE_MEMORY_STORE: "true",
    LOCAL_DATABASE_PATH: join(profile, "data", "super-canvas.json"),
    LOCAL_STORAGE_PATH: join(profile, "storage"),
    SUPERCANVAS_PROJECT_ROOT: join(profile, "projects"),
    SUPERCANVAS_RECOVERY_ROOT: join(profile, "data", "artifact-recovery"),
    SUPERCANVAS_REFERENCE_CHANNEL_FILE: join(profile, "reference-channel-status.json"),
    NEXT_TELEMETRY_DISABLED: "1",
  });
  for (const name of ["ARTIFACT_HTTP_PROXY", "PROVIDER_HTTP_PROXY", "HTTPS_PROXY", "HTTP_PROXY", "NODE_USE_ENV_PROXY"]) {
    if (secrets.network?.[name]) env[name] = secrets.network[name];
  }
  if (sessionProxy !== undefined) {
    env.PROVIDER_HTTP_PROXY = sessionProxy;
    env.ARTIFACT_HTTP_PROXY = sessionProxy;
  }
  for (const name of ["RUNTIME_RUN_CONCURRENCY", "RUNTIME_GLOBAL_CONCURRENCY", "RUNTIME_PROVIDER_CONCURRENCY", "RUNTIME_CONNECTION_CONCURRENCY"]) {
    const value = parent[name];
    if (typeof value === "string" && /^(?:[1-9]|[1-5][0-9]|6[0-4])$/.test(value)) env[name] = value;
  }
  // Keep the caller's opt-out in the packaged backend too. Observing it only
  // in Electron's main process must not leave historical verification mutable.
  if (parent.SUPPLIER_AUTO_VERIFY === "off") env.SUPPLIER_AUTO_VERIFY = "off";
  // A copied public origin still points to the OLD database. It is retained in
  // the migration report, never activated merely because it existed there.
  return env;
}

export function newMasterKey() { return `base64:${randomBytes(32).toString("base64")}`; }
