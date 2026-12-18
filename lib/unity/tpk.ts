import { BinaryReader } from "./binary";
import { decompressLZ4Block, decompressUnityLZMA } from "./compression";

export interface UnityVersion {
  major: number;
  minor: number;
  patch: number;
  buildType: number;
  buildNumber: number;
  raw: bigint;
}

export interface TemplateField {
  typeName: string;
  fieldName: string;
  byteSize: number;
  version: number;
  isArray: boolean;
  isAligned: boolean;
  metaFlag: number;
  valueType: AssetValueType;
  children: TemplateField[];
}

export enum AssetValueType {
  None = 0,
  Bool = 1,
  Int8 = 2,
  UInt8 = 3,
  Int16 = 4,
  UInt16 = 5,
  Int32 = 6,
  UInt32 = 7,
  Int64 = 8,
  UInt64 = 9,
  Float = 10,
  Double = 11,
  String = 12,
  Array = 13,
  ByteArray = 14,
  ManagedReferencesRegistry = 15,
}

export function parseUnityVersion(verStr: string): UnityVersion {
  const m = /^(\d+)\.(\d+)\.(\d+)([a-zA-Z])?(\d+)?/.exec(
    (verStr || "2022.3.0f1").trim()
  );
  if (!m) {
    return {
      major: 2022,
      minor: 3,
      patch: 0,
      buildType: 3,
      buildNumber: 1,
      raw: 0n,
    };
  }
  const major = parseInt(m[1], 10);
  const minor = parseInt(m[2], 10);
  const patch = parseInt(m[3], 10);
  const typeChar = (m[4] || "f").toLowerCase();
  const buildType =
    typeChar === "a"
      ? 0
      : typeChar === "b"
        ? 1
        : typeChar === "c"
          ? 2
          : typeChar === "f"
            ? 3
            : typeChar === "p"
              ? 4
              : 5;
  const buildNumber = m[5] ? parseInt(m[5], 10) : 0;
  const raw =
    (BigInt(major) << 48n) |
    (BigInt(minor) << 32n) |
    (BigInt(patch) << 16n) |
    (BigInt(buildType) << 8n) |
    BigInt(buildNumber);
  return { major, minor, patch, buildType, buildNumber, raw };
}

function unpackVersion(raw: bigint): UnityVersion {
  return {
    major: Number((raw >> 48n) & 0xffffn),
    minor: Number((raw >> 32n) & 0xffffn),
    patch: Number((raw >> 16n) & 0xffffn),
    buildType: Number((raw >> 8n) & 0xffn),
    buildNumber: Number(raw & 0xffn),
    raw,
  };
}

interface TpkTypeEntry {
  version: UnityVersion;
  nameIdx: number;
  baseIdx: number;
  flags: number;
  editorNodeIdx: number;
  releaseNodeIdx: number;
}

interface TpkNode {
  typeNameIdx: number;
  nameIdx: number;
  byteSize: number;
  version: number;
  typeFlags: number;
  metaFlag: number;
  subNodes: number[];
}

export class TpkDatabase {
  public versions: UnityVersion[] = [];
  public classes = new Map<number, TpkTypeEntry[]>();
  public commonStringVersions: { version: UnityVersion; count: number }[] = [];
  public commonStringIndices: number[] = [];
  public nodes: TpkNode[] = [];
  public strings: string[] = [];
  public commonStringBytes: Uint8Array = new Uint8Array(0);

