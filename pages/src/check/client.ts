/**
 * client.ts — reads out of an app's generated client, as text, what its API
 * document does not say: the codes each call can answer.
 * @module
 */

export interface Client {
  readonly version?: string;
  /** By the generated function's name. */
  readonly codes: ReadonlyMap<string, readonly string[]>;
  /** What each function it exports is called with, by its name. */
  readonly functions: ReadonlyMap<string, readonly string[]>;
}

/** The generated function of a call: `dismissals.bulk_set` is
 *  `dismissalsBulkSet`. */
export const functionOf = (call: string): string =>
  call.replaceAll(/[._](\w)/gu, (_, first: string) => first.toUpperCase());

const textsIn = (source: string): string[] =>
  [...source.matchAll(/"([^"]*)"/gu)].map(([, text = ""]) => text);

export function readClient(source: string): Client {
  const version = /^export const WIRE_VERSION = "([^"]*)";$/mu.exec(source)?.[1];
  const codes = [...source.matchAll(/^const (\w+)Codes = \[([^\]]*)\] as const;$/gmu)];
  return {
    ...(version !== undefined && { version }),
    functions: new Map(
      [...source.matchAll(/^export function (\w+)\(([^)]*)\)/gmu)].map(
        ([, name = "", args = ""]) => [
          name,
          args.split(",").flatMap((arg) => /^\s*(\w+)\??:/u.exec(arg)?.[1] ?? []),
        ],
      ),
    ),
    codes: new Map(codes.map(([, name = "", list = ""]) => [name, textsIn(list)])),
  };
}
