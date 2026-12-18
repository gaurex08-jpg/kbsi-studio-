import { AssetsFile, AssetValueNode, getChildField, getTemplateForAsset, readAssetValueTree } from "../assetsFile";
import { BundleEntry } from "../bundle";
import { TpkDatabase } from "../tpk";

export interface MeshSubMesh {
  firstByte: number;
  indexCount: number;
  topology: number;
  baseVertex: number;
  firstVertex: number;
  vertexCount: number;
}

export interface ParsedMeshData {
  name: string;
  vertexCount: number;
  indexFormat: 16 | 32;
  positions: Float32Array;
  normals: Float32Array | null;
  uv0: Float32Array | null;
  indices: Uint32Array;
  subMeshes: MeshSubMesh[];
}

function halfToFloat(h: number): number {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? 0 : (s ? -1 : 1) * 65504;
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

function parseUnityMajor(unityVersion: string): number {
  const m = /^(\d+)/.exec(unityVersion);
  return m ? Number(m[1]) : 2021;
}

type NormVertexFormat =
  | "Float"
  | "Float16"
  | "UNorm8"
  | "SNorm8"
  | "UNorm16"
  | "SNorm16"
  | "UInt8"
  | "SInt8"
  | "UInt16"
  | "SInt16"
  | "UInt32"
  | "SInt32";

function mapVertexFormat(rawFmt: number, unityMajor: number): { fmt: NormVertexFormat; size: number } {
  if (unityMajor < 2017) {
    switch (rawFmt) {
      case 0:
        return { fmt: "Float", size: 4 };
      case 1:
        return { fmt: "Float16", size: 2 };
      case 2:
        return { fmt: "UNorm8", size: 1 };
      case 3:
        return { fmt: "UInt8", size: 1 };
      case 11:
        return { fmt: "UInt32", size: 4 };
      default:
        return { fmt: "Float", size: 4 };
    }
  }
  if (unityMajor < 2019) {
    const table: Record<number, { fmt: NormVertexFormat; size: number }> = {
      0: { fmt: "Float", size: 4 },
      1: { fmt: "Float16", size: 2 },
      2: { fmt: "UNorm8", size: 1 },
      3: { fmt: "UNorm8", size: 1 },
      4: { fmt: "SNorm8", size: 1 },
      5: { fmt: "UNorm16", size: 2 },
      6: { fmt: "SNorm16", size: 2 },
      7: { fmt: "UInt8", size: 1 },
      8: { fmt: "SInt8", size: 1 },
      9: { fmt: "UInt16", size: 2 },
      10: { fmt: "SInt16", size: 2 },
      11: { fmt: "UInt32", size: 4 },
      12: { fmt: "SInt32", size: 4 },
    };
    return table[rawFmt] ?? { fmt: "Float", size: 4 };
  }
  const table2019: Record<number, { fmt: NormVertexFormat; size: number }> = {
    0: { fmt: "Float", size: 4 },
    1: { fmt: "Float16", size: 2 },
    2: { fmt: "UNorm8", size: 1 },
    3: { fmt: "SNorm8", size: 1 },
    4: { fmt: "UNorm16", size: 2 },
    5: { fmt: "SNorm16", size: 2 },
    6: { fmt: "UInt8", size: 1 },
    7: { fmt: "SInt8", size: 1 },
    8: { fmt: "UInt16", size: 2 },
    9: { fmt: "SInt16", size: 2 },
    10: { fmt: "UInt32", size: 4 },
    11: { fmt: "SInt32", size: 4 },
  };
  return table2019[rawFmt] ?? { fmt: "Float", size: 4 };
}

function readFloatComponent(
  dv: DataView,
  byteOffset: number,
  fmt: NormVertexFormat,
  littleEndian = true
): number {
  if (byteOffset < 0 || byteOffset >= dv.byteLength) return 0;
  switch (fmt) {
    case "Float":
      return byteOffset + 4 <= dv.byteLength ? dv.getFloat32(byteOffset, littleEndian) : 0;
    case "Float16":
      return byteOffset + 2 <= dv.byteLength ? halfToFloat(dv.getUint16(byteOffset, littleEndian)) : 0;
    case "UNorm8":
      return dv.getUint8(byteOffset) / 255;
    case "SNorm8":
      return Math.max(dv.getInt8(byteOffset) / 127, -1);
    case "UNorm16":
      return byteOffset + 2 <= dv.byteLength ? dv.getUint16(byteOffset, littleEndian) / 65535 : 0;
    case "SNorm16":
      return byteOffset + 2 <= dv.byteLength ? Math.max(dv.getInt16(byteOffset, littleEndian) / 32767, -1) : 0;
    case "UInt8":
      return dv.getUint8(byteOffset);
    case "SInt8":
      return dv.getInt8(byteOffset);
    case "UInt16":
      return byteOffset + 2 <= dv.byteLength ? dv.getUint16(byteOffset, littleEndian) : 0;
    case "SInt16":
      return byteOffset + 2 <= dv.byteLength ? dv.getInt16(byteOffset, littleEndian) : 0;
    case "UInt32":
      return byteOffset + 4 <= dv.byteLength ? dv.getUint32(byteOffset, littleEndian) : 0;
    case "SInt32":
      return byteOffset + 4 <= dv.byteLength ? dv.getInt32(byteOffset, littleEndian) : 0;
  }
}

function resolveMeshStreamBytes(
  rawData: Uint8Array,
  streamPath: string,
  streamOffset: number,
  streamSize: number,
  bundleEntries?: BundleEntry[],
  externalRes?: Map<string, Uint8Array>
): Uint8Array {
  if (rawData.length > 0) return rawData;
  if (!streamPath || streamSize <= 0) return new Uint8Array(0);
  const cleanName = streamPath.replace(/^archive:\/[^/]+\//i, "").split("/").pop() || streamPath;

  const ext =
    externalRes?.get(cleanName) ||
    externalRes?.get(streamPath) ||
    bundleEntries?.find((e) => e.name === cleanName || e.name.endsWith("/" + cleanName) || e.name.endsWith(cleanName))?.data;

  if (!ext || streamOffset + streamSize > ext.length) return new Uint8Array(0);
  return ext.subarray(streamOffset, streamOffset + streamSize);
}

function getVectorBytes(parent: AssetValueNode | undefined, fieldName: string): Uint8Array {
  const f = getChildField(parent, fieldName);
  if (!f) return new Uint8Array(0);
  if (f.bytes) return f.bytes;
  if (f.children[0]?.bytes) return f.children[0].bytes;
  return new Uint8Array(0);
}

export function extractMeshFromNode(
  node: AssetValueNode,
  unityVersion: string,
  bundleEntries?: BundleEntry[],
  externalRes?: Map<string, Uint8Array>
): ParsedMeshData {
  const name = String(getChildField(node, "m_Name")?.value ?? "Mesh");
  const unityMajor = parseUnityMajor(unityVersion);

  const vdNode = getChildField(node, "m_VertexData");
  const vertexCount = Number(getChildField(vdNode, "m_VertexCount")?.value ?? 0);
  const channelsNode = getChildField(vdNode, "m_Channels");
  const channelsArray = channelsNode?.isArray
    ? channelsNode.children
    : channelsNode?.children?.[0]?.isArray
      ? channelsNode.children[0].children
      : channelsNode?.children ?? [];

  const channels = channelsArray.map((chNode) => ({
    stream: Number(getChildField(chNode, "stream")?.value ?? 0),
    offset: Number(getChildField(chNode, "offset")?.value ?? 0),
    format: Number(getChildField(chNode, "format")?.value ?? 0),
    dimension: Number(getChildField(chNode, "dimension")?.value ?? 0) & 0xf,
  }));

  const inlineData = getVectorBytes(vdNode, "m_DataSize");

  const streamNode = getChildField(node, "m_StreamData");
  const streamPath = String(getChildField(streamNode!, "path")?.value ?? "");
  const streamOffset = Number(getChildField(streamNode!, "offset")?.value ?? 0);
  const streamSize = Number(getChildField(streamNode!, "size")?.value ?? 0);

  const vBytes = resolveMeshStreamBytes(
    inlineData,
    streamPath,
    streamOffset,
    streamSize,
    bundleEntries,
    externalRes
  );

  // Compute stream offsets & strides per AssetStudio VertexData.GetStreams()
  const maxStream = channels.reduce((m, c) => Math.max(m, c.stream), 0);
  const streamStrides: number[] = [];
  const streamOffsets: number[] = [];
  let runningOffset = 0;

  for (let s = 0; s <= maxStream; s++) {
    let stride = 0;
    for (const c of channels) {
      if (c.stream === s && c.dimension > 0) {
        stride += c.dimension * mapVertexFormat(c.format, unityMajor).size;
      }
    }
    streamStrides[s] = stride;
    streamOffsets[s] = runningOffset;
    runningOffset += vertexCount * stride;
    runningOffset = (runningOffset + 15) & ~15;
  }

  const readChannelVec = (chnIndex: number, components: number): Float32Array | null => {
    const ch = channels[chnIndex];
    if (!ch || ch.dimension === 0 || vertexCount === 0 || vBytes.length === 0) return null;
    const { fmt, size } = mapVertexFormat(ch.format, unityMajor);
    const stride = streamStrides[ch.stream] || ch.dimension * size;
    const base = streamOffsets[ch.stream] || 0;
    const dv = new DataView(vBytes.buffer, vBytes.byteOffset, vBytes.byteLength);
    const out = new Float32Array(vertexCount * components);
    const count = Math.min(components, ch.dimension);
    for (let v = 0; v < vertexCount; v++) {
      const vOff = base + v * stride + ch.offset;
      for (let k = 0; k < count; k++) {
        out[v * components + k] = readFloatComponent(dv, vOff + k * size, fmt, true);
      }
    }
    return out;
  };

  // Unity 2018+ channel order: 0=Vertex, 1=Normal, 2=Tangent, 3=Color, 4=UV0
  // Unity <2018 channel order: 0=Vertex, 1=Normal, 2=Color, 3=UV0
  const uv0ChannelIdx = unityMajor >= 2018 ? 4 : 3;

  const positions = readChannelVec(0, 3) ?? new Float32Array(vertexCount * 3);
  const normals = readChannelVec(1, 3);
  const uv0 = readChannelVec(uv0ChannelIdx, 2);

  // Convert Unity left-handed X to standard right-handed 3D preview? Keep raw Unity coords or negate X on OBJ export per AssetStudio ModelConverter
  const idxFmtVal = Number(getChildField(node, "m_IndexFormat")?.value ?? 0);
  const indexFormat: 16 | 32 = idxFmtVal === 1 ? 32 : 16;
  const idxBytes = getVectorBytes(node, "m_IndexBuffer");
  const idxDv = new DataView(idxBytes.buffer, idxBytes.byteOffset, idxBytes.byteLength);
  const idxCount = indexFormat === 32 ? (idxBytes.length / 4) | 0 : (idxBytes.length / 2) | 0;
  const indices = new Uint32Array(idxCount);
  if (indexFormat === 32) {
    for (let i = 0; i < idxCount; i++) indices[i] = idxDv.getUint32(i * 4, true);
  } else {
    for (let i = 0; i < idxCount; i++) indices[i] = idxDv.getUint16(i * 2, true);
  }

  const subArrNode = getChildField(node, "m_SubMeshes");
  const subArr = subArrNode?.children?.[0]?.children ?? subArrNode?.children ?? [];
  const subMeshes: MeshSubMesh[] = subArr.map((sm) => ({
    firstByte: Number(getChildField(sm, "firstByte")?.value ?? 0),
    indexCount: Number(getChildField(sm, "indexCount")?.value ?? 0),
    topology: Number(getChildField(sm, "topology")?.value ?? 0),
    baseVertex: Number(getChildField(sm, "baseVertex")?.value ?? 0),
    firstVertex: Number(getChildField(sm, "firstVertex")?.value ?? 0),
    vertexCount: Number(getChildField(sm, "vertexCount")?.value ?? 0),
  }));

  return {
    name,
    vertexCount,
    indexFormat,
    positions,
    normals,
    uv0,
    indices,
    subMeshes,
  };
}

export function extractMeshFromAsset(
  af: AssetsFile,
  pathId: bigint,
  tpk: TpkDatabase | null,
  bundleEntries?: BundleEntry[],
  externalRes?: Map<string, Uint8Array>
): ParsedMeshData | null {
  const info = af.metadata.assetInfos.find((a) => a.pathId === pathId);
  if (!info) return null;
  const template = getTemplateForAsset(af, info, tpk);
  if (!template) return null;
  const tree = readAssetValueTree(af, info, template);
  return extractMeshFromNode(tree, af.metadata.unityVersion, bundleEntries, externalRes);
}

/**
 * Converts a decoded Unity Mesh to Wavefront .obj format (flipping X axis for right-handed CAD/3D DCC tools).
 */
export function buildWavefrontObj(mesh: ParsedMeshData): string {
  const lines: string[] = [
    `# Exported by KBSI STUDIO MAX`,
    `# Mesh: ${mesh.name} (${mesh.vertexCount} vertices)`,
    `o ${mesh.name.replace(/\s+/g, "_")}`,
  ];

  for (let i = 0; i < mesh.vertexCount; i++) {
    const x = -mesh.positions[i * 3];
    const y = mesh.positions[i * 3 + 1];
    const z = mesh.positions[i * 3 + 2];
    lines.push(`v ${x.toFixed(6)} ${y.toFixed(6)} ${z.toFixed(6)}`);
  }

  if (mesh.uv0) {
    for (let i = 0; i < mesh.vertexCount; i++) {
      lines.push(`vt ${mesh.uv0[i * 2].toFixed(6)} ${mesh.uv0[i * 2 + 1].toFixed(6)}`);
    }
  }

  if (mesh.normals) {
    for (let i = 0; i < mesh.vertexCount; i++) {
      const nx = -mesh.normals[i * 3];
      const ny = mesh.normals[i * 3 + 1];
      const nz = mesh.normals[i * 3 + 2];
      lines.push(`vn ${nx.toFixed(6)} ${ny.toFixed(6)} ${nz.toFixed(6)}`);
    }
  }

  const fmtIdx = (idx: number) => {
    const v1 = idx + 1;
    if (mesh.uv0 && mesh.normals) return `${v1}/${v1}/${v1}`;
    if (mesh.uv0) return `${v1}/${v1}`;
    if (mesh.normals) return `${v1}//${v1}`;
    return `${v1}`;
  };

  const strideBytes = mesh.indexFormat === 32 ? 4 : 2;
  const subList =
    mesh.subMeshes.length > 0
      ? mesh.subMeshes
      : [{ firstByte: 0, indexCount: mesh.indices.length, topology: 0, baseVertex: 0, firstVertex: 0, vertexCount: mesh.vertexCount }];

  subList.forEach((sm, sIdx) => {
    lines.push(`g submesh_${sIdx}`);
    const startIdx = (sm.firstByte / strideBytes) | 0;
    const endIdx = Math.min(startIdx + sm.indexCount, mesh.indices.length);
    if (sm.topology === 0) {
      for (let i = startIdx; i + 2 < endIdx; i += 3) {
        const a = mesh.indices[i] + sm.baseVertex;
        const b = mesh.indices[i + 1] + sm.baseVertex;
        const c = mesh.indices[i + 2] + sm.baseVertex;
        // Reverse winding due to X flip
        lines.push(`f ${fmtIdx(a)} ${fmtIdx(c)} ${fmtIdx(b)}`);
      }
    }
  });

  return lines.join("\n") + "\n";
}
