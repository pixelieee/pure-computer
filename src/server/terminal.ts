// The person at this terminal: an answer to a question, or a lesson. During a lesson a line that they type is a comment;
// with nothing typed Enter and Esc end the lesson.
import { clearLine, createInterface, cursorTo, type Interface } from "node:readline";
import { createInterface as createAsker } from "node:readline/promises";
import type { ReadStream, WriteStream } from "node:tty";
import type { Person } from "../routines/lesson.js";

export async function ask(question: string, input: ReadStream, output: WriteStream): Promise<string> {
  const terminal = createAsker({ input, output });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}

/** The terminal for one lesson. `close` lets go of the keyboard, whatever became of the lesson. */
export function person(input: ReadStream, output: WriteStream): Person & { close(): void } {
  let line: Interface | undefined;
  return {
    print(text) {
      // What is being typed moves down, below the new line.
      const typing = line?.line;
      if (typing) {
        cursorTo(output, 0);
        clearLine(output, 0);
      }
      output.write(`${text}\n`);
      if (typing) line?.prompt(true);
    },
    ended: (hear) =>
      new Promise((resolve) => {
        const typed = createInterface({ input, output, terminal: true, prompt: "", historySize: 0 });
        line = typed;
        const end = (save: boolean) => {
          resolve(save);
          typed.close();
        };
        typed.on("line", (text) => (text.trim() ? hear(text.trim()) : end(true)));
        typed.on("SIGINT", () => end(false)).on("close", () => resolve(false));
        input.on("keypress", (_, key: { name?: string }) => {
          if (key.name !== "escape") return;
          if (!typed.line) return end(false);
          // Empties the line, from its end to its beginning.
          typed.write(null, { ctrl: true, name: "e" });
          typed.write(null, { ctrl: true, name: "u" });
        });
      }),
    close: () => line?.close(),
  };
}
