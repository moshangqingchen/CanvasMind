import { z } from "zod";
import { GENERATION_SCHEMES_SETTING, GenerationSchemeSchema, type GenerationScheme } from "./generation-scheme-contract";
const listSchema = z.object({ revision: z.number().int().nonnegative(), schemes: z.array(GenerationSchemeSchema).max(100) }).strict();
export const GenerationSchemeChangeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), expectedRevision: z.number().int().nonnegative(), scheme: GenerationSchemeSchema }).strict(),
  z.object({ action: z.literal("rename"), expectedRevision: z.number().int().nonnegative(), id: z.string().min(1).max(128), name: z.string().trim().min(1).max(80) }).strict(),
  z.object({ action: z.literal("delete"), expectedRevision: z.number().int().nonnegative(), id: z.string().min(1).max(128) }).strict(),
]);
export class GenerationSchemeConflict extends Error {}
type Repository = { getApplicationSetting(key: string): Promise<unknown>; setApplicationSetting(key: string, value: unknown): Promise<void> };
/** One shared service serializes explicit edits; revision checks prevent lost list updates. */
export function createGenerationSchemeStore(repository: Repository) {
  let pending: Promise<unknown> = Promise.resolve();
  const read = async () => {
    const value = await repository.getApplicationSetting(GENERATION_SCHEMES_SETTING);
    return value === undefined ? { revision: 0, schemes: [] as GenerationScheme[] } : listSchema.parse(value);
  };
  return { read, change(input: z.infer<typeof GenerationSchemeChangeSchema>) {
    const work = pending.then(async () => {
      const change = GenerationSchemeChangeSchema.parse(input), current = await read();
      if (current.revision !== change.expectedRevision) throw new GenerationSchemeConflict();
      const schemes = [...current.schemes], id = change.action === "save" ? change.scheme.id : change.id;
      const index = schemes.findIndex(scheme => scheme.id === id);
      if (change.action === "save") {
        if (index >= 0 || schemes.length >= 100) throw new GenerationSchemeConflict();
        schemes.push(change.scheme);
      } else {
        if (index < 0) throw new GenerationSchemeConflict();
        if (change.action === "delete") schemes.splice(index, 1);
        else schemes[index] = { ...schemes[index]!, name: change.name, updatedAt: new Date().toISOString() };
      }
      const names = schemes.map(scheme => scheme.name.normalize("NFKC").toLocaleLowerCase());
      if (new Set(names).size !== names.length) throw new GenerationSchemeConflict();
      const next = { revision: current.revision + 1, schemes };
      await repository.setApplicationSetting(GENERATION_SCHEMES_SETTING, next);
      return next;
    });
    pending = work.catch(() => {});
    return work;
  } };
}
