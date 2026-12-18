// Pure TypeScript LZ4 & LZMA1 codecs for UnityFS Asset Bundles and TPK databases

export function decompressLZ4Block(
  src: Uint8Array,
  uncompressedSize?: number
): Uint8Array {
  const out: Uint8Array | number[] = uncompressedSize
    ? new Uint8Array(uncompressedSize)
    : [];
  let outPos = 0;
  let i = 0;
  const n = src.length;

  const pushByte = (b: number) => {
    if (out instanceof Uint8Array) {
      if (outPos < out.length) out[outPos++] = b;
    } else {
      out.push(b);
    }
  };

  while (i < n) {
    const token = src[i++];
    let litLen = token >>> 4;
    if (litLen === 15) {
      while (i < n) {
        const b = src[i++];
        litLen += b;
        if (b !== 255) break;
      }
    }
    if (out instanceof Uint8Array) {
      const copyLen = Math.min(litLen, n - i, out.length - outPos);
      out.set(src.subarray(i, i + copyLen), outPos);
      outPos += copyLen;
      i += litLen;
    } else {
      for (let k = 0; k < litLen && i < n; k++) {
        out.push(src[i++]);
      }
    }

    if (i >= n) break;
    if (uncompressedSize && outPos >= uncompressedSize) break;

    const offset = src[i] | (src[i + 1] << 8);
    i += 2;
    if (offset === 0) {
      throw new Error("Invalid LZ4 block: zero match offset");
    }

    let matchLen = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      while (i < n) {
        const b = src[i++];
        matchLen += b;
        if (b !== 255) break;
      }
    }

    for (let k = 0; k < matchLen; k++) {
      if (out instanceof Uint8Array) {
        const srcIdx = outPos - offset;
        pushByte(srcIdx >= 0 ? out[srcIdx] : 0);
      } else {
        const srcIdx = out.length - offset;
        out.push(srcIdx >= 0 ? out[srcIdx] : 0);
      }
    }
  }

  return out instanceof Uint8Array ? out.subarray(0, outPos) : new Uint8Array(out);
}

export function compressLZ4Block(src: Uint8Array): Uint8Array {
  const n = src.length;
  if (n === 0) return new Uint8Array(0);

  const HASH_LOG = 16;
  const HASH_SIZE = 1 << HASH_LOG;
  const hashTable = new Int32Array(HASH_SIZE).fill(-1);

  const out = new Uint8Array(n + Math.ceil(n / 255) + 16);
  let op = 0;
  let anchor = 0;
  let ip = 0;
  const mflimit = n - 12;

  const writeLen = (len: number) => {
    while (len >= 255) {
      out[op++] = 255;
      len -= 255;
    }
    out[op++] = len;
  };

  const hash4 = (pos: number) => {
    const v =
      (src[pos] |
        (src[pos + 1] << 8) |
        (src[pos + 2] << 16) |
        (src[pos + 3] << 24)) >>>
      0;
    return (Math.imul(v, 2654435761) >>> (32 - HASH_LOG)) & (HASH_SIZE - 1);
  };

  if (n >= 13) {
    while (ip < mflimit) {
      const h = hash4(ip);
      const ref = hashTable[h];
      hashTable[h] = ip;

      if (
        ref >= 0 &&
        ip - ref < 65535 &&
        src[ref] === src[ip] &&
        src[ref + 1] === src[ip + 1] &&
        src[ref + 2] === src[ip + 2] &&
        src[ref + 3] === src[ip + 3]
      ) {
        let matchLen = 4;
        const maxMatch = n - 5 - ip;
        while (
          matchLen < maxMatch &&
          src[ref + matchLen] === src[ip + matchLen]
        ) {
          matchLen++;
        }

        const litLen = ip - anchor;
        const tokenPos = op++;
        const litCode = Math.min(litLen, 15);
        const matchCode = Math.min(matchLen - 4, 15);
        out[tokenPos] = (litCode << 4) | matchCode;

        if (litLen >= 15) writeLen(litLen - 15);
        if (litLen > 0) {
          out.set(src.subarray(anchor, anchor + litLen), op);
          op += litLen;
        }

        const offset = ip - ref;
        out[op++] = offset & 0xff;
        out[op++] = (offset >>> 8) & 0xff;

        if (matchLen - 4 >= 15) writeLen(matchLen - 4 - 15);

        ip += matchLen;
        anchor = ip;
        continue;
      }
      ip++;
    }
  }

  const lastLit = n - anchor;
  const tokenPos = op++;
  out[tokenPos] = Math.min(lastLit, 15) << 4;
  if (lastLit >= 15) writeLen(lastLit - 15);
  if (lastLit > 0) {
    out.set(src.subarray(anchor, n), op);
    op += lastLit;
  }

  return out.slice(0, op);
}

