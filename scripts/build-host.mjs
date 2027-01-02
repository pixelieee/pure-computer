// Puts what a host needs into one folder, dist/host: the library with all that it imports, its types, and the helper.
// The folder has no dependencies and can be copied anywhere; the host imports its index.js. `npm run build:host` builds
// everything that it is made of first.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const from = join(root, "dist");
const to = join(from, "host");
rmSync(to, { recursive: true, force: true });
mkdirSync(join(to, "helper"), { recursive: true });

/** Copies `index` with this ending and every file that it leads to. Gives how many they were. */
function copy(ending) {
  const files = new Set([`index${ending}`]);
  for (const file of files) {
    mkdirSync(dirname(join(to, file)), { recursive: true });
    copyFileSync(join(from, file), join(to, file));
    const text = readFileSync(join(from, file), "utf8");
    for (const [, name] of text.matchAll(/(?:from |import |import\()"(\.\.?\/[\w./-]+)\.js"/g))
      files.add(posix.join(posix.dirname(file), name) + ending);
  }
  return files.size;
}

const [code, types] = [copy(".js"), copy(".d.ts")];
for (const file of ["pure-computer-helper.exe", "UIA.dll"]) copyFileSync(join(from, "helper", file), join(to, "helper", file));
const { name, version, engines } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const manifest = { name, version, type: "module", exports: { ".": { types: "./index.d.ts", default: "./index.js" } }, engines };
writeFileSync(join(to, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${to}: ${code} files of code, ${types} of types, and the helper`);
