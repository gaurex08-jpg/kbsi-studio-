import { BinaryReader, BinaryWriter } from "./binary";
import {
  compressLZ4Block,
  compressUnityLZMA,
  decompressLZ4Block,
  decompressUnityLZMA,
} from "./compression";

export type DetectedFileType = "bundle" | "assets" | "emip" | "unknown";

export type BundleCompressionType = "none" | "lzma" | "lz4" | "lz4hc";

export interface BundleBlockInfo {
  decompressedSize: number;
  compressedSize: number;
  flags: number;
}

export interface BundleEntry {
  id: string;
  name: string;
  originalName: string;
  offset: bigint;
  decompressedSize: bigint;
  flags: number;
  isSerialized: boolean;
  isModified: boolean;
  isNew: boolean;
  data: Uint8Array;
}

export interface UnityBundle {
  fileName: string;
  signature: string;
  version: number;
  playerVersion: string;
  engineVersion: string;
  flags: number;
  compressionType: BundleCompressionType;
  blocksHash: string;
  blocks: BundleBlockInfo[];
  entries: BundleEntry[];
  removedOriginalNames: string[];
}

export function detectFileType(bytes: Uint8Array): DetectedFileType {
  if (bytes.byteLength < 4) return "unknown";
  const r = new BinaryReader(bytes, true);
  const magic4 = r.readFixedString(4);
  if (magic4 === "EMIP") return "emip";

  if (bytes.byteLength < 0x20) return "unknown";
  r.seek(0);
  const bundleSig = r.readFixedString(7);
  if (bundleSig === "UnityFS") return "bundle";

  r.seek(0x08);
  const possibleFormat = r.readInt32();
  const verOffset = possibleFormat >= 0x16 ? 0x30 : 0x14;
  if (verOffset < bytes.byteLength && possibleFormat > 0 && possibleFormat < 0xff) {
    r.seek(verOffset);
    const possibleVer = r.readCString(0xff);
    if (
      possibleVer.length >= 5 &&
      /^[a-zA-Z0-9.\n-]+$/.test(possibleVer)
    ) {
      return "assets";
    }
  }
  return "unknown";
}

function getCompressionLabel(flags: number): BundleCompressionType {
  const mode = flags & 0x3f;
  if (mode === 1) return "lzma";
  if (mode === 2) return "lz4";
  if (mode === 3) return "lz4hc";
  return "none";
}

function decompressBlockByFlags(
  src: Uint8Array,
  decompressedSize: number,
  flags: number
): Uint8Array {
  const mode = flags & 0x3f;
  if (mode === 0) return src.slice(0, decompressedSize);
  if (mode === 1) return decompressUnityLZMA(src, decompressedSize);
  if (mode === 2 || mode === 3) return decompressLZ4Block(src, decompressedSize);
  throw new Error(`Unsupported UnityFS compression mode: ${mode}`);
}

