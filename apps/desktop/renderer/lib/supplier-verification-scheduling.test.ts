import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderConnectionRecord } from "@super-canvas/db";

const mocks = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), save: vi.fn(), plan: vi.fn(), kick: vi.fn() }));
vi.mock("./server", () => ({ repository: { listConnections: mocks.list, getConnection: mocks.get, saveConnection: mocks.save }, storage: {}, runService: {} }));
vi.mock("./master-key", () => ({ requireServerMasterKey: () => "test-key" }));
import { resumeSupplierVerification, scheduleSupplierVerification } from "./supplier-verification";

let connection: ProviderConnectionRecord;
const scope = globalThis as typeof globalThis & { __superCanvasSupplierVerification?: unknown };
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("VITEST", ""); vi.stubEnv("NEXT_PHASE", ""); vi.stubEnv("SUPPLIER_AUTO_VERIFY", "on");
  connection = { id: "connection", provider: "openai", name: "Image", encryptedSecret: "cipher", createdAt: "now", updatedAt: "now",
    config: { supplierId: "supplier", usage: "canvas", supplierVerificationRequestId: "saved-request" } };
  mocks.list.mockImplementation(async () => [structuredClone(connection)]);
  mocks.get.mockImplementation(async () => structuredClone(connection));
  mocks.save.mockImplementation(async value => { connection = value; return value; });
  mocks.plan.mockResolvedValue({ skipped: [] }); mocks.kick.mockResolvedValue(undefined);
  scope.__superCanvasSupplierVerification = { plan: mocks.plan, kick: mocks.kick };
});
afterEach(() => { delete scope.__superCanvasSupplierVerification; vi.unstubAllEnvs(); });

describe("durable automatic supplier onboarding", () => {
  it("prepares a saved canvas Key on startup without granting paid permission and clears its marker only after the plan exists", async () => {
    mocks.save.mockImplementation(async value => { expect(mocks.plan).toHaveBeenCalledWith("supplier", true, { onboarding: true }); connection = value; return value; });
    await resumeSupplierVerification();
    expect(mocks.plan).toHaveBeenCalledExactlyOnceWith("supplier", true, { onboarding: true });
    expect(connection.config.supplierVerificationRequestId).toBeUndefined();
    mocks.plan.mockClear();
    await resumeSupplierVerification();
    expect(mocks.plan).not.toHaveBeenCalled();
  });
  it("retains a retired agent Key and pending marker without scheduling a new verification plan on startup", async () => {
    connection.config.usage = "agent";
    const before = structuredClone(connection);
    await resumeSupplierVerification();
    expect(mocks.plan).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(connection).toEqual(before);
    // Startup may recover existing submitted tasks; it carries no paid drain permission.
    expect(mocks.kick).toHaveBeenCalledExactlyOnceWith();
  });
  it("keeps failed free scans pending without resubmitting an image on every read", async () => {
    mocks.plan.mockResolvedValue({ skipped: [{ connectionId: connection.id, modelId: "", reason: "offline" }] });
    await scheduleSupplierVerification("supplier");
    expect(connection.config.supplierVerificationRequestId).toBe("saved-request");
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("leaves historical verification and connection records untouched on an ordinary directory refresh", async () => {
    delete connection.config.supplierVerificationRequestId;
    const before = structuredClone(connection);
    await scheduleSupplierVerification("supplier");
    expect(mocks.plan).not.toHaveBeenCalled();
    expect(mocks.kick).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(connection).toEqual(before);
  });
  it.each(["disabled", "archived", "missing-key"])("does not rebuild history from an ineligible saved request: %s", async condition => {
    if (condition === "disabled") connection.config.usage = "disabled";
    if (condition === "archived") connection.config.supplierArchived = true;
    if (condition === "missing-key") connection.encryptedSecret = null;
    const before = structuredClone(connection);
    await scheduleSupplierVerification("supplier");
    expect(mocks.plan).not.toHaveBeenCalled();
    expect(mocks.kick).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(connection).toEqual(before);
  });
  it("coalesces simultaneous saves while retaining a newer request during the first scan", async () => {
    let finish!: () => void;
    mocks.plan.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ skipped: [] }); }));
    const first = scheduleSupplierVerification("supplier");
    await vi.waitFor(() => expect(mocks.plan).toHaveBeenCalledOnce());
    connection.config.supplierVerificationRequestId = "new-request";
    const second = scheduleSupplierVerification("supplier");
    finish();
    await Promise.all([first, second]);
    expect(mocks.plan).toHaveBeenCalledTimes(2);
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(connection.config.supplierVerificationRequestId).toBeUndefined();
    expect(mocks.kick).toHaveBeenCalledOnce();
  });
  it("leaves all saved request markers and historical verification untouched while automation is disabled", async () => {
    vi.stubEnv("SUPPLIER_AUTO_VERIFY", "off");
    const before = structuredClone(connection);
    await scheduleSupplierVerification("supplier"); await resumeSupplierVerification();
    expect(mocks.plan).not.toHaveBeenCalled(); expect(mocks.kick).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
    expect(connection).toEqual(before);
  });
});
