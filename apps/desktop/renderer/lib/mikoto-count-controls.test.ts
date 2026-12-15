import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { migrateMikotoAutomaticImageCountTemplates, type ModelDescriptor } from "@super-canvas/providers";
import { parameterDescriptorsFor, normalizedParametersForModel } from "./model-parameters";
import { modelEstimatedCost } from "./model-display";

describe("automatic Mikoto count controls, save and quote consistency", () => {
  it.each(["5", "16"])("keeps n2 in group%s controls, saved node parameters and per-image estimate", group => {
    const file = group === "5" ? "mikoto-g5-whole-connection.json" : "mikoto-rest-whole-connection.json";
    const raw = JSON.parse(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8"));
    const old = { ...raw.connection.config, accountKeyGroupId: group, modelScanStatus: "live" };
    const migrated = migrateMikotoAutomaticImageCountTemplates(old);
    const model = (migrated.modelCatalogModels as ModelDescriptor[]).find(model => model.id === "gpt-image-2")!;
    expect(model.metadata?.fixedOutputCount).toBeUndefined();
    expect(parameterDescriptorsFor("image-generation", "rest", model)).toContainEqual(expect.objectContaining({ key: "n", min: 1, step: 1 }));
    expect(model.parameters?.find(field => field.key === "n")?.max).toBeUndefined();
    const parameters = normalizedParametersForModel("image-generation", "rest", model, Object.freeze({ n: 2 }));
    expect(parameters.n).toBe(2);
    expect(JSON.parse(JSON.stringify({ parameters })).parameters.n).toBe(2);
    const unit = modelEstimatedCost(model, { ...parameters, n: 1 });
    const double = modelEstimatedCost(model, parameters);
    expect(unit).toBeDefined(); expect(double).toBeDefined();
    expect(Number(double!.split(" ")[0])).toBeCloseTo(Number(unit!.split(" ")[0]) * 2);
    // The old snapshot/evidence remains an immutable fixture; new metadata
    // records an official input contract, never a paid multi-image success.
    expect(old.modelCatalogModels.find((row: ModelDescriptor) => row.id === model.id).metadata.fixedOutputCount).toBe(1);
  });
});