  static parse(tpkBytes: Uint8Array): TpkDatabase {
    const r = new BinaryReader(tpkBytes, false);
    const magic = r.readFixedString(4);
    if (magic !== "TPK*") {
      throw new Error(`Invalid TPK magic: ${magic}`);
    }
    const fileVersion = r.readUInt8();
    const compType = r.readUInt8();
    const dataType = r.readUInt8();
    r.readUInt8(); // reserved
    r.readUInt32(); // zero
    const compressedSize = r.readUInt32();
    const decompressedSize = r.readUInt32();

    if (fileVersion !== 1 || dataType !== 0) {
      throw new Error(
        `Unsupported TPK format v${fileVersion} dataType=${dataType}`
      );
    }

    const payload = r.readBytes(compressedSize);
    let raw: Uint8Array;
    if (compType === 0) {
      raw = payload;
    } else if (compType === 1) {
      raw = decompressLZ4Block(payload, decompressedSize);
    } else if (compType === 2) {
      raw = decompressUnityLZMA(payload, decompressedSize);
    } else {
      throw new Error(`Unsupported TPK compression type: ${compType}`);
    }

    const db = new TpkDatabase();
    const dr = new BinaryReader(raw, false);
    dr.readInt64(); // creationTime

    const verCount = dr.readInt32();
    for (let i = 0; i < verCount; i++) {
      db.versions.push(unpackVersion(dr.readUInt64()));
    }

    const clsCount = dr.readInt32();
    for (let i = 0; i < clsCount; i++) {
      const classId = dr.readInt32();
      const entryCount = dr.readInt32();
      const entries: TpkTypeEntry[] = [];
      for (let j = 0; j < entryCount; j++) {
        const version = unpackVersion(dr.readUInt64());
        const hasType = dr.readUInt8() !== 0;
        if (hasType) {
          const nameIdx = dr.readUInt16();
          const baseIdx = dr.readUInt16();
          const flags = dr.readUInt8();
          const editorNodeIdx = flags & 0x40 ? dr.readUInt16() : -1;
          const releaseNodeIdx = flags & 0x80 ? dr.readUInt16() : -1;
          entries.push({
            version,
            nameIdx,
            baseIdx,
            flags,
            editorNodeIdx,
            releaseNodeIdx,
          });
        }
      }
      db.classes.set(classId, entries);
    }

    const csVerCount = dr.readInt32();
    for (let i = 0; i < csVerCount; i++) {
      const version = unpackVersion(dr.readUInt64());
      const count = dr.readUInt8();
      db.commonStringVersions.push({ version, count });
    }

    const csIdxCount = dr.readInt32();
    for (let i = 0; i < csIdxCount; i++) {
      db.commonStringIndices.push(dr.readUInt16());
    }

    const nodeCount = dr.readInt32();
    db.nodes = new Array(nodeCount);
    for (let i = 0; i < nodeCount; i++) {
      const typeNameIdx = dr.readUInt16();
      const nameIdx = dr.readUInt16();
      const byteSize = dr.readInt32();
      const version = dr.readUInt16();
      const typeFlags = dr.readUInt8();
      const metaFlag = dr.readUInt32();
      const subCount = dr.readUInt16();
      const subNodes: number[] = [];
      for (let k = 0; k < subCount; k++) {
        subNodes.push(dr.readUInt16());
      }
      db.nodes[i] = {
        typeNameIdx,
        nameIdx,
        byteSize,
        version,
        typeFlags,
        metaFlag,
        subNodes,
      };
    }

    const strCount = dr.readInt32();
    db.strings = new Array(strCount);
    for (let i = 0; i < strCount; i++) {
      db.strings[i] = dr.readVarString();
    }

    // Build standard Unity CommonString null-terminated buffer
    const csJoined =
      db.commonStringIndices.map((idx) => db.strings[idx] ?? "").join("\0") +
      "\0";
    db.commonStringBytes = new TextEncoder().encode(csJoined);

    return db;
  }

  public getCommonString(offset: number): string {
    if (offset >= this.commonStringBytes.length) return `cs_${offset}`;
    let end = offset;
    while (
      end < this.commonStringBytes.length &&
      this.commonStringBytes[end] !== 0
    ) {
      end++;
    }
    return new TextDecoder("utf-8").decode(
      this.commonStringBytes.subarray(offset, end)
    );
  }

  public getClassEntry(
    classId: number,
    unityVersionStr: string
  ): TpkTypeEntry | null {
    const entries = this.classes.get(classId);
    if (!entries || entries.length === 0) return null;
    const target = parseUnityVersion(unityVersionStr);
    let chosen: TpkTypeEntry | null = null;
    for (const e of entries) {
      if (e.version.raw <= target.raw) {
        chosen = e;
      } else {
        break;
      }
    }
    return chosen ?? entries[0];
  }

  public getClassName(classId: number, unityVersionStr: string): string | null {
    const entry = this.getClassEntry(classId, unityVersionStr);
    if (!entry) return null;
    return this.strings[entry.nameIdx] ?? null;
  }