export function parseUnityBundle(
  bytes: Uint8Array,
  fileName = "bundle.unity3d"
): UnityBundle {
  const r = new BinaryReader(bytes, true);
  const signature = r.readCString(32);
  if (signature !== "UnityFS") {
    throw new Error(
      `Unsupported bundle signature "${signature}". Only UnityFS bundles are supported.`
    );
  }

  const version = r.readUInt32();
  const playerVersion = r.readCString(64);
  const engineVersion = r.readCString(64);

  const totalFileSize = r.readInt64();
  const compressedBlocksInfoSize = r.readUInt32();
  const uncompressedBlocksInfoSize = r.readUInt32();
  const flags = r.readUInt32();

  if (version >= 7) {
    r.align(16);
  }

  const infoAtEnd = (flags & 0x80) !== 0;
  let blocksInfoCompressed: Uint8Array;
  let dataStartPos: number;

  if (infoAtEnd) {
    dataStartPos = r.pos;
    const endPos = Number(totalFileSize) - compressedBlocksInfoSize;
    r.seek(endPos);
    blocksInfoCompressed = r.readBytes(compressedBlocksInfoSize);
  } else {
    blocksInfoCompressed = r.readBytes(compressedBlocksInfoSize);
    dataStartPos = r.pos;
  }

  if ((flags & 0x200) !== 0) {
    // Unity 2020+ block info alignment flag
    if (!infoAtEnd) {
      // align dataStartPos to 16 bytes
      dataStartPos = (dataStartPos + 15) & ~15;
    }
  }

  const blocksInfoBytes = decompressBlockByFlags(
    blocksInfoCompressed,
    uncompressedBlocksInfoSize,
    flags
  );

  const br = new BinaryReader(blocksInfoBytes, true);
  const blocksHash = br.readHash128();
  const blockCount = br.readInt32();
  const blocks: BundleBlockInfo[] = [];
  let totalDecompressed = 0;
  for (let i = 0; i < blockCount; i++) {
    const decompressedSize = br.readUInt32();
    const compressedSize = br.readUInt32();
    const blockFlags = br.readUInt16();
    blocks.push({ decompressedSize, compressedSize, flags: blockFlags });
    totalDecompressed += decompressedSize;
  }

  // Decompress all blocks into contiguous bundle data buffer
  const allData = new Uint8Array(totalDecompressed);
  let writeOffset = 0;
  r.seek(dataStartPos);
  for (const blk of blocks) {
    const compChunk = r.readBytes(blk.compressedSize);
    const decChunk = decompressBlockByFlags(
      compChunk,
      blk.decompressedSize,
      blk.flags
    );
    allData.set(decChunk, writeOffset);
    writeOffset += blk.decompressedSize;
  }

  const dirCount = br.readInt32();
  const entries: BundleEntry[] = [];
  for (let i = 0; i < dirCount; i++) {
    const offset = br.readInt64();
    const decompressedSize = br.readInt64();
    const entryFlags = br.readUInt32();
    const name = br.readCString(1024);
    const start = Number(offset);
    const size = Number(decompressedSize);
    const entryData = allData.slice(start, start + size);
    const isSerialized =
      (entryFlags & 0x04) !== 0 || detectFileType(entryData) === "assets";

    entries.push({
      id: `${i}-${name}`,
      name,
      originalName: name,
      offset,
      decompressedSize,
      flags: entryFlags,
      isSerialized,
      isModified: false,
      isNew: false,
      data: entryData,
    });
  }

  return {
    fileName,
    signature,
    version,
    playerVersion,
    engineVersion,
    flags,
    compressionType: getCompressionLabel(flags),
    blocksHash,
    blocks,
    entries,
    removedOriginalNames: [],
  };
}

