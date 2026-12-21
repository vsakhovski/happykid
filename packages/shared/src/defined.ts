/**
 * Check an internal invariant before using a lookup or indexed value.
 *
 * @param value - Result expected to exist after validation.
 * @returns The original value, including zero and false.
 */
export function defined<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected a value after validation');
  return value;
}