  public findClassIdByName(
    name: string,
    unityVersionStr: string
  ): number | null {
    const low = name.toLowerCase();
    for (const [cid] of this.classes) {
      const cname = this.getClassName(cid, unityVersionStr);
      if (cname && cname.toLowerCase() === low) return cid;
    }
    return null;
  }

  public listClasses(
    unityVersionStr: string
  ): { classId: number; name: string; baseName: string }[] {
    const result: { classId: number; name: string; baseName: string }[] = [];
    for (const [cid] of this.classes) {
      const e = this.getClassEntry(cid, unityVersionStr);
      if (!e) continue;
      result.push({
        classId: cid,
        name: this.strings[e.nameIdx] ?? `Class_${cid}`,
        baseName: this.strings[e.baseIdx] ?? "",
      });
    }
    return result.sort((a, b) => a.classId - b.classId);
  }

  public getTemplateField(
    classId: number,
    unityVersionStr: string,
    preferEditor = false
  ): TemplateField | null {
    const entry = this.getClassEntry(classId, unityVersionStr);
    if (!entry) return null;
    const rootIdx = preferEditor
      ? entry.editorNodeIdx !== -1
        ? entry.editorNodeIdx
        : entry.releaseNodeIdx
      : entry.releaseNodeIdx !== -1
        ? entry.releaseNodeIdx
        : entry.editorNodeIdx;
    if (rootIdx === -1) return null;
    return this.buildTemplate(rootIdx);
  }

  private buildTemplate(nodeIdx: number): TemplateField {
    const n = this.nodes[nodeIdx];
    const typeName = this.strings[n.typeNameIdx] ?? "";
    const fieldName = this.strings[n.nameIdx] ?? "";
    const isTypeless = typeName === "TypelessData";
    const isArray = (n.typeFlags & 1) !== 0 || isTypeless;
    const isAligned = (n.metaFlag & 0x4000) !== 0 || isTypeless;
    const children = n.subNodes.map((s) => this.buildTemplate(s));
    if (isTypeless && children[1]) {
      children[1].isArray = false;
      children[1].typeName = "UInt8";
      children[1].valueType = AssetValueType.UInt8;
    }
    const valueType = resolveValueType(typeName, isArray, children);

    return {
      typeName,
      fieldName,
      byteSize: n.byteSize,
      version: n.version,
      isArray,
      isAligned,
      metaFlag: n.metaFlag,
      valueType,
      children,
    };
  }
}

export function resolveValueType(
  typeName: string,
  isArray: boolean,
  children: TemplateField[]
): AssetValueType {
  if (isArray) {
    const elemType = children[1]?.typeName;
    if (elemType === "UInt8" || elemType === "char" || elemType === "byte") {
      return AssetValueType.ByteArray;
    }
    return AssetValueType.Array;
  }
  switch (typeName) {
    case "bool":
      return AssetValueType.Bool;
    case "SInt8":
    case "char":
      return AssetValueType.Int8;
    case "UInt8":
    case "unsigned char":
    case "byte":
      return AssetValueType.UInt8;
    case "SInt16":
    case "short":
      return AssetValueType.Int16;
    case "UInt16":
    case "unsigned short":
      return AssetValueType.UInt16;
    case "int":
    case "SInt32":
    case "Type*":
      return AssetValueType.Int32;
    case "unsigned int":
    case "UInt32":
      return AssetValueType.UInt32;
    case "SInt64":
    case "long":
      return AssetValueType.Int64;
    case "UInt64":
    case "unsigned long long":
    case "FileSize":
      return AssetValueType.UInt64;
    case "float":
      return AssetValueType.Float;
    case "double":
      return AssetValueType.Double;
    case "string":
      return AssetValueType.String;
    case "ManagedReferencesRegistry":
      return AssetValueType.ManagedReferencesRegistry;
    default:
      return AssetValueType.None;
  }
}

let cachedTpkPromise: Promise<TpkDatabase> | null = null;

export async function loadTpkDatabase(): Promise<TpkDatabase> {
  if (!cachedTpkPromise) {
    cachedTpkPromise = (async () => {
      const res = await fetch("/classdata.tpk");
      if (!res.ok) {
        throw new Error(`Failed to fetch classdata.tpk: ${res.status}`);
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      return TpkDatabase.parse(buf);
    })();
  }
  return cachedTpkPromise;
}
