// Plays the native helper over the pipe. The request's node says how it behaves.
import { createInterface } from "node:readline";
import { PROTOCOL } from "../../dist/hand/protocol.js";

const later = new Map();
const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
for await (const line of createInterface({ input: process.stdin })) {
  const { id, op, node } = JSON.parse(line);
  if (op === "stop") {
    for (const [waiting, answer] of later) if (waiting <= id) answer();
    continue;
  }
  if (op === "hello") write({ id, ok: true, result: { protocol: Number(process.argv[2] ?? PROTOCOL), platform: "test" } });
  else if (op === "windows") write({ id, ok: true, result: [] });
  else if (node === "hang") write({ id, event: "sending" });
  else if (node === "crash") {
    write({ id, event: "sending" });
    process.stdout.write("", () => process.exit(1));
  } else if (node === "garbage") process.stdout.write("what?\n");
  else if (node === "wait") later.set(id, () => write({ id, ok: false, error: { code: "stopped", message: "stop", sent: false } }));
  else if (node === "refuse") write({ id, ok: false, error: { code: "disabled", message: "no", sent: false } });
  // Anything else is never answered, and says nothing about sending.
}
