// A small way to describe data an AI is asked for, written once: the server turns it into the strict JSON schema
// it sends, and the app uses it to check what came back. Anything of the wrong kind is dropped, never guessed.
export type Shape =
  | { readonly kind: "text"; readonly max: number }
  | { readonly kind: "one"; readonly of: readonly string[] }
  | { readonly kind: "whole"; readonly min: number; readonly max: number }
  | { readonly kind: "yes" }
  | { readonly kind: "list"; readonly of: Shape; readonly max: number }
  | { readonly kind: "thing"; readonly parts: Readonly<Record<string, Shape>> };

export type Infer<S> =
  S extends { kind: "text" } ? string
  : S extends { kind: "one"; of: readonly (infer T)[] } ? T
  : S extends { kind: "whole" } ? number
  : S extends { kind: "yes" } ? boolean
  : S extends { kind: "list"; of: infer I } ? Infer<I>[]
  : S extends { kind: "thing"; parts: infer P } ? { -readonly [K in keyof P]: Infer<P[K]> }
  : never;

/** Text of up to `max` characters (longer answers are cut). */
export const text = (max = 600) => ({ kind: "text", max }) as const;
/** One of these words. */
export const one = <const T extends readonly string[]>(...of: T) => ({ kind: "one", of }) as const;
export const whole = (min: number, max: number) => ({ kind: "whole", min, max }) as const;
/** Yes or no. */
export const yes = { kind: "yes" } as const;
export const list = <const S extends Shape>(of: S, max = 20) => ({ kind: "list", of, max }) as const;
export const thing = <const P extends Record<string, Shape>>(parts: P) => ({ kind: "thing", parts }) as const;

/** The JSON schema for a shape (every part required, nothing extra, as strict schemas want). */
export function schemaOf(s: Shape): Record<string, unknown> {
  switch (s.kind) {
    case "text": return { type: "string" };
    case "one": return { type: "string", enum: [...s.of] };
    case "whole": return { type: "integer" };
    case "yes": return { type: "boolean" };
    case "list": return { type: "array", items: schemaOf(s.of) };
    case "thing": return { type: "object", additionalProperties: false, properties: Object.fromEntries(Object.entries(s.parts).map(([k, v]) => [k, schemaOf(v)])), required: Object.keys(s.parts) };
  }
}

/** The value when it has this shape, cleaned (spaces trimmed, too much cut off, broken list entries left out); undefined when it doesn't. */
export function readShape<const S extends Shape>(s: S, v: unknown): Infer<S> | undefined {
  return read(s, v) as Infer<S> | undefined;
}
function read(s: Shape, v: unknown): unknown {
  switch (s.kind) {
    case "text": return typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, s.max) : undefined;
    case "one": return typeof v === "string" && s.of.includes(v) ? v : undefined;
    case "whole": return typeof v === "number" && Number.isInteger(v) && v >= s.min && v <= s.max ? v : undefined;
    case "yes": return typeof v === "boolean" ? v : undefined;
    case "list": return Array.isArray(v) ? v.map((x) => read(s.of, x)).filter((x) => x !== undefined).slice(0, s.max) : undefined;
    case "thing": {
      if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
      const out: Record<string, unknown> = {};
      for (const [k, part] of Object.entries(s.parts)) {
        const x = read(part, (v as Record<string, unknown>)[k]);
        if (x === undefined) return undefined;
        out[k] = x;
      }
      return out;
    }
  }
}