// ---------- Pure TS LZMA1 Decoder & Encoder (UnityFS 5-byte props + stream) ----------

const kNumBitModelTotalBits = 11;
const kBitModelTotal = 1 << kNumBitModelTotalBits;
const kNumMoveBits = 5;
const kNumStates = 12;
const kNumPosBitsMax = 4;
const kNumPosStatesMax = 1 << kNumPosBitsMax;
const kLenNumLowBits = 3;
const kLenNumLowSymbols = 1 << kLenNumLowBits;
const kLenNumMidBits = 3;
const kLenNumMidSymbols = 1 << kLenNumMidBits;
const kLenNumHighBits = 8;
const kLenNumHighSymbols = 1 << kLenNumHighBits;
const kNumLenToPosStates = 4;
const kNumAlignBits = 4;
const kStartPosModelIndex = 4;
const kEndPosModelIndex = 14;
const kNumFullDistances = 1 << (kEndPosModelIndex >> 1);
const kMatchMinLen = 2;

function getLenToPosState(len: number): number {
  const l = len - kMatchMinLen;
  return l < kNumLenToPosStates ? l : kNumLenToPosStates - 1;
}

class RangeDecoder {
  private src: Uint8Array;
  private pos = 0;
  public range = 0xffffffff;
  public code = 0;

  constructor(src: Uint8Array, startOffset: number) {
    this.src = src;
    this.pos = startOffset;
    if (this.pos + 5 > src.length) {
      throw new Error("LZMA stream truncated");
    }
    this.pos += 1; // skip leading byte (usually 0)
    for (let i = 0; i < 4; i++) {
      this.code = ((this.code << 8) | this.src[this.pos++]) >>> 0;
    }
  }

  private normalize(): void {
    if (this.range < 0x01000000) {
      this.range = (this.range << 8) >>> 0;
      const b = this.pos < this.src.length ? this.src[this.pos++] : 0;
      this.code = ((this.code << 8) | b) >>> 0;
    }
  }

  decodeBit(probs: Uint16Array, idx: number): number {
    const prob = probs[idx];
    const bound = ((this.range >>> kNumBitModelTotalBits) * prob) >>> 0;
    if (this.code < bound) {
      this.range = bound;
      probs[idx] = (prob + ((kBitModelTotal - prob) >>> kNumMoveBits)) & 0xffff;
      this.normalize();
      return 0;
    } else {
      this.range = (this.range - bound) >>> 0;
      this.code = (this.code - bound) >>> 0;
      probs[idx] = (prob - (prob >>> kNumMoveBits)) & 0xffff;
      this.normalize();
      return 1;
    }
  }

  decodeDirectBits(numTotalBits: number): number {
    let res = 0;
    for (let i = numTotalBits; i > 0; i--) {
      this.range >>>= 1;
      const t = (this.code - this.range) >>> 31;
      this.code = (this.code - (this.range & (t - 1))) >>> 0;
      res = (res << 1) | (1 - t);
      this.normalize();
    }
    return res;
  }

  decodeBitTree(probs: Uint16Array, offset: number, numBits: number): number {
    let m = 1;
    for (let i = 0; i < numBits; i++) {
      m = (m << 1) + this.decodeBit(probs, offset + m);
    }
    return m - (1 << numBits);
  }

  decodeReverseBitTree(
    probs: Uint16Array,
    offset: number,
    numBits: number
  ): number {
    let m = 1;
    let sym = 0;
    for (let i = 0; i < numBits; i++) {
      const bit = this.decodeBit(probs, offset + m);
      m = (m << 1) + bit;
      sym |= bit << i;
    }
    return sym;
  }
}

class LenDecoder {
  choice = new Uint16Array(2).fill(kBitModelTotal >> 1);
  low = Array.from({ length: kNumPosStatesMax }, () =>
    new Uint16Array(kLenNumLowSymbols).fill(kBitModelTotal >> 1)
  );
  mid = Array.from({ length: kNumPosStatesMax }, () =>
    new Uint16Array(kLenNumMidSymbols).fill(kBitModelTotal >> 1)
  );
  high = new Uint16Array(kLenNumHighSymbols).fill(kBitModelTotal >> 1);

