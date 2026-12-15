/**
 * Memoize a pure presentation projection for each immutable input snapshot.
 * A known ledger revision invalidates only the matching record. An omitted
 * revision means this record is not the currently observed ledger scope; it
 * must not replace a previously known revision with an unknown one.
 * Weak keys prevent this cache from retaining removed connection records.
 * This never caches network work, credentials, or run validation.
 */
export function createPresentationModelCache<T extends object, R>(project: (input: T) => R): (input: T, revision?: string) => R {
  const values = new WeakMap<T, { revision?: string; value: R }>();
  return (input, revision) => {
    const previous = values.get(input);
    if (previous && (revision === undefined || previous.revision === revision)) return previous.value;
    const value = project(input);
    values.set(input, { revision, value });
    return value;
  };
}
