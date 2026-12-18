import { AssetValueNode, getChildField, writeAssetValueTree } from "../assetsFile";
import { TEXTURE_FORMATS } from "../classIds";
import { BundleEntry } from "../bundle";

export interface TextureInfo {
  name: string;
  width: number;
  height: number;
  format: number;
  formatName: string;
  mipCount: number;
  mipMap: boolean;
  isReadable: boolean;
  filterMode: number;
  aniso: number;
  mipBias: number;
  wrapU: number;
  wrapV: number;
  lightmapFormat: number;
  colorSpace: number;
  streamPath: string;
  streamOffset: number;
  streamSize: number;
  rawBytes: Uint8Array | null;
}

function halfToFloat(h: number): number {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : (s ? -1 : 1) * Infinity;
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function rgb565ToRgba(c: number): [number, number, number, number] {
  const r = (((c >> 11) & 0x1f) * 255) / 31;
  const g = (((c >> 5) & 0x3f) * 255) / 63;
  const b = ((c & 0x1f) * 255) / 31;
  return [r | 0, g | 0, b | 0, 255];
}

function decodeDXT1(data: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const bx = Math.ceil(w / 4);
  const by = Math.ceil(h / 4);
  let pos = 0;

  for (let y = 0; y < by; y++) {
    for (let x = 0; x < bx; x++) {
      if (pos + 8 > data.length) break;
      const c0 = data[pos] | (data[pos + 1] << 8);
      const c1 = data[pos + 2] | (data[pos + 3] << 8);
      const bits =
        data[pos + 4] |
        (data[pos + 5] << 8) |
        (data[pos + 6] << 16) |
        (data[pos + 7] << 24);
      pos += 8;

      const p0 = rgb565ToRgba(c0);
      const p1 = rgb565ToRgba(c1);
      const palette: [number, number, number, number][] = [p0, p1, [0, 0, 0, 255], [0, 0, 0, 255]];

      if (c0 > c1) {
        palette[2] = [
          ((2 * p0[0] + p1[0]) / 3) | 0,
          ((2 * p0[1] + p1[1]) / 3) | 0,
          ((2 * p0[2] + p1[2]) / 3) | 0,
          255,
        ];
        palette[3] = [
          ((p0[0] + 2 * p1[0]) / 3) | 0,
          ((p0[1] + 2 * p1[1]) / 3) | 0,
          ((p0[2] + 2 * p1[2]) / 3) | 0,
          255,
        ];
      } else {
        palette[2] = [
          ((p0[0] + p1[0]) >> 1) | 0,
          ((p0[1] + p1[1]) >> 1) | 0,
          ((p0[2] + p1[2]) >> 1) | 0,
          255,
        ];
        palette[3] = [0, 0, 0, 0];
      }

      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const ix = x * 4 + px;
          const iy = y * 4 + py;
          const code = (bits >>> ((py * 4 + px) * 2)) & 0x3;
          if (ix < w && iy < h) {
            const idx = (iy * w + ix) * 4;
            const col = palette[code];
            out[idx] = col[0];
            out[idx + 1] = col[1];
            out[idx + 2] = col[2];
            out[idx + 3] = col[3];
          }
        }
      }
    }
  }
  return out;
}

function decodeBC3AlphaChannel(data: Uint8Array, pos: number): Uint8Array {
  const a0 = data[pos];
  const a1 = data[pos + 1];
  const palette = new Uint8Array(8);
  palette[0] = a0;
  palette[1] = a1;
  if (a0 > a1) {
    for (let k = 1; k <= 6; k++) palette[k + 1] = (((7 - k) * a0 + k * a1) / 7) | 0;
  } else {
    for (let k = 1; k <= 4; k++) palette[k + 1] = (((5 - k) * a0 + k * a1) / 5) | 0;
    palette[6] = 0;
    palette[7] = 255;
  }
  const bits =
    BigInt(data[pos + 2]) |
    (BigInt(data[pos + 3]) << 8n) |
    (BigInt(data[pos + 4]) << 16n) |
    (BigInt(data[pos + 5]) << 24n) |
    (BigInt(data[pos + 6]) << 32n) |
    (BigInt(data[pos + 7]) << 40n);
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    out[i] = palette[Number((bits >> BigInt(i * 3)) & 7n)];
  }
  return out;
}

function decodeBC4(data: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const bx = Math.ceil(w / 4);
  const by = Math.ceil(h / 4);
  let pos = 0;
  for (let y = 0; y < by; y++) {
    for (let x = 0; x < bx; x++) {
      if (pos + 8 > data.length) break;
      const red = decodeBC3AlphaChannel(data, pos);
      pos += 8;
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const ix = x * 4 + px;
          const iy = y * 4 + py;
          if (ix < w && iy < h) {
            const v = red[py * 4 + px];
            const idx = (iy * w + ix) * 4;
            out[idx] = v;
            out[idx + 1] = v;
            out[idx + 2] = v;
            out[idx + 3] = 255;
          }
        }
      }
    }
  }
  return out;
}

function decodeBC5(data: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const bx = Math.ceil(w / 4);
  const by = Math.ceil(h / 4);
  let pos = 0;
  for (let y = 0; y < by; y++) {
    for (let x = 0; x < bx; x++) {
      if (pos + 16 > data.length) break;
      const chR = decodeBC3AlphaChannel(data, pos);
      const chG = decodeBC3AlphaChannel(data, pos + 8);
      pos += 16;
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const ix = x * 4 + px;
          const iy = y * 4 + py;
          if (ix < w && iy < h) {
            const r = chR[py * 4 + px];
            const g = chG[py * 4 + px];
            // Reconstruct tangent-space Z for Unity BC5 normal maps preview
            const nx = (r / 255) * 2 - 1;
            const ny = (g / 255) * 2 - 1;
            const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
            const idx = (iy * w + ix) * 4;
            out[idx] = r;
            out[idx + 1] = g;
            out[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
            out[idx + 3] = 255;
          }
        }
      }
    }
  }
  return out;
}