  decode(rc: RangeDecoder, posState: number): number {
    if (rc.decodeBit(this.choice, 0) === 0) {
      return rc.decodeBitTree(this.low[posState], 0, kLenNumLowBits);
    }
    if (rc.decodeBit(this.choice, 1) === 0) {
      return (
        kLenNumLowSymbols +
        rc.decodeBitTree(this.mid[posState], 0, kLenNumMidBits)
      );
    }
    return (
      kLenNumLowSymbols +
      kLenNumMidSymbols +
      rc.decodeBitTree(this.high, 0, kLenNumHighBits)
    );
  }
}

export function decompressUnityLZMA(
  src: Uint8Array,
  uncompressedSize: number
): Uint8Array {
  if (src.length < 10) throw new Error("LZMA data too short");
  const prop0 = src[0];
  if (prop0 >= 9 * 5 * 5) throw new Error("Invalid LZMA properties");
  const lc = prop0 % 9;
  const rem = Math.floor(prop0 / 9);
  const lp = rem % 5;
  const pb = Math.floor(rem / 5);
  const posMask = (1 << pb) - 1;
  const litPosMask = (1 << lp) - 1;

  const rc = new RangeDecoder(src, 5);
  const out = new Uint8Array(uncompressedSize);
  let outPos = 0;

  const litProbs = new Uint16Array(0x300 << (lc + lp)).fill(
    kBitModelTotal >> 1
  );
  const isMatch = new Uint16Array(kNumStates << kNumPosBitsMax).fill(
    kBitModelTotal >> 1
  );
  const isRep = new Uint16Array(kNumStates).fill(kBitModelTotal >> 1);
  const isRepG0 = new Uint16Array(kNumStates).fill(kBitModelTotal >> 1);
  const isRepG1 = new Uint16Array(kNumStates).fill(kBitModelTotal >> 1);
  const isRepG2 = new Uint16Array(kNumStates).fill(kBitModelTotal >> 1);
  const isRep0Long = new Uint16Array(kNumStates << kNumPosBitsMax).fill(
    kBitModelTotal >> 1
  );
  const posSlotDecoders = Array.from({ length: kNumLenToPosStates }, () =>
    new Uint16Array(1 << 6).fill(kBitModelTotal >> 1)
  );
  const posDecoders = new Uint16Array(
    kNumFullDistances - kEndPosModelIndex + 2
  ).fill(kBitModelTotal >> 1);
  const alignDecoder = new Uint16Array(1 << kNumAlignBits).fill(
    kBitModelTotal >> 1
  );
  const lenDec = new LenDecoder();
  const repLenDec = new LenDecoder();

  let state = 0;
  let rep0 = 0;
  let rep1 = 0;
  let rep2 = 0;
  let rep3 = 0;

  while (outPos < uncompressedSize) {
    const posState = outPos & posMask;
    if (rc.decodeBit(isMatch, (state << kNumPosBitsMax) + posState) === 0) {
      const prevByte = outPos > 0 ? out[outPos - 1] : 0;
      const litIdx =
        (((outPos & litPosMask) << lc) + (prevByte >>> (8 - lc))) * 0x300;
      let symbol = 1;
      if (state >= 7) {
        let matchByte = outPos > rep0 ? out[outPos - rep0 - 1] : 0;
        do {
          const matchBit = (matchByte >>> 7) & 1;
          matchByte = (matchByte << 1) & 0xff;
          const bit = rc.decodeBit(
            litProbs,
            litIdx + ((1 + matchBit) << 8) + symbol
          );
          symbol = (symbol << 1) | bit;
          if (matchBit !== bit) break;
        } while (symbol < 0x100);
      }
      while (symbol < 0x100) {
        symbol = (symbol << 1) | rc.decodeBit(litProbs, litIdx + symbol);
      }
      out[outPos++] = symbol - 0x100;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
    } else {
      let len: number;
      if (rc.decodeBit(isRep, state) === 1) {
        len = 0;
        if (rc.decodeBit(isRepG0, state) === 0) {
          if (
            rc.decodeBit(
              isRep0Long,
              (state << kNumPosBitsMax) + posState
            ) === 0
          ) {
            state = state < 7 ? 9 : 11;
            len = 1;
          }
        } else {
          let dist: number;
          if (rc.decodeBit(isRepG1, state) === 0) {
            dist = rep1;
          } else {
            if (rc.decodeBit(isRepG2, state) === 0) {
              dist = rep2;
            } else {
              dist = rep3;
              rep3 = rep2;
            }
            rep2 = rep1;
          }
          rep1 = rep0;
          rep0 = dist;
        }
        if (len === 0) {
          len = repLenDec.decode(rc, posState) + kMatchMinLen;
          state = state < 7 ? 8 : 11;
        }
      } else {
        rep3 = rep2;
        rep2 = rep1;
        rep1 = rep0;
        len = kMatchMinLen + lenDec.decode(rc, posState);
        state = state < 7 ? 7 : 10;
        const posSlot = rc.decodeBitTree(
          posSlotDecoders[getLenToPosState(len)],
          0,
          6
        );
        if (posSlot >= kStartPosModelIndex) {
          const numDirectBits = (posSlot >> 1) - 1;
          rep0 = (2 | (posSlot & 1)) << numDirectBits;
          if (posSlot < kEndPosModelIndex) {
            rep0 += rc.decodeReverseBitTree(
              posDecoders,
              rep0 - posSlot - 1,
              numDirectBits
            );
          } else {
            rep0 +=
              rc.decodeDirectBits(numDirectBits - kNumAlignBits) <<
              kNumAlignBits;
            rep0 += rc.decodeReverseBitTree(alignDecoder, 0, kNumAlignBits);
            if (rep0 === 0xffffffff) break;
          }
        } else {
          rep0 = posSlot;
        }
      }

      const dist = rep0 + 1;
      for (let k = 0; k < len && outPos < uncompressedSize; k++) {
        out[outPos] = outPos >= dist ? out[outPos - dist] : 0;
        outPos++;
      }
    }
  }

  return out;
}

