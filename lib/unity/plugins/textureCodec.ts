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
  [2, 8, -2, -8],
  [5, 17, -5, -17],
  [9, 29, -9, -29],
  [13, 42, -13, -42],
  [18, 60, -18, -60],
  [24, 80, -24, -80],
  [33, 106, -33, -106],
  [47, 183, -47, -183],
];

function decodeETCBlock(
  block: Uint8Array,
  pos: number,
  out: Uint8Array,
  bx: number,
  by: number,
  w: number,
  h: number,
  hasAlpha: boolean
): void {
  let alphaBytes: Uint8Array | null = null;
  let colorPos = pos;
  if (hasAlpha) {
    alphaBytes = block.subarray(pos, pos + 8);
    colorPos = pos + 8;
  }

  const hi =
    (block[colorPos] << 24) |
    (block[colorPos + 1] << 16) |
    (block[colorPos + 2] << 8) |
    block[colorPos + 3];
  const lo =
    (block[colorPos + 4] << 24) |
    (block[colorPos + 5] << 16) |
    (block[colorPos + 6] << 8) |
    block[colorPos + 7];

  const diff = (hi & 0x02) !== 0;
  const flip = (hi & 0x01) !== 0;
  const t1 = (hi >>> 5) & 0x7;
  const t2 = (hi >>> 2) & 0x7;

  let r1: number, g1: number, b1: number;
  let r2: number, g2: number, b2: number;

  if (diff) {
    const r5 = (hi >>> 27) & 0x1f;
    const g5 = (hi >>> 19) & 0x1f;
    const b5 = (hi >>> 11) & 0x1f;
    let dr = (hi >>> 24) & 0x7;
    let dg = (hi >>> 16) & 0x7;
    let db = (hi >>> 8) & 0x7;
    if (dr >= 4) dr -= 8;
    if (dg >= 4) dg -= 8;
    if (db >= 4) db -= 8;
    r1 = (r5 << 3) | (r5 >>> 2);
    g1 = (g5 << 3) | (g5 >>> 2);
    b1 = (b5 << 3) | (b5 >>> 2);
    const r2_5 = r5 + dr;
    const g2_5 = g5 + dg;
    const b2_5 = b5 + db;
    r2 = (r2_5 << 3) | (r2_5 >>> 2);
    g2 = (g2_5 << 3) | (g2_5 >>> 2);
    b2 = (b2_5 << 3) | (b2_5 >>> 2);
  } else {
    const r1_4 = (hi >>> 28) & 0xf;
    const r2_4 = (hi >>> 24) & 0xf;
    const g1_4 = (hi >>> 20) & 0xf;
    const g2_4 = (hi >>> 16) & 0xf;
    const b1_4 = (hi >>> 12) & 0xf;
    const b2_4 = (hi >>> 8) & 0xf;
    r1 = (r1_4 << 4) | r1_4;
    r2 = (r2_4 << 4) | r2_4;
    g1 = (g1_4 << 4) | g1_4;
    g2 = (g2_4 << 4) | g2_4;
    b1 = (b1_4 << 4) | b1_4;
    b2 = (b2_4 << 4) | b2_4;
  }

  // Decode EAC alpha if ETC2_RGBA8
  let alphas: number[] | null = null;
  if (alphaBytes) {
    const base = alphaBytes[0];
    const mult = (alphaBytes[1] >>> 4) & 0xf;
    const tbl = alphaBytes[1] & 0xf;
    const EAC_MODS = [
      [-3, -6, -9, -15, 2, 5, 8, 14],
      [-3, -7, -10, -13, 2, 6, 9, 12],
      [-2, -5, -8, -13, 1, 4, 7, 12],
      [-2, -4, -6, -13, 1, 3, 5, 12],
      [-3, -6, -8, -12, 2, 5, 7, 11],
      [-3, -7, -9, -11, 2, 6, 8, 10],
      [-4, -7, -8, -11, 3, 6, 7, 10],
      [-3, -5, -8, -11, 2, 4, 7, 10],
      [-2, -6, -8, -10, 1, 5, 7, 9],
      [-2, -5, -8, -10, 1, 4, 7, 9],
      [-2, -4, -8, -10, 1, 3, 7, 9],
      [-2, -5, -7, -10, 1, 4, 6, 9],
      [-3, -4, -7, -10, 2, 3, 6, 9],
      [-1, -2, -3, -10, 0, 1, 2, 9],
      [-4, -6, -8, -9, 3, 5, 7, 8],
      [-3, -5, -7, -9, 2, 4, 6, 8],
    ];
    let bits48 = 0n;
    for (let i = 2; i < 8; i++) {
      bits48 = (bits48 << 8n) | BigInt(alphaBytes[i]);
    }
    alphas = new Array(16).fill(255);
    for (let i = 0; i < 16; i++) {
      const idx = Number((bits48 >> BigInt((15 - i) * 3)) & 0x7n);
      const val = base + EAC_MODS[tbl][idx] * (mult === 0 ? 1 / 8 : mult);
      alphas[i] = clampByte(val);
    }
  }

  for (let px = 0; px < 4; px++) {
    for (let py = 0; py < 4; py++) {
      const ix = bx * 4 + px;
      const iy = by * 4 + py;
      if (ix >= w || iy >= h) continue;
      const bitIdx = px * 4 + py;
      const msb = (lo >>> (16 + bitIdx)) & 1;
      const lsb = (lo >>> bitIdx) & 1;
      const modIdx = (msb << 1) | lsb;
      const useSecond = flip ? py >= 2 : px >= 2;
      const mod = ETC1_MODIFIERS[useSecond ? t2 : t1][modIdx];
      const br = useSecond ? r2 : r1;
      const bg = useSecond ? g2 : g1;
      const bb = useSecond ? b2 : b1;
      const outIdx = (iy * w + ix) * 4;
      out[outIdx] = clampByte(br + mod);
      out[outIdx + 1] = clampByte(bg + mod);
      out[outIdx + 2] = clampByte(bb + mod);
      out[outIdx + 3] = alphas ? alphas[px * 4 + py] : 255;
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

export function encodeRGBAToTextureFormat(
  topDownRgba: Uint8Array,
  w: number,
  h: number,
  format: number
): Uint8Array | null {
  const rgba = flipVertical(topDownRgba, w, h);
  const total = w * h;

  switch (format) {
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