function decodeDXT5(data: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const bx = Math.ceil(w / 4);
  const by = Math.ceil(h / 4);
  let pos = 0;

  for (let y = 0; y < by; y++) {
    for (let x = 0; x < bx; x++) {
      if (pos + 16 > data.length) break;
      const a0 = data[pos];
      const a1 = data[pos + 1];
      const alphaPalette = [a0, a1, 0, 0, 0, 0, 0, 0];
      if (a0 > a1) {
        for (let k = 1; k <= 6; k++) {
          alphaPalette[k + 1] = (((7 - k) * a0 + k * a1) / 7) | 0;
        }
      } else {
        for (let k = 1; k <= 4; k++) {
          alphaPalette[k + 1] = (((5 - k) * a0 + k * a1) / 5) | 0;
        }
        alphaPalette[6] = 0;
        alphaPalette[7] = 255;
      }

      const abits =
        BigInt(data[pos + 2]) |
        (BigInt(data[pos + 3]) << 8n) |
        (BigInt(data[pos + 4]) << 16n) |
        (BigInt(data[pos + 5]) << 24n) |
        (BigInt(data[pos + 6]) << 32n) |
        (BigInt(data[pos + 7]) << 40n);

      const c0 = data[pos + 8] | (data[pos + 9] << 8);
      const c1 = data[pos + 10] | (data[pos + 11] << 8);
      const cbits =
        data[pos + 12] |
        (data[pos + 13] << 8) |
        (data[pos + 14] << 16) |
        (data[pos + 15] << 24);
      pos += 16;

      const p0 = rgb565ToRgba(c0);
      const p1 = rgb565ToRgba(c1);
      const cPal: [number, number, number][] = [
        [p0[0], p0[1], p0[2]],
        [p1[0], p1[1], p1[2]],
        [
          ((2 * p0[0] + p1[0]) / 3) | 0,
          ((2 * p0[1] + p1[1]) / 3) | 0,
          ((2 * p0[2] + p1[2]) / 3) | 0,
        ],
        [
          ((p0[0] + 2 * p1[0]) / 3) | 0,
          ((p0[1] + 2 * p1[1]) / 3) | 0,
          ((p0[2] + 2 * p1[2]) / 3) | 0,
        ],
      ];

      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          const i = py * 4 + px;
          const ix = x * 4 + px;
          const iy = y * 4 + py;
          if (ix < w && iy < h) {
            const cCode = (cbits >>> (i * 2)) & 0x3;
            const aCode = Number((abits >> BigInt(i * 3)) & 0x7n);
            const idx = (iy * w + ix) * 4;
            out[idx] = cPal[cCode][0];
            out[idx + 1] = cPal[cCode][1];
            out[idx + 2] = cPal[cCode][2];
            out[idx + 3] = alphaPalette[aCode];
          }
        }
      }
    }
  }
  return out;
}

