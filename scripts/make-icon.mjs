import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const size = 32;
const xorSize = size * size * 4;
const andRow = Math.ceil(size / 32) * 4;
const andSize = andRow * size;
const dibSize = 40 + xorSize + andSize;
const fileSize = 6 + 16 + dibSize;
const buf = Buffer.alloc(fileSize);

buf.writeUInt16LE(0, 0);
buf.writeUInt16LE(1, 2);
buf.writeUInt16LE(1, 4);
buf[6] = size;
buf[7] = size;
buf[8] = 0;
buf[9] = 0;
buf.writeUInt16LE(1, 10);
buf.writeUInt16LE(32, 12);
buf.writeUInt32LE(dibSize, 14);
buf.writeUInt32LE(22, 18);

const dib = 22;
buf.writeUInt32LE(40, dib);
buf.writeInt32LE(size, dib + 4);
buf.writeInt32LE(size * 2, dib + 8);
buf.writeUInt16LE(1, dib + 12);
buf.writeUInt16LE(32, dib + 14);
buf.writeUInt32LE(0, dib + 16);
buf.writeUInt32LE(xorSize + andSize, dib + 20);

function setPixel(x, y, r, g, b, a = 255) {
  const row = size - 1 - y;
  const i = dib + 40 + (row * size + x) * 4;
  buf[i] = b;
  buf[i + 1] = g;
  buf[i + 2] = r;
  buf[i + 3] = a;
}

for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const edge = x < 2 || y < 2 || x > 29 || y > 29;
    setPixel(x, y, edge ? 26 : 232, edge ? 18 : 160, edge ? 8 : 74);
  }
}

// crude "G" mark
for (let y = 8; y <= 23; y++) {
  setPixel(9, y, 26, 18, 8);
  setPixel(10, y, 26, 18, 8);
}
for (let x = 9; x <= 22; x++) {
  setPixel(x, 8, 26, 18, 8);
  setPixel(x, 9, 26, 18, 8);
  setPixel(x, 22, 26, 18, 8);
  setPixel(x, 23, 26, 18, 8);
}
for (let y = 16; y <= 23; y++) {
  setPixel(21, y, 26, 18, 8);
  setPixel(22, y, 26, 18, 8);
}
for (let x = 15; x <= 22; x++) {
  setPixel(x, 16, 26, 18, 8);
  setPixel(x, 17, 26, 18, 8);
}

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../assets/icon.ico");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, buf);
console.log(`Wrote ${out}`);
