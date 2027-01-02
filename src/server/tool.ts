// What a tool of pure-computer is, and how it reads its arguments. They come from a model, so each is checked.
import type { Hand } from "../hand/hand.js";
import type { Routines } from "../routines/routines.js";

/** What the tools for windows work with. */
export interface Desk {
  hand: Hand;
  /** How the user can allow a program, in a sentence for the agent. */
  allow: string;
}

/** What all tools work with. */
export interface Session extends Desk {
  routines: Routines;
}

export type Input = Readonly<Record<string, unknown>>;

export interface ToolAnswer {
  text: string;
  /** A PNG in base64. */
  image?: string;
  isError?: boolean;
}

export interface Tool<S = Session> {
  name: string;
  description: string;
  inputSchema: object;
  run(session: S, input: Input, signal?: AbortSignal): Promise<ToolAnswer>;
}

/** An argument that is missing or wrong. */
export class BadInput extends Error {}

export function text(input: Input, key: string, required: true): string;
export function text(input: Input, key: string, required?: false): string | undefined;
export function text(input: Input, key: string, required = false): string | undefined {
  const value = input[key];
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || (required && !value)) throw new BadInput(`\`${key}\` must be a text.`);
  return value;
}

export function flag(input: Input, key: string): boolean {
  const value = input[key];
  if (value !== undefined && typeof value !== "boolean") throw new BadInput(`\`${key}\` must be true or false.`);
  return value === true;
}

export function only(input: Input, allowed: readonly string[]): void {
  const extra = Object.keys(input).find((key) => !allowed.includes(key));
  if (extra !== undefined) throw new BadInput(`Unknown argument ${JSON.stringify(extra)}. There are: ${allowed.join(", ") || "none"}.`);
}

/** Whole numbers from 1. */
export function numbers(input: Input, key: string): number[] | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item) => Number.isInteger(item) && item > 0))
    throw new BadInput(`\`${key}\` must be a list of numbers from 1.`);
  return value;
}

export function number(input: Input, key: string, required: true): number;
export function number(input: Input, key: string, required?: false): number | undefined;
export function number(input: Input, key: string, required = false): number | undefined {
  const value = input[key];
  if (value === undefined && !required) return undefined;
  if (!Number.isInteger(value) || (value as number) < 1) throw new BadInput(`\`${key}\` must be a number from 1.`);
  return value as number;
}

/** Texts by name, such as `{"who": "Ada"}`. */
export function texts(input: Input, key: string): Record<string, string> {
  const value = input[key] ?? {};
  if (typeof value !== "object" || value === null || Array.isArray(value) || !Object.values(value).every((item) => typeof item === "string"))
    throw new BadInput(`\`${key}\` must hold texts by name, such as {"who": "Ada"}.`);
  return value as Record<string, string>;
}