export function buildUnityBundle(
  bundle: UnityBundle,
  compressionType: BundleCompressionType = "none",
  onProgress?: (pct: number) => void
): Uint8Array {
  onProgress?.(5);

  // Concatenate all entry bytes
  let totalRawSize = 0;
  for (const entry of bundle.entries) {
    totalRawSize += entry.data.byteLength;
  }

  const rawStream = new Uint8Array(totalRawSize);
  const directoryInfos: {
    offset: bigint;
    size: bigint;
    flags: number;
    name: string;
  }[] = [];

  let cursor = 0;
  for (const entry of bundle.entries) {
    rawStream.set(entry.data, cursor);
    directoryInfos.push({
      offset: BigInt(cursor),
      size: BigInt(entry.data.byteLength),
      flags: entry.isSerialized ? entry.flags | 0x04 : entry.flags & ~0x04,
      name: entry.name,
    });
    cursor += entry.data.byteLength;
  }

  onProgress?.(20);

  // Compress blocks
  const blockInfos: BundleBlockInfo[] = [];
  const compressedChunks: Uint8Array[] = [];
  const compMode =
    compressionType === "lzma"
      ? 1
      : compressionType === "lz4"
        ? 2
        : compressionType === "lz4hc"
          ? 3
          : 0;

  if (compMode === 0) {
    blockInfos.push({
      decompressedSize: rawStream.byteLength,
      compressedSize: rawStream.byteLength,
      flags: 0x0040,
    });
    compressedChunks.push(rawStream);
    onProgress?.(75);
  } else if (compMode === 1) {
    const comp = compressUnityLZMA(rawStream);
    blockInfos.push({
      decompressedSize: rawStream.byteLength,
      compressedSize: comp.byteLength,
      flags: 0x0041,
    });
    compressedChunks.push(comp);
    onProgress?.(75);
  } else {
    // 128KB blocks for LZ4 / LZ4HC just like Unity
    const CHUNK_SIZE = 0x20000;
    const totalChunks = Math.max(1, Math.ceil(rawStream.byteLength / CHUNK_SIZE));
    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, rawStream.byteLength);
      const slice = rawStream.subarray(start, end);
      const comp = compressLZ4Block(slice);
      if (comp.byteLength < slice.byteLength) {
        blockInfos.push({
          decompressedSize: slice.byteLength,
          compressedSize: comp.byteLength,
          flags: compMode,
        });
        compressedChunks.push(comp);
      } else {
        blockInfos.push({
          decompressedSize: slice.byteLength,
          compressedSize: slice.byteLength,
          flags: 0,
        });
        compressedChunks.push(slice);
      }
      onProgress?.(20 + Math.round(((i + 1) / totalChunks) * 55));
    }
  }

  // Build uncompressed BlockAndDirInfo
  const bw = new BinaryWriter(4096, true);
  bw.writeHash128(bundle.blocksHash || "00000000000000000000000000000000");
  bw.writeInt32(blockInfos.length);
  for (const blk of blockInfos) {
    bw.writeUInt32(blk.decompressedSize);
    bw.writeUInt32(blk.compressedSize);
    bw.writeUInt16(blk.flags);
  }
  bw.writeInt32(directoryInfos.length);
  for (const dir of directoryInfos) {
    bw.writeInt64(dir.offset);
    bw.writeInt64(dir.size);
    bw.writeUInt32(dir.flags);
    bw.writeCString(dir.name);
  }

  const rawBlocksInfo = bw.toUint8Array();
  const infoCompMode = compMode === 0 ? 0 : 2; // LZ4 for header info when compressed
  const compBlocksInfo =
    infoCompMode === 0 ? rawBlocksInfo : compressLZ4Block(rawBlocksInfo);

  const outFlags = (infoCompMode & 0x3f) | 0x40; // HasDirectoryInfo, info at start
  const version = Math.max(bundle.version || 7, 6);

  // Measure header size
  const hw = new BinaryWriter(256, true);
  hw.writeCString("UnityFS");
  hw.writeUInt32(version);
  hw.writeCString(bundle.playerVersion || "5.x.x");
  hw.writeCString(bundle.engineVersion || "2022.3.0f1");
  const sizePos = hw.pos;
  hw.writeInt64(0n); // placeholder totalSize
  hw.writeUInt32(compBlocksInfo.byteLength);
  hw.writeUInt32(rawBlocksInfo.byteLength);
  hw.writeUInt32(outFlags);
  if (version >= 7) hw.align(16);

  const headerBytes = hw.toUint8Array();
  const totalDataBytes = compressedChunks.reduce(
    (s, c) => s + c.byteLength,
    0
  );
  const totalSize =
    BigInt(headerBytes.byteLength) +
    BigInt(compBlocksInfo.byteLength) +
    BigInt(totalDataBytes);

  // Patch totalSize
  const hv = new DataView(headerBytes.buffer);
  hv.setBigInt64(sizePos, totalSize, false);

  const finalOut = new Uint8Array(Number(totalSize));
  let p = 0;
  finalOut.set(headerBytes, p);
  p += headerBytes.byteLength;
  finalOut.set(compBlocksInfo, p);
  p += compBlocksInfo.byteLength;
  for (const chunk of compressedChunks) {
    finalOut.set(chunk, p);
    p += chunk.byteLength;
  }

  onProgress?.(100);
  return finalOut;
}

export async function mergeSplitBuffers(
  files: { name: string; bytes: Uint8Array }[]
): Promise<{ mergedName: string; bytes: Uint8Array }> {
  const sorted = [...files].sort((a, b) => {
    const ma = /\.split(\d+)$/i.exec(a.name);
    const mb = /\.split(\d+)$/i.exec(b.name);
    return (ma ? parseInt(ma[1], 10) : 0) - (mb ? parseInt(mb[1], 10) : 0);
  });
  const totalLen = sorted.reduce((acc, f) => acc + f.bytes.byteLength, 0);
  const merged = new Uint8Array(totalLen);
  let off = 0;
  for (const f of sorted) {
    merged.set(f.bytes, off);
    off += f.bytes.byteLength;
  }
  const mergedName = sorted[0].name.replace(/\.split\d+$/i, "");
  return { mergedName, bytes: merged };
}
