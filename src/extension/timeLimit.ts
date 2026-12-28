/** The same promise, but it fails if nothing has happened after `ms`. */
export function withLimit<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error(`${what} took too long`)), ms); })]).finally(() => clearTimeout(timer));
}
