// What is asked of the person at this terminal: an answer, or the key that ends a lesson.
import type { ReadStream, WriteStream } from "node:tty";
import { createInterface } from "node:readline/promises";

export async function ask(question: string, input: ReadStream, output: WriteStream): Promise<string> {
  const terminal = createInterface({ input, output });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}

/** Settles with true at Enter, and with false at Esc, at Ctrl+C or when the terminal is gone. Hears only this terminal. */
export function ended(input: ReadStream): Promise<boolean> {
  return new Promise((resolve) => {
    const end = (save: boolean) => {
      input.off("data", hear).off("end", gone);
      input.setRawMode(false);
      input.pause();
      resolve(save);
    };
    const gone = () => end(false);
    const hear = (keys: Buffer) => {
      const key = keys.toString();
      if (key === "\r" || key === "\n") end(true);
      else if (key === "\u001b" || key === "\u0003") end(false);
    };
    input.setRawMode(true);
    input.on("data", hear).on("end", gone).resume();
  });
}
