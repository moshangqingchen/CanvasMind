export type SupplierRequestPhase = "read" | "scan" | "billing";
export type SupplierFailureCode = "conflict" | "authentication" | "permission_denied" | "rate_limited" | "timeout" | "network" | "invalid_response" | "server" | "request_failed";
export interface SupplierRequestFailure { code: SupplierFailureCode; phase: SupplierRequestPhase; status?: number; message: string }

const messages: Record<SupplierFailureCode, string> = {
  conflict: "配置已变化，本次旧结果未应用；请重新读取配置后再刷新。",
  authentication: "账号认证已失效，请检查此供应商的登录或 Key。",
  permission_denied: "当前账号或 Key 无此权限，请检查对应分组权限。",
  rate_limited: "供应商请求过于频繁，请稍后再刷新。",
  timeout: "本次读取超时，已有配置和目录已保留。",
  network: "本次网络读取未完成，已有配置和目录已保留。",
  invalid_response: "本次返回格式无效，已有配置和目录已保留。",
  server: "服务暂时无法完成读取，请稍后重试。",
  request_failed: "本次读取未完成，已有配置和目录已保留。",
};
export function supplierHttpFailure(status: number, phase: SupplierRequestPhase): SupplierRequestFailure {
  const code: SupplierFailureCode = status === 409 ? "conflict" : status === 401 ? "authentication" : status === 403 ? "permission_denied"
    : status === 429 ? "rate_limited" : [408, 504].includes(status) ? "timeout" : status >= 500 ? "server" : "request_failed";
  return { code, phase, status, message: messages[code] };
}
/** Only locally constructed status/code/phase are retained. Never copy a remote error/body/cause. */
export class SupplierRequestError extends Error {
  readonly failure: SupplierRequestFailure;
  constructor(failure: SupplierRequestFailure) {
    super(messages[failure.code]);
    this.name = "SupplierRequestError";
    this.failure = { code: failure.code, phase: failure.phase, ...(failure.status === undefined ? {} : { status: failure.status }), message: this.message };
  }
}
export function supplierRequestFailure(error: unknown, phase: SupplierRequestPhase): SupplierRequestFailure {
  if (error instanceof SupplierRequestError) return { ...error.failure, phase };
  const code: SupplierFailureCode = error instanceof Error && error.name === "TimeoutError" ? "timeout"
    : error instanceof TypeError ? "network" : "request_failed";
  return { code, phase, message: messages[code] };
}