const ETC1_MODIFIERS = [
  [2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183],
];
const ETC2_DIST = [3, 6, 11, 16, 23, 32, 41, 64];
const EAC_MODS = [
  [-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12],
  [-2, -5, -8, -13, 1, 4, 7, 12], [-2, -4, -6, -13, 1, 3, 5, 12],
  [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10],
  [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10],
  [-2, -6, -8, -10, 1, 5, 7, 9], [-2, -5, -8, -10, 1, 4, 7, 9],
  [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9],
  [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9],
  [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8],
];
const x4 = (v: number) => (v << 4) | v;
const x5 = (v: number) => (v << 3) | (v >> 2);
const x6 = (v: number) => (v << 2) | (v >> 4);
const x7 = (v: number) => (v << 1) | (v >> 6);
const sx3 = (v: number) => (v >= 4 ? v - 8 : v);
const cl = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Full ETC1/ETC2 colour block (8 bytes) -> 16 RGB triplets, pixel index = y*4+x. punch = RGB8A1 mode. */
function decodeEtc2Color(b: Uint8Array, o: number, rgb: Uint8Array, alpha: Uint8Array | null): void {
  const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
  const msb = (b[o + 4] << 8) | b[o + 5];
  const lsb = (b[o + 6] << 8) | b[o + 7];
  const diff = (b3 >> 1) & 1;
  const flip = b3 & 1;
  const idxOf = (x: number, y: number) => {
    const k = x * 4 + y;
    return (((msb >> k) & 1) << 1) | ((lsb >> k) & 1);
  };
  const put = (x: number, y: number, r: number, g: number, bl: number) => {
    const i = (y * 4 + x) * 3;
    rgb[i] = cl(r); rgb[i + 1] = cl(g); rgb[i + 2] = cl(bl);
  };
  const punch = alpha !== null;
  if (alpha) alpha.fill(255);

  const R = b0 >> 3, G = b1 >> 3, B = b2 >> 3;
  const r2 = R + sx3(b0 & 7), g2 = G + sx3(b1 & 7), bb2 = B + sx3(b2 & 7);

  const paint = (pal: number[][]) => {
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const c = pal[idxOf(x, y)];
        put(x, y, c[0], c[1], c[2]);
      }
  };

  if (diff && (r2 < 0 || r2 > 31)) {
    // T mode
    const r1 = ((b0 >> 1) & 0xc) | (b0 & 3), g1 = b1 >> 4, b1c = b1 & 15;
    const rr2 = b2 >> 4, gg2 = b2 & 15, bb = b3 >> 4;
    const dist = ETC2_DIST[(((b3 >> 2) & 3) << 1) | (b3 & 1)];
    const c0 = [x4(r1), x4(g1), x4(b1c)], c1 = [x4(rr2), x4(gg2), x4(bb)];
    paint([c0, [c1[0] + dist, c1[1] + dist, c1[2] + dist], c1, [c1[0] - dist, c1[1] - dist, c1[2] - dist]]);
  } else if (diff && (g2 < 0 || g2 > 31)) {
    // H mode
    const r1 = (b0 >> 3) & 15, g1 = ((b0 & 7) << 1) | ((b1 >> 4) & 1);
    const bl1 = (b1 & 8) | ((b1 & 3) << 1) | (b2 >> 7);
    const rr2 = (b2 >> 3) & 15, gg2 = ((b2 & 7) << 1) | (b3 >> 7), bl2 = (b3 >> 3) & 15;
    const v1 = (r1 << 8) | (g1 << 4) | bl1, v2 = (rr2 << 8) | (gg2 << 4) | bl2;
    const dist = ETC2_DIST[(b3 & 4) | ((b3 & 1) << 1) | (v1 >= v2 ? 1 : 0)];
    const c1 = [x4(r1), x4(g1), x4(bl1)], c2 = [x4(rr2), x4(gg2), x4(bl2)];
    paint([
      [c1[0] + dist, c1[1] + dist, c1[2] + dist], [c1[0] - dist, c1[1] - dist, c1[2] - dist],
      [c2[0] + dist, c2[1] + dist, c2[2] + dist], [c2[0] - dist, c2[1] - dist, c2[2] - dist],
    ]);
  } else if (diff && (bb2 < 0 || bb2 > 31)) {
    // Planar mode
    const ro = x6((b0 >> 1) & 0x3f);
    const go = x7(((b0 & 1) << 6) | ((b1 >> 1) & 0x3f));
    const bo = x6(((b1 & 1) << 5) | (b2 & 0x18) | ((b2 & 3) << 1) | (b3 >> 7));
    const rh = x6((((b3 >> 2) & 0x1f) << 1) | (b3 & 1));
    const gh = x7(b[o + 4] >> 1);
    const bh = x6(((b[o + 4] & 1) << 5) | (b[o + 5] >> 3));
    const rv = x6(((b[o + 5] & 7) << 3) | (b[o + 6] >> 5));
    const gv = x7(((b[o + 6] & 0x1f) << 2) | (b[o + 7] >> 6));
    const bv = x6(b[o + 7] & 0x3f);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++)
        put(x, y,
          (x * (rh - ro) + y * (rv - ro) + 4 * ro + 2) >> 2,
          (x * (gh - go) + y * (gv - go) + 4 * go + 2) >> 2,
          (x * (bh - bo) + y * (bv - bo) + 4 * bo + 2) >> 2);
  } else {
    // ETC1 individual / differential
    let ra: number, ga: number, ba: number, rb: number, gb: number, bb_: number;
    if (diff) {
      ra = x5(R); ga = x5(G); ba = x5(B); rb = x5(r2); gb = x5(g2); bb_ = x5(bb2);
    } else {
      ra = x4(b0 >> 4); rb = x4(b0 & 15); ga = x4(b1 >> 4); gb = x4(b1 & 15); ba = x4(b2 >> 4); bb_ = x4(b2 & 15);
    }
    const t1 = ETC1_MODIFIERS[(b3 >> 5) & 7], t2 = ETC1_MODIFIERS[(b3 >> 2) & 7];
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const second = flip ? y >= 2 : x >= 2;
        const t = second ? t2 : t1;
        const i = idxOf(x, y);
        const m = i === 0 ? t[0] : i === 1 ? t[1] : i === 2 ? -t[0] : -t[1];
        put(x, y, (second ? rb : ra) + m, (second ? gb : ga) + m, (second ? bb_ : ba) + m);
      }
  }
  void punch;
}

/** EAC single channel block (8 bytes) -> 16 values, index y*4+x. */
function decodeEac(b: Uint8Array, o: number, out: Uint8Array): void {
  const base = b[o], mult = b[o + 1] >> 4, tbl = EAC_MODS[b[o + 1] & 15];
  let bits = 0n;
  for (let i = 2; i < 8; i++) bits = (bits << 8n) | BigInt(b[o + i]);
  for (let k = 0; k < 16; k++) { // k = x*4+y
    const idx = Number((bits >> BigInt((15 - k) * 3)) & 7n);
    const x = k >> 2, y = k & 3;
    out[y * 4 + x] = cl(base + tbl[idx] * mult);
  }
}

const etcRgb = new Uint8Array(48);
const etcA = new Uint8Array(16);
function decodeETCBlock(
  block: Uint8Array, pos: number, out: Uint8Array,
  bx: number, by: number, w: number, h: number, hasAlpha: boolean
): void {
  if (hasAlpha) {
    decodeEac(block, pos, etcA);
    decodeEtc2Color(block, pos + 8, etcRgb, null);
  } else {
    decodeEtc2Color(block, pos, etcRgb, null);
  }
  for (let y = 0; y < 4; y++) {
    const iy = by * 4 + y;
    if (iy >= h) break;
    for (let x = 0; x < 4; x++) {
      const ix = bx * 4 + x;
      if (ix >= w) break;
      const o = (iy * w + ix) * 4, i = (y * 4 + x);
      out[o] = etcRgb[i * 3]; out[o + 1] = etcRgb[i * 3 + 1]; out[o + 2] = etcRgb[i * 3 + 2];
      out[o + 3] = hasAlpha ? etcA[i] : 255;
    }
  }
}

