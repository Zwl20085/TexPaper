/** Something the caller can put right. Shown as one plain sentence, without a stack. */
export class Problem extends Error {}
export function fail(m: string): never {
  throw new Problem(m);
}