// Valid UnityFS-compatible LZMA1 range-encoded stream (lc=3, lp=0, pb=2)
export function compressUnityLZMA(src: Uint8Array): Uint8Array {
  const lc = 3;
  const lp = 0;
  const pb = 2;
  const dictSize = 1 << 20; // 1MB dict
  const propByte = (pb * 5 + lp) * 9 + lc; // 0x5d

  const outBytes: number[] = [
    propByte,
    dictSize & 0xff,
    (dictSize >>> 8) & 0xff,
    (dictSize >>> 16) & 0xff,
    (dictSize >>> 24) & 0xff,
  ];

  let low = 0n;
  let range = 0xffffffff;
  let cacheSize = 1;
  let cache = 0;

  const shiftLow = () => {
    const lowHi = Number(low >> 32n);
    if (lowHi !== 0 || low < 0xff000000n) {
      let temp = cache;
      do {
        outBytes.push((temp + lowHi) & 0xff);
        temp = 0xff;
      } while (--cacheSize !== 0);
      cache = Number((low >> 24n) & 0xffn);
    }
    cacheSize++;
    low = (low & 0xffffffn) << 8n;
  };

  const encodeBit = (probs: Uint16Array, idx: number, symbol: number) => {
    const prob = probs[idx];
    const newBound = ((range >>> kNumBitModelTotalBits) * prob) >>> 0;
    if (symbol === 0) {
      range = newBound;
      probs[idx] = (prob + ((kBitModelTotal - prob) >>> kNumMoveBits)) & 0xffff;
    } else {
      low += BigInt(newBound);
      range = (range - newBound) >>> 0;
      probs[idx] = (prob - (prob >>> kNumMoveBits)) & 0xffff;
    }
    if (range < 0x01000000) {
      range = (range << 8) >>> 0;
      shiftLow();
    }
  };

  const posMask = (1 << pb) - 1;
  const isMatch = new Uint16Array(kNumStates << kNumPosBitsMax).fill(
    kBitModelTotal >> 1
  );
  const litProbs = new Uint16Array(0x300 << lc).fill(kBitModelTotal >> 1);
  let state = 0;

  for (let i = 0; i < src.length; i++) {
    const posState = i & posMask;
    encodeBit(isMatch, (state << kNumPosBitsMax) + posState, 0);
    const prevByte = i > 0 ? src[i - 1] : 0;
    const litIdx = (prevByte >>> (8 - lc)) * 0x300;
    const byteVal = src[i];
    let context = 1;
    for (let bitIdx = 7; bitIdx >= 0; bitIdx--) {
      const bit = (byteVal >>> bitIdx) & 1;
      encodeBit(litProbs, litIdx + context, bit);
      context = (context << 1) | bit;
    }
    state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
  }

  for (let i = 0; i < 5; i++) shiftLow();
  return new Uint8Array(outBytes);
}