export function decodeTextureToRGBA(
  raw: Uint8Array,
  w: number,
  h: number,
  format: number
): Uint8Array | null {
  if (w <= 0 || h <= 0) return null;
  const total = w * h;
  let rgba: Uint8Array = new Uint8Array(total * 4);

  switch (format) {
    case 4: // RGBA32
      rgba.set(raw.subarray(0, total * 4));
      break;
    case 5: // ARGB32
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i * 4 + 1];
        rgba[i * 4 + 1] = raw[i * 4 + 2];
        rgba[i * 4 + 2] = raw[i * 4 + 3];
        rgba[i * 4 + 3] = raw[i * 4];
      }
      break;
    case 14: // BGRA32
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i * 4 + 2];
        rgba[i * 4 + 1] = raw[i * 4 + 1];
        rgba[i * 4 + 2] = raw[i * 4];
        rgba[i * 4 + 3] = raw[i * 4 + 3];
      }
      break;
    case 3: // RGB24
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i * 3];
        rgba[i * 4 + 1] = raw[i * 3 + 1];
        rgba[i * 4 + 2] = raw[i * 3 + 2];
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 1: // Alpha8
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = 255;
        rgba[i * 4 + 1] = 255;
        rgba[i * 4 + 2] = 255;
        rgba[i * 4 + 3] = raw[i];
      }
      break;
    case 63: // R8
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i];
        rgba[i * 4 + 1] = 0;
        rgba[i * 4 + 2] = 0;
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 7: // RGB565
      for (let i = 0; i < total; i++) {
        const c = raw[i * 2] | (raw[i * 2 + 1] << 8);
        const [r, g, b, a] = rgb565ToRgba(c);
        rgba[i * 4] = r;
        rgba[i * 4 + 1] = g;
        rgba[i * 4 + 2] = b;
        rgba[i * 4 + 3] = a;
      }
      break;
    case 13: // RGBA4444
      for (let i = 0; i < total; i++) {
        const v = raw[i * 2] | (raw[i * 2 + 1] << 8);
        rgba[i * 4] = ((v >>> 12) & 0xf) * 17;
        rgba[i * 4 + 1] = ((v >>> 8) & 0xf) * 17;
        rgba[i * 4 + 2] = ((v >>> 4) & 0xf) * 17;
        rgba[i * 4 + 3] = (v & 0xf) * 17;
      }
      break;
    case 2: // ARGB4444
      for (let i = 0; i < total; i++) {
        const v = raw[i * 2] | (raw[i * 2 + 1] << 8);
        rgba[i * 4 + 3] = ((v >>> 12) & 0xf) * 17;
        rgba[i * 4] = ((v >>> 8) & 0xf) * 17;
        rgba[i * 4 + 1] = ((v >>> 4) & 0xf) * 17;
        rgba[i * 4 + 2] = (v & 0xf) * 17;
      }
      break;
    case 17: // RGBAHalf
      for (let i = 0; i < total; i++) {
        for (let ch = 0; ch < 4; ch++) {
          const h16 = raw[i * 8 + ch * 2] | (raw[i * 8 + ch * 2 + 1] << 8);
          rgba[i * 4 + ch] = clampByte(halfToFloat(h16) * 255);
        }
      }
      break;
    case 20: {
      // RGBAFloat
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      for (let i = 0; i < total; i++) {
        for (let ch = 0; ch < 4; ch++) {
          rgba[i * 4 + ch] = clampByte(dv.getFloat32((i * 4 + ch) * 4, true) * 255);
        }
      }
      break;
    }
    case 9: // R16
      for (let i = 0; i < total; i++) {
        const v = (raw[i * 2] | (raw[i * 2 + 1] << 8)) >>> 8;
        rgba[i * 4] = v;
        rgba[i * 4 + 1] = v;
        rgba[i * 4 + 2] = v;
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 62: // RG16
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i * 2];
        rgba[i * 4 + 1] = raw[i * 2 + 1];
        rgba[i * 4 + 2] = 0;
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 15: // RHalf
      for (let i = 0; i < total; i++) {
        const v = clampByte(halfToFloat(raw[i * 2] | (raw[i * 2 + 1] << 8)) * 255);
        rgba[i * 4] = v;
        rgba[i * 4 + 1] = v;
        rgba[i * 4 + 2] = v;
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 16: // RGHalf
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = clampByte(halfToFloat(raw[i * 4] | (raw[i * 4 + 1] << 8)) * 255);
        rgba[i * 4 + 1] = clampByte(halfToFloat(raw[i * 4 + 2] | (raw[i * 4 + 3] << 8)) * 255);
        rgba[i * 4 + 2] = 0;
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 18: {
      // RFloat
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      for (let i = 0; i < total; i++) {
        const v = clampByte(dv.getFloat32(i * 4, true) * 255);
        rgba[i * 4] = v;
        rgba[i * 4 + 1] = v;
        rgba[i * 4 + 2] = v;
        rgba[i * 4 + 3] = 255;
      }
      break;
    }
    case 19: {
      // RGFloat
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = clampByte(dv.getFloat32(i * 8, true) * 255);
        rgba[i * 4 + 1] = clampByte(dv.getFloat32(i * 8 + 4, true) * 255);
        rgba[i * 4 + 2] = 0;
        rgba[i * 4 + 3] = 255;
      }
      break;
    }
    case 72: // RG32
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i * 4 + 1];
        rgba[i * 4 + 1] = raw[i * 4 + 3];
        rgba[i * 4 + 2] = 0;
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 73: // RGB48
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i * 6 + 1];
        rgba[i * 4 + 1] = raw[i * 6 + 3];
        rgba[i * 4 + 2] = raw[i * 6 + 5];
        rgba[i * 4 + 3] = 255;
      }
      break;
    case 74: // RGBA64
      for (let i = 0; i < total; i++) {
        rgba[i * 4] = raw[i * 8 + 1];
        rgba[i * 4 + 1] = raw[i * 8 + 3];
        rgba[i * 4 + 2] = raw[i * 8 + 5];
        rgba[i * 4 + 3] = raw[i * 8 + 7];
      }
      break;
    case 10: // DXT1
      rgba = decodeDXT1(raw, w, h);
      break;
    case 12: // DXT5
      rgba = decodeDXT5(raw, w, h);
      break;
    case 26: // BC4
      rgba = decodeBC4(raw, w, h);
      break;
    case 27: // BC5
      rgba = decodeBC5(raw, w, h);
      break;
    case 34: // ETC_RGB4
    case 45: {
      // ETC2_RGB4
      const bx = Math.ceil(w / 4);
      const by = Math.ceil(h / 4);
      let pos = 0;
      for (let y = 0; y < by; y++) {
        for (let x = 0; x < bx; x++) {
          if (pos + 8 > raw.length) break;
          decodeETCBlock(raw, pos, rgba, x, y, w, h, false);
          pos += 8;
        }
      }
      break;
    }
    case 47: {
      // ETC2_RGBA8
      const bx = Math.ceil(w / 4);
      const by = Math.ceil(h / 4);
      let pos = 0;
      for (let y = 0; y < by; y++) {
        for (let x = 0; x < bx; x++) {
          if (pos + 16 > raw.length) break;
          decodeETCBlock(raw, pos, rgba, x, y, w, h, true);
          pos += 16;
        }
      }
      break;
    }
    default:
      return null;
  }

  // Unity textures are stored bottom-up -> flip vertically for Canvas display
  const flipped = new Uint8Array(w * h * 4);
  const rowSize = w * 4;
  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * rowSize;
    flipped.set(rgba.subarray(srcRow, srcRow + rowSize), y * rowSize);
  }
  return flipped;
}

