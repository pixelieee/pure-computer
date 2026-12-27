// Reads the colours of a PNG with 8 bits for each of red, green and blue, as the helper writes it.
import { inflateSync } from "node:zlib";

/** Gives `at(x, y)`, the colour of a pixel as `rrggbb`. */
export function readPng(base64) {
  const file = Buffer.from(base64, "base64");
  const data = [];
  let [width, height] = [0, 0];
  for (let i = 8; i < file.length; ) {
    const length = file.readUInt32BE(i);
    const kind = file.toString("latin1", i + 4, i + 8);
    const part = file.subarray(i + 8, i + 8 + length);
    if (kind === "IHDR") [width, height] = [part.readUInt32BE(0), part.readUInt32BE(4)];
    if (kind === "IDAT") data.push(part);
    i += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 3;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x < 3 ? 0 : pixels[y * stride + x - 3];
      const up = y ? pixels[(y - 1) * stride + x] : 0;
      const corner = x < 3 || !y ? 0 : pixels[(y - 1) * stride + x - 3];
      const guess = left + up - corner;
      const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      const add = [0, left, up, (left + up) >> 1, paeth][filter];
      pixels[y * stride + x] = raw[y * (stride + 1) + 1 + x] + add;
    }
  }
  return { width, height, at: (x, y) => pixels.toString("hex", y * stride + x * 3, y * stride + x * 3 + 3) };
}
