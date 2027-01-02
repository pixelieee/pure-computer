// What the user says about a step, such as "take the newest one". It is an instruction to the agent: a run stops there. A
// text that changes from run to run stands in it as the name of its parameter in braces.
import { NotRoutine } from "./routine.js";
import { secretText } from "../safety/secrets.js";

type Texts = Readonly<Record<string, string>>;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The comment as it is kept, undefined for an empty one. `texts` are what the parameters are now: where one of them is a
 * whole word of the comment, its name takes the place. Throws when something looks like a secret.
 */
export function toComment(said: string, texts: Texts): string | undefined {
  const text = said.trim();
  if (secretText(text)) throw new NotRoutine("The comment has something that looks like a card number, a key or a token. Say it without that.");
  const names = Object.keys(texts)
    .filter((name) => texts[name]!.length > 1)
    .sort((a, b) => texts[b]!.length - texts[a]!.length);
  if (!names.length) return text || undefined;
  const words = new RegExp(`(?<![\\p{L}\\p{N}])(${names.map((name) => escaped(texts[name]!)).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return text.replace(words, (word) => `{${names.find((name) => texts[name] === word)}}`) || undefined;
}

/** The comment with what the parameters are in this run. */
export const fillComment = (comment: string, texts: Texts): string =>
  comment.replace(/\{([^{}]+)\}/g, (all, name: string) => (Object.hasOwn(texts, name) ? texts[name]! : all));