function flipVertical(rgba: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const row = w * 4;
  for (let y = 0; y < h; y++) {
    out.set(rgba.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  }
  return out;
}

function encodeDXTBlockColors(
  pixels: Uint8Array,
  indices: number[]
): { c0: number; c1: number; mask: number } {
  let minR = 255, minG = 255, minB = 255;
  let maxR = 0, maxG = 0, maxB = 0;
  for (const idx of indices) {
    const r = pixels[idx];
    const g = pixels[idx + 1];
    const b = pixels[idx + 2];
    if (r < minR) minR = r;
    if (g < minG) minG = g;
    if (b < minB) minB = b;
    if (r > maxR) maxR = r;
    if (g > maxG) maxG = g;
    if (b > maxB) maxB = b;
  }
  const to565 = (r: number, g: number, b: number) =>
    ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  let c0 = to565(maxR, maxG, maxB);
  let c1 = to565(minR, minG, minB);
  if (c0 < c1) {
    const t = c0;
    c0 = c1;
    c1 = t;
  }
  const p0 = rgb565ToRgba(c0);
  const p1 = rgb565ToRgba(c1);
  const pal = [
    p0,
    p1,
    [
      ((2 * p0[0] + p1[0]) / 3) | 0,
      ((2 * p0[1] + p1[1]) / 3) | 0,
      ((2 * p0[2] + p1[2]) / 3) | 0,
    ],
    [
      ((p0[0] + 2 * p1[0]) / 3) | 0,
      ((p0[1] + 2 * p1[1]) / 3) | 0,
      ((p0[2] + 2 * p1[2]) / 3) | 0,
    ],
  ];
  let mask = 0;
  for (let i = 0; i < 16; i++) {
    const idx = indices[i];
    const r = pixels[idx];
    const g = pixels[idx + 1];
    const b = pixels[idx + 2];
    let best = 0;
    let bestDist = 1e9;
    for (let k = 0; k < 4; k++) {
      const dr = r - pal[k][0];
      const dg = g - pal[k][1];
      const db = b - pal[k][2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        best = k;
      }
    }
    mask |= best << (i * 2);
  }
  return { c0, c1, mask: mask >>> 0 };
}

/** Crunched formats can't be re-crunched in the browser: map to the same-family uncompressed format. */
export function resolveEncodeFormat(format: number): number {
  const map: Record<number, number> = { 28: 10, 29: 12, 64: 45, 65: 47, 46: 47 };
  return map[format] ?? format;
}

function blockPixels(rgba: Uint8Array, w: number, h: number, bx: number, by: number, px: Uint8Array): void {
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const sx = Math.min(w - 1, bx * 4 + x), sy = Math.min(h - 1, by * 4 + y);
      const s = (sy * w + sx) * 4, d = (y * 4 + x) * 4;
      px[d] = rgba[s]; px[d + 1] = rgba[s + 1]; px[d + 2] = rgba[s + 2]; px[d + 3] = rgba[s + 3];
    }
}

