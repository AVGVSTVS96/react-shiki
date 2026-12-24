export const outOfType = <T>(
  value: T | string | Record<string, string | number>
): T =>
  // SAFETY: tests feed runtime guards values the types forbid, as plain-JS callers can
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the value is out of type on purpose
  value as T;
