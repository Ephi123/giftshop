// A small animated GIF writer. Each frame gets its own 256 colours (median cut), with
// light dithering so photos don't show bands.

type Pixels = Uint8Array | Uint8ClampedArray;

const MAX_COLORS = 256;
const DITHER = 0.6;

/** 15-bit colour: 5 bits each of red, green and blue. */
const bin = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
const clamp = (value: number) => (value < 0 ? 0 : value > 255 ? 255 : value);

type Box = { bins: number[]; count: number; channel: number; spread: number };

/** Up to 256 colours that represent the frame best. */
function buildPalette(rgba: Pixels): number[][] {
  const count = new Uint32Array(32768);
  const sums = [new Float64Array(32768), new Float64Array(32768), new Float64Array(32768)];
  for (let i = 0; i < rgba.length; i += 4) {
    const key = bin(rgba[i], rgba[i + 1], rgba[i + 2]);
    count[key] += 1;
    for (let channel = 0; channel < 3; channel += 1) sums[channel][key] += rgba[i + channel];
  }
  const level = (key: number, channel: number) => (key >> (10 - channel * 5)) & 31;
  const makeBox = (bins: number[]): Box => {
    const low = [31, 31, 31], high = [0, 0, 0];
    let total = 0;
    for (const key of bins) {
      total += count[key];
      for (let channel = 0; channel < 3; channel += 1) {
        low[channel] = Math.min(low[channel], level(key, channel));
        high[channel] = Math.max(high[channel], level(key, channel));
      }
    }
    const spreads = high.map((value, channel) => value - low[channel]);
    const spread = Math.max(...spreads);
    return { bins, count: total, channel: spreads.indexOf(spread), spread };
  };

  const boxes = [makeBox(Array.from(count.keys()).filter((key) => count[key] > 0))];
  while (boxes.length < MAX_COLORS) {
    // Split where the most pixels would be furthest from their colour.
    let widest = -1;
    boxes.forEach((box, index) => {
      if (box.spread > 0 && (widest < 0 || box.count * box.spread > boxes[widest].count * boxes[widest].spread)) widest = index;
    });
    if (widest < 0) break;
    const box = boxes[widest];
    const sorted = box.bins.sort((a, b) => level(a, box.channel) - level(b, box.channel));
    let seen = 0;
    let cut = 1;
    for (; cut < sorted.length - 1; cut += 1) {
      seen += count[sorted[cut - 1]];
      if (seen >= box.count / 2) break;
    }
    boxes.splice(widest, 1, makeBox(sorted.slice(0, cut)), makeBox(sorted.slice(cut)));
  }
  return boxes.map((box) => sums.map((sum) => Math.round(box.bins.reduce((total, key) => total + sum[key], 0) / box.count)));
}

/** Each pixel's palette number; what rounding loses is passed on to the next pixels. */
function mapToPalette(rgba: Pixels, width: number, height: number, palette: number[][]): Uint8Array {
  const nearest = new Int16Array(32768).fill(-1);
  const find = (r: number, g: number, b: number) => {
    const key = bin(r, g, b);
    if (nearest[key] >= 0) return nearest[key];
    let best = 0;
    let bestDistance = Infinity;
    palette.forEach((color, index) => {
      const distance = (color[0] - r) ** 2 + (color[1] - g) ** 2 + (color[2] - b) ** 2;
      if (distance < bestDistance) { best = index; bestDistance = distance; }
    });
    nearest[key] = best;
    return best;
  };
  const indexes = new Uint8Array(width * height);
  // Rows of carried error, with a spare pixel on each side.
  let row = new Float32Array((width + 2) * 3);
  let next = new Float32Array((width + 2) * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = (y * width + x) * 4;
      const at = (x + 1) * 3;
      const r = clamp(rgba[pixel] + row[at]), g = clamp(rgba[pixel + 1] + row[at + 1]), b = clamp(rgba[pixel + 2] + row[at + 2]);
      const index = find(r, g, b);
      indexes[y * width + x] = index;
      const wanted = [r, g, b];
      for (let channel = 0; channel < 3; channel += 1) {
        const error = ((wanted[channel] - palette[index][channel]) * DITHER) / 16;
        row[at + 3 + channel] += error * 7;
        next[at - 3 + channel] += error * 3;
        next[at + channel] += error * 5;
        next[at + 3 + channel] += error;
      }
    }
    [row, next] = [next, row];
    next.fill(0);
  }
  return indexes;
}

/** GIF's LZW compression, for 8-bit palette numbers. */
function compress(indexes: Uint8Array, out: number[]) {
  const CLEAR = 256, END = 257;
  let block: number[] = [];
  let bits = 0, bitCount = 0, codeSize = 9, nextCode = 258;
  let table = new Map<number, number>();
  const flush = () => {
    if (!block.length) return;
    out.push(block.length);
    for (const byte of block) out.push(byte);
    block = [];
  };
  const write = (code: number) => {
    bits |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      block.push(bits & 255);
      bits >>>= 8;
      bitCount -= 8;
      if (block.length === 255) flush();
    }
  };
  out.push(8);
  write(CLEAR);
  let prefix = indexes[0];
  for (let i = 1; i < indexes.length; i += 1) {
    const key = (prefix << 8) | indexes[i];
    const known = table.get(key);
    if (known !== undefined) { prefix = known; continue; }
    write(prefix);
    if (nextCode < 4096) {
      table.set(key, nextCode);
      if (nextCode === 1 << codeSize) codeSize += 1;
      nextCode += 1;
    } else {
      write(CLEAR);
      table = new Map();
      codeSize = 9;
      nextCode = 258;
    }
    prefix = indexes[i];
  }
  write(prefix);
  write(END);
  if (bitCount > 0) block.push(bits & 255);
  flush();
  out.push(0);
}

/** An endlessly repeating GIF of RGBA frames that all have the same size. */
export function encodeGif(frames: Pixels[], width: number, height: number, frameMs: number): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  const text = (value: string) => { for (const letter of value) out.push(letter.charCodeAt(0)); };
  const short = (value: number) => out.push(value & 255, (value >> 8) & 255);
  text("GIF89a");
  short(width);
  short(height);
  out.push(0x70, 0, 0); // no shared palette: every frame has its own
  out.push(0x21, 0xff, 11);
  text("NETSCAPE2.0");
  out.push(3, 1, 0, 0, 0); // repeat forever
  for (const rgba of frames) {
    const palette = buildPalette(rgba);
    out.push(0x21, 0xf9, 4, 0);
    short(Math.round(frameMs / 10));
    out.push(0, 0);
    out.push(0x2c, 0, 0, 0, 0);
    short(width);
    short(height);
    out.push(0x87); // own palette of 256 colours
    for (let i = 0; i < MAX_COLORS; i += 1) out.push(...(palette[i] || [0, 0, 0]));
    compress(mapToPalette(rgba, width, height, palette), out);
  }
  out.push(0x3b);
  return new Uint8Array(out);
}