/** ETC1-style (valid ETC2) colour block encoder: tries flip x {individual, differential}, best table per half. */
function encodeEtcColorBlock(px: Uint8Array, out: Uint8Array, o: number): void {
  let best = Infinity;
  const bestBytes = new Uint8Array(8);
  const tmp = new Uint8Array(8);
  for (let flip = 0; flip < 2; flip++) {
    const halfOf = (x: number, y: number) => (flip ? (y >= 2 ? 1 : 0) : x >= 2 ? 1 : 0);
    const avg = [[0, 0, 0], [0, 0, 0]];
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const h = halfOf(x, y), i = (y * 4 + x) * 4;
        avg[h][0] += px[i]; avg[h][1] += px[i + 1]; avg[h][2] += px[i + 2];
      }
    for (const a of avg) { a[0] /= 8; a[1] /= 8; a[2] /= 8; }
    for (let diff = 0; diff < 2; diff++) {
      const q: number[][] = [[], []];
      const cols: number[][] = [[], []];
      if (diff) {
        for (let c = 0; c < 3; c++) {
          const qa = Math.max(0, Math.min(31, Math.round((avg[0][c] * 31) / 255)));
          let qb = Math.max(0, Math.min(31, Math.round((avg[1][c] * 31) / 255)));
          qb = Math.max(qa - 4, Math.min(qa + 3, qb));
          q[0][c] = qa; q[1][c] = qb;
          cols[0][c] = x5(qa); cols[1][c] = x5(qb);
        }
      } else {
        for (let h = 0; h < 2; h++)
          for (let c = 0; c < 3; c++) {
            const v = Math.max(0, Math.min(15, Math.round(avg[h][c] / 17)));
            q[h][c] = v; cols[h][c] = x4(v);
          }
      }
      let total = 0;
      const tbl = [0, 0];
      const idx = new Uint8Array(16);
      for (let h = 0; h < 2; h++) {
        let hb = Infinity, ht = 0;
        const hi = new Uint8Array(16);
        for (let t = 0; t < 8; t++) {
          const mods = [ETC1_MODIFIERS[t][0], ETC1_MODIFIERS[t][1], -ETC1_MODIFIERS[t][0], -ETC1_MODIFIERS[t][1]];
          let err = 0;
          const ti = new Uint8Array(16);
          for (let y = 0; y < 4; y++)
            for (let x = 0; x < 4; x++) {
              if (halfOf(x, y) !== h) continue;
              const i = (y * 4 + x) * 4;
              let pb = Infinity, pi = 0;
              for (let m = 0; m < 4; m++) {
                const dr = cl(cols[h][0] + mods[m]) - px[i], dg = cl(cols[h][1] + mods[m]) - px[i + 1], db = cl(cols[h][2] + mods[m]) - px[i + 2];
                const e = dr * dr + dg * dg + db * db;
                if (e < pb) { pb = e; pi = m; }
              }
              err += pb; ti[y * 4 + x] = pi;
            }
          if (err < hb) { hb = err; ht = t; hi.set(ti); }
        }
        total += hb; tbl[h] = ht;
        for (let k = 0; k < 16; k++) if (halfOf(k & 3, k >> 2) === h) idx[k] = hi[k];
      }
      if (total >= best) continue;
      best = total;
      if (diff) {
        tmp[0] = (q[0][0] << 3) | ((q[1][0] - q[0][0]) & 7);
        tmp[1] = (q[0][1] << 3) | ((q[1][1] - q[0][1]) & 7);
        tmp[2] = (q[0][2] << 3) | ((q[1][2] - q[0][2]) & 7);
      } else {
        tmp[0] = (q[0][0] << 4) | q[1][0]; tmp[1] = (q[0][1] << 4) | q[1][1]; tmp[2] = (q[0][2] << 4) | q[1][2];
      }
      tmp[3] = (tbl[0] << 5) | (tbl[1] << 2) | (diff << 1) | flip;
      let msb = 0, lsb = 0;
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const k = x * 4 + y, v = idx[y * 4 + x];
          msb |= (v >> 1) << k; lsb |= (v & 1) << k;
        }
      tmp[4] = msb >> 8; tmp[5] = msb & 255; tmp[6] = lsb >> 8; tmp[7] = lsb & 255;
      bestBytes.set(tmp);
    }
  }
  out.set(bestBytes, o);
}

function encodeEacBlock(px: Uint8Array, ch: number, out: Uint8Array, o: number): void {
  let mn = 255, mx = 0;
  for (let i = 0; i < 16; i++) { const v = px[i * 4 + ch]; if (v < mn) mn = v; if (v > mx) mx = v; }
  let best = Infinity, bt = 0, bm = 1, bb = mn;
  const bi = new Uint8Array(16);
  const ti = new Uint8Array(16);
  const mid = Math.round((mn + mx) / 2);
  for (let t = 0; t < 16; t++) {
    const tb = EAC_MODS[t];
    const range = tb[7] - tb[0];
    const m0 = Math.max(1, Math.round((mx - mn) / range));
    for (const m of [m0, m0 + 1]) {
      if (m > 15) continue;
      for (const base of [mid, mn + Math.round((mx - mn) / 2) - 1, mid + 1]) {
        let err = 0;
        for (let i = 0; i < 16; i++) {
          const v = px[i * 4 + ch];
          let pb = Infinity, pi = 0;
          for (let k = 0; k < 8; k++) {
            const d = cl(base + tb[k] * m) - v;
            if (d * d < pb) { pb = d * d; pi = k; }
          }
          err += pb; ti[i] = pi;
          if (err >= best) break;
        }
        if (err < best) { best = err; bt = t; bm = m; bb = base; bi.set(ti); }
      }
    }
    if (best === 0) break;
  }
  out[o] = Math.max(0, Math.min(255, bb));
  out[o + 1] = (bm << 4) | bt;
  let bits = 0n;
  for (let k = 0; k < 16; k++) { // k = x*4+y
    const x = k >> 2, y = k & 3;
    bits = (bits << 3n) | BigInt(bi[y * 4 + x]);
  }
  for (let i = 0; i < 6; i++) out[o + 2 + i] = Number((bits >> BigInt((5 - i) * 8)) & 255n);
}

function encodeEtc(rgba: Uint8Array, w: number, h: number, withAlpha: boolean): Uint8Array {
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4), bs = withAlpha ? 16 : 8;
  const out = new Uint8Array(bw * bh * bs);
  const px = new Uint8Array(64);
  let o = 0;
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      blockPixels(rgba, w, h, bx, by, px);
      if (withAlpha) { encodeEacBlock(px, 3, out, o); o += 8; }
      encodeEtcColorBlock(px, out, o); o += 8;
    }
  return out;
}

