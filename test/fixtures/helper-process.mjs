// Plays the native helper over the pipe. The request's node says how it behaves.
import { createInterface } from "node:readline";

const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
for await (const line of createInterface({ input: process.stdin })) {
  const { id, op, node } = JSON.parse(line);
  if (op === "hello") write({ id, ok: true, result: { protocol: Number(process.argv[2] ?? 1), platform: "test" } });
  else if (op === "windows") write({ id, ok: true, result: [] });
  else if (node === "hang") write({ id, event: "sending" });
  else if (node === "crash") {
    write({ id, event: "sending" });
    process.stdout.write("", () => process.exit(1));
  } else if (node === "garbage") process.stdout.write("what?\n");
  else if (node === "refuse") write({ id, ok: false, error: { code: "disabled", message: "no", sent: false } });
  // Anything else is never answered, and says nothing about sending.
}