export function encodeRGBAToTextureFormat(
  topDownRgba: Uint8Array,
  w: number,
  h: number,
  format: number
): Uint8Array | null {
  const rgba = flipVertical(topDownRgba, w, h);
  const total = w * h;

  switch (resolveEncodeFormat(format)) {
    case 34: case 45: return encodeEtc(rgba, w, h, false);
    case 47: return encodeEtc(rgba, w, h, true);
    case 4: // RGBA32
      return rgba;
    case 5: {
      // ARGB32
      const out = new Uint8Array(total * 4);
      for (let i = 0; i < total; i++) {
        out[i * 4] = rgba[i * 4 + 3];
        out[i * 4 + 1] = rgba[i * 4];
        out[i * 4 + 2] = rgba[i * 4 + 1];
        out[i * 4 + 3] = rgba[i * 4 + 2];
      }
      return out;
    }
    case 14: {
      // BGRA32
      const out = new Uint8Array(total * 4);
      for (let i = 0; i < total; i++) {
        out[i * 4] = rgba[i * 4 + 2];
        out[i * 4 + 1] = rgba[i * 4 + 1];
        out[i * 4 + 2] = rgba[i * 4];
        out[i * 4 + 3] = rgba[i * 4 + 3];
      }
      return out;
    }
    case 3: {
      // RGB24
      const out = new Uint8Array(total * 3);
      for (let i = 0; i < total; i++) {
        out[i * 3] = rgba[i * 4];
        out[i * 3 + 1] = rgba[i * 4 + 1];
        out[i * 3 + 2] = rgba[i * 4 + 2];
      }
      return out;
    }
    case 1: {
      // Alpha8
      const out = new Uint8Array(total);
      for (let i = 0; i < total; i++) out[i] = rgba[i * 4 + 3];
      return out;
    }
    case 63: {
      // R8
      const out = new Uint8Array(total);
      for (let i = 0; i < total; i++) out[i] = rgba[i * 4];
      return out;
    }
    case 7: {
      // RGB565
      const out = new Uint8Array(total * 2);
      for (let i = 0; i < total; i++) {
        const c =
          ((rgba[i * 4] >> 3) << 11) |
          ((rgba[i * 4 + 1] >> 2) << 5) |
          (rgba[i * 4 + 2] >> 3);
        out[i * 2] = c & 0xff;
        out[i * 2 + 1] = (c >> 8) & 0xff;
      }
      return out;
    }
    case 13: {
      // RGBA4444
      const out = new Uint8Array(total * 2);
      for (let i = 0; i < total; i++) {
        const v =
          ((rgba[i * 4] >> 4) << 12) |
          ((rgba[i * 4 + 1] >> 4) << 8) |
          ((rgba[i * 4 + 2] >> 4) << 4) |
          (rgba[i * 4 + 3] >> 4);
        out[i * 2] = v & 0xff;
        out[i * 2 + 1] = (v >> 8) & 0xff;
      }
      return out;
    }
    case 10: {
      // DXT1
      const bx = Math.ceil(w / 4);
      const by = Math.ceil(h / 4);
      const out = new Uint8Array(bx * by * 8);
      let pos = 0;
      for (let y = 0; y < by; y++) {
        for (let x = 0; x < bx; x++) {
          const indices: number[] = [];
          for (let py = 0; py < 4; py++) {
            for (let px = 0; px < 4; px++) {
              const ix = Math.min(x * 4 + px, w - 1);
              const iy = Math.min(y * 4 + py, h - 1);
              indices.push((iy * w + ix) * 4);
            }
          }
          const { c0, c1, mask } = encodeDXTBlockColors(rgba, indices);
          out[pos++] = c0 & 0xff;
          out[pos++] = (c0 >> 8) & 0xff;
          out[pos++] = c1 & 0xff;
          out[pos++] = (c1 >> 8) & 0xff;
          out[pos++] = mask & 0xff;
          out[pos++] = (mask >>> 8) & 0xff;
          out[pos++] = (mask >>> 16) & 0xff;
          out[pos++] = (mask >>> 24) & 0xff;
        }
      }
      return out;
    }
    case 12: {
      // DXT5
      const bx = Math.ceil(w / 4);
      const by = Math.ceil(h / 4);
      const out = new Uint8Array(bx * by * 16);
      let pos = 0;
      for (let y = 0; y < by; y++) {
        for (let x = 0; x < bx; x++) {
          const indices: number[] = [];
          let minA = 255, maxA = 0;
          for (let py = 0; py < 4; py++) {
            for (let px = 0; px < 4; px++) {
              const ix = Math.min(x * 4 + px, w - 1);
              const iy = Math.min(y * 4 + py, h - 1);
              const idx = (iy * w + ix) * 4;
              indices.push(idx);
              const a = rgba[idx + 3];
              if (a < minA) minA = a;
              if (a > maxA) maxA = a;
            }
          }
          const a0 = maxA;
          const a1 = minA;
          const aPal = [a0, a1, 0, 0, 0, 0, 0, 0];
          if (a0 > a1) {
            for (let k = 1; k <= 6; k++) aPal[k + 1] = (((7 - k) * a0 + k * a1) / 7) | 0;
          } else {
            for (let k = 1; k <= 4; k++) aPal[k + 1] = (((5 - k) * a0 + k * a1) / 5) | 0;
            aPal[6] = 0;
            aPal[7] = 255;
          }
          let abits = 0n;
          for (let i = 0; i < 16; i++) {
            const a = rgba[indices[i] + 3];
            let best = 0;
            let bestD = 999;
            for (let k = 0; k < 8; k++) {
              const d = Math.abs(a - aPal[k]);
              if (d < bestD) {
                bestD = d;
                best = k;
              }
            }
            abits |= BigInt(best) << BigInt(i * 3);
          }
          out[pos++] = a0;
          out[pos++] = a1;
          for (let b = 0; b < 6; b++) {
            out[pos++] = Number((abits >> BigInt(b * 8)) & 0xffn);
          }
          const { c0, c1, mask } = encodeDXTBlockColors(rgba, indices);
          out[pos++] = c0 & 0xff;
          out[pos++] = (c0 >> 8) & 0xff;
          out[pos++] = c1 & 0xff;
          out[pos++] = (c1 >> 8) & 0xff;
          out[pos++] = mask & 0xff;
          out[pos++] = (mask >>> 8) & 0xff;
          out[pos++] = (mask >>> 16) & 0xff;
          out[pos++] = (mask >>> 24) & 0xff;
        }
      }
      return out;
    }
    default:
      return null;
  }
}

export function extractTextureInfo(
  node: AssetValueNode,
  bundleEntries?: BundleEntry[],
  externalResS?: Map<string, Uint8Array>
): TextureInfo {
  const name = String(getChildField(node, "m_Name")?.value ?? "Texture");
  const width = Number(getChildField(node, "m_Width")?.value ?? 0);
  const height = Number(getChildField(node, "m_Height")?.value ?? 0);
  const format = Number(getChildField(node, "m_TextureFormat")?.value ?? 4);
  const mipCount = Number(getChildField(node, "m_MipCount")?.value ?? 1);
  const mipMap = Boolean(getChildField(node, "m_MipMap")?.value ?? false);
  const isReadable = Boolean(
    getChildField(node, "m_IsReadable")?.value ??
      getChildField(node, "m_ReadAllowed")?.value ??
      false
  );
  const settings = getChildField(node, "m_TextureSettings");
  const filterMode = Number(getChildField(settings, "m_FilterMode")?.value ?? 1);
  const aniso = Number(getChildField(settings, "m_Aniso")?.value ?? 1);
  const mipBias = Number(getChildField(settings, "m_MipBias")?.value ?? 0);
  const wrapU = Number(
    getChildField(settings, "m_WrapU")?.value ??
      getChildField(settings, "m_WrapMode")?.value ??
      0
  );
  const wrapV = Number(getChildField(settings, "m_WrapV")?.value ?? wrapU);
  const lightmapFormat = Number(getChildField(node, "m_LightmapFormat")?.value ?? 0);
  const colorSpace = Number(getChildField(node, "m_ColorSpace")?.value ?? 0);

  const streamData = getChildField(node, "m_StreamData");
  const streamOffset = Number(getChildField(streamData, "offset")?.value ?? 0);
  const streamSize = Number(getChildField(streamData, "size")?.value ?? 0);
  const streamPath = String(getChildField(streamData, "path")?.value ?? "");

  const imgField = getChildField(node, "image data");
  let rawBytes: Uint8Array | null =
    imgField?.bytes && imgField.bytes.length > 0 ? imgField.bytes : null;

  if ((!rawBytes || rawBytes.length === 0) && streamSize > 0 && streamPath) {
    const cleanName = streamPath.replace(/^archive:\/\//i, "").split("/").pop() || streamPath;
    if (bundleEntries) {
      const found = bundleEntries.find(
        (e) => e.name === cleanName || e.name.endsWith("/" + cleanName)
      );
      if (found) {
        rawBytes = found.data.slice(streamOffset, streamOffset + streamSize);
      }
    }
    if ((!rawBytes || rawBytes.length === 0) && externalResS) {
      const extData = externalResS.get(cleanName);
      if (extData) {
        rawBytes = extData.slice(streamOffset, streamOffset + streamSize);
      }
    }
  }

  return {
    name,
    width,
    height,
    format,
    formatName: TEXTURE_FORMATS[format] ?? `Format_${format}`,
    mipCount,
    mipMap,
    isReadable,
    filterMode,
    aniso,
    mipBias,
    wrapU,
    wrapV,
    lightmapFormat,
    colorSpace,
    streamPath,
    streamOffset,
    streamSize,
    rawBytes,
  };
}

export function encodeTga32(topDownRgba: Uint8Array, w: number, h: number): Uint8Array {
  const header = new Uint8Array(18);
  header[2] = 2; // uncompressed true-color
  header[12] = w & 0xff;
  header[13] = (w >> 8) & 0xff;
  header[14] = h & 0xff;
  header[15] = (h >> 8) & 0xff;
  header[16] = 32;
  header[17] = 0x20; // top-down origin

  const out = new Uint8Array(18 + w * h * 4);
  out.set(header, 0);
  let p = 18;
  for (let i = 0; i < w * h; i++) {
    out[p++] = topDownRgba[i * 4 + 2]; // B
    out[p++] = topDownRgba[i * 4 + 1]; // G
    out[p++] = topDownRgba[i * 4]; // R
    out[p++] = topDownRgba[i * 4 + 3]; // A
  }
  return out;
}

export function buildModifiedTextureBytes(
  node: AssetValueNode,
  opts: {
    name: string;
    format: number;
    mipMap: boolean;
    isReadable: boolean;
    filterMode: number;
    aniso: number;
    mipBias: number;
    wrapU: number;
    wrapV: number;
    lightmapFormat: number;
    colorSpace: number;
    rgbaPixels: Uint8Array;
    width: number;
    height: number;
  },
  bigEndian = false
): Uint8Array {
  const encoded = encodeRGBAToTextureFormat(
    opts.rgbaPixels,
    opts.width,
    opts.height,
    opts.format
  );
  if (!encoded) {
    throw new Error(
      `Encoding to format ${TEXTURE_FORMATS[opts.format] ?? opts.format} is not supported. Try RGBA32, RGB24, DXT1, or DXT5.`
    );
  }

  const setField = (parent: AssetValueNode | undefined, key: string, val: string | number | boolean) => {
    const f = getChildField(parent, key);
    if (f) f.value = val;
  };

  setField(node, "m_Name", opts.name);
  setField(node, "m_Width", opts.width);
  setField(node, "m_Height", opts.height);
  setField(node, "m_TextureFormat", opts.format);
  setField(node, "m_CompleteImageSize", encoded.length);
  setField(node, "m_MipCount", 1);
  setField(node, "m_MipMap", opts.mipMap);
  setField(node, "m_IsReadable", opts.isReadable);
  setField(node, "m_ReadAllowed", opts.isReadable);
  setField(node, "m_LightmapFormat", opts.lightmapFormat);
  setField(node, "m_ColorSpace", opts.colorSpace);

  const settings = getChildField(node, "m_TextureSettings");
  setField(settings, "m_FilterMode", opts.filterMode);
  setField(settings, "m_Aniso", opts.aniso);
  setField(settings, "m_MipBias", opts.mipBias);
  setField(settings, "m_WrapU", opts.wrapU);
  setField(settings, "m_WrapMode", opts.wrapU);
  setField(settings, "m_WrapV", opts.wrapV);

  const streamData = getChildField(node, "m_StreamData");
  setField(streamData, "offset", 0);
  setField(streamData, "size", 0);
  setField(streamData, "path", "");

  const imgField = getChildField(node, "image data");
  if (imgField) {
    imgField.bytes = encoded;
  }

  return writeAssetValueTree(node, bigEndian);
}
