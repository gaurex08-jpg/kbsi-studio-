import { BinaryReader, BinaryWriter } from "./binary";
import { getClassNameById } from "./classIds";
import {
  AssetValueType,
  resolveValueType,
  TemplateField,
  TpkDatabase,
} from "./tpk";

export interface AssetsFileHeader {
  metadataSize: number;
  fileSize: bigint;
  version: number;
  dataOffset: bigint;
  endianness: boolean;
  reserved: number;
}

export interface TypeTreeNode {
  version: number;
  level: number;
  typeFlags: number;
  typeStrOffset: number;
  nameStrOffset: number;
  byteSize: number;
  index: number;
  metaFlags: number;
  refTypeHash?: bigint;
  typeName: string;
  name: string;
}

export interface TypeTreeType {
  typeId: number;
  isStrippedType: boolean;
  scriptTypeIndex: number;
  scriptIdHash: string;
  typeHash: string;
  nodes: TypeTreeNode[];
  stringBuffer: Uint8Array;
  typeDependencies?: number[];
  klassName?: string;
  nameSpace?: string;
  asmName?: string;
  isRefType?: boolean;
}

export interface AssetFileInfo {
  pathId: bigint;
  byteStart: bigint;
  absoluteByteStart: bigint;
  byteSize: number;
  typeIdOrIndex: number;
  classId: number;
  scriptTypeIndex: number;
  stripped: number;
}

export interface AssetsFileExternal {
  virtualAssetPathName: string;
  guid: string;
  type: number;
  pathName: string;
  originalPathName: string;
}

export interface AssetPPtr {
  fileId: number;
  pathId: bigint;
}

export interface AssetsFileMetadata {
  unityVersion: string;
  targetPlatform: number;
  typeTreeEnabled: boolean;
  typeTreeTypes: TypeTreeType[];
  assetInfos: AssetFileInfo[];
  scriptTypes: AssetPPtr[];
  externals: AssetsFileExternal[];
  refTypes: TypeTreeType[];
  userInformation: string;
}

export interface AssetsFile {
  name: string;
  bytes: Uint8Array;
  header: AssetsFileHeader;
  metadata: AssetsFileMetadata;
}

export interface ManagedRefEntry {
  rid: bigint;
  type: { className: string; namespace: string; asmName: string };
  data: AssetValueNode[];
}

export interface AssetValueNode {
  typeName: string;
  fieldName: string;
  valueType: AssetValueType;
  isArray: boolean;
  isAligned: boolean;
  value?: string | number | boolean | bigint;
  bytes?: Uint8Array;
  children: AssetValueNode[];
  managedRefs?: {
    version: number;
    references: ManagedRefEntry[];
  };
}

export type AssetReplacer =
  | {
      kind: "replace";
      pathId: bigint;
      classId: number;
      monoScriptIndex: number;
      data: Uint8Array;
    }
  | {
      kind: "remove";
      pathId: bigint;
    };

function readTypeTreeString(
  offset: number,
  stringBuffer: Uint8Array,
  tpk?: TpkDatabase | null
): string {
  const isCommon = (offset & 0x80000000) !== 0;
  const off = offset & 0x7fffffff;
  if (isCommon) {
    if (tpk) return tpk.getCommonString(off);
    return FALLBACK_COMMON_STRINGS[off] ?? `cs_${off}`;
  }
  if (off >= stringBuffer.length) return `str_${off}`;
  let end = off;
  while (end < stringBuffer.length && stringBuffer[end] !== 0) end++;
  return new TextDecoder("utf-8").decode(stringBuffer.subarray(off, end));
}

// Fallback subset in case TypeTree is parsed before TPK finishes loading
const FALLBACK_COMMON_STRINGS: Record<number, string> = {};

function readTypeTreeType(
  r: BinaryReader,
  version: number,
  typeTreeEnabled: boolean,
  isRefType: boolean,
  tpk?: TpkDatabase | null
): TypeTreeType {
  const typeId = r.readInt32();
  let isStrippedType = false;
  if (version >= 16) {
    isStrippedType = r.readBool();
  }
  let scriptTypeIndex = 0xffff;
  if (version >= 17) {
    scriptTypeIndex = r.readUInt16();
  }

  let scriptIdHash = "00000000000000000000000000000000";
  let typeHash = "00000000000000000000000000000000";

  if (version >= 13) {
    if ((isRefType && scriptTypeIndex !== 0xffff) || (version < 16 && typeId < 0) || (version >= 16 && typeId === 114)) {
      scriptIdHash = r.readHash128();
    }
    typeHash = r.readHash128();
  }

  const nodes: TypeTreeNode[] = [];
  let stringBuffer: Uint8Array = new Uint8Array(0);
  let typeDependencies: number[] | undefined;
  let klassName: string | undefined;
  let nameSpace: string | undefined;
  let asmName: string | undefined;

  if (typeTreeEnabled) {
    const nodeCount = r.readInt32();
    const stringBufferSize = r.readInt32();

    for (let i = 0; i < nodeCount; i++) {
      const nodeVer = r.readUInt16();
      const level = r.readUInt8();
      const typeFlags = r.readUInt8();
      const typeStrOffset = r.readUInt32();
      const nameStrOffset = r.readUInt32();
      const byteSize = r.readInt32();
      const index = r.readInt32();
      const metaFlags = r.readInt32();
      let refTypeHash: bigint | undefined;
      if (version >= 19) {
        refTypeHash = r.readUInt64();
      }
      nodes.push({
        version: nodeVer,
        level,
        typeFlags,
        typeStrOffset,
        nameStrOffset,
        byteSize,
        index,
        metaFlags,
        refTypeHash,
        typeName: "",
        name: "",
      });
    }

    stringBuffer = r.readBytesCopy(stringBufferSize);
    for (const n of nodes) {
      n.typeName = readTypeTreeString(n.typeStrOffset, stringBuffer, tpk);
      n.name = readTypeTreeString(n.nameStrOffset, stringBuffer, tpk);
    }

    if (version >= 21) {
      if (isRefType) {
        klassName = r.readCString();
        nameSpace = r.readCString();
        asmName = r.readCString();
      } else {
        const depCount = r.readInt32();
        typeDependencies = [];
        for (let i = 0; i < depCount; i++) {
          typeDependencies.push(r.readInt32());
        }
      }
    }
  }

  return {
    typeId,
    isStrippedType,
    scriptTypeIndex,
    scriptIdHash,
    typeHash,
    nodes,
    stringBuffer,
    typeDependencies,
    klassName,
    nameSpace,
    asmName,
    isRefType,
  };
}

export function parseAssetsFile(
  bytes: Uint8Array,
  name = "assets",
  tpk?: TpkDatabase | null
): AssetsFile {
  const r = new BinaryReader(bytes, true); // header is always big-endian

  let metadataSize = r.readUInt32();
  let fileSize = BigInt(r.readUInt32());
  const version = r.readUInt32();
  let dataOffset = BigInt(r.readUInt32());
  let endianness = false;
  let reserved = 0;

  if (version >= 9) {
    endianness = r.readBool();
    reserved = r.readUInt8();
    r.skip(2);
  }

  if (version >= 22) {
    metadataSize = r.readUInt32();
    fileSize = r.readInt64();
    dataOffset = r.readInt64();
    r.readInt64(); // unknown 64-bit
  }

  const header: AssetsFileHeader = {
    metadataSize,
    fileSize,
    version,
    dataOffset,
    endianness,
    reserved,
  };

  r.bigEndian = endianness;

  const unityVersion = version >= 7 ? r.readCString() : "0.0.0";
  const targetPlatform = version >= 8 ? r.readUInt32() : 0;
  const typeTreeEnabled = version >= 13 ? r.readBool() : true;

  const typeCount = r.readInt32();
  const typeTreeTypes: TypeTreeType[] = [];
  for (let i = 0; i < typeCount; i++) {
    typeTreeTypes.push(
      readTypeTreeType(r, version, typeTreeEnabled, false, tpk)
    );
  }

  const assetCount = r.readInt32();
  if (version >= 14) r.align(4);

  const assetInfos: AssetFileInfo[] = [];
  for (let i = 0; i < assetCount; i++) {
    let pathId: bigint;
    if (version >= 14) {
      r.align(4);
      pathId = r.readInt64();
    } else {
      pathId = BigInt(r.readInt32());
    }

    const byteStart = version >= 22 ? r.readInt64() : BigInt(r.readUInt32());
    const byteSize = r.readUInt32();
    const typeIdOrIndex = r.readInt32();

    let classId: number;
    let scriptTypeIndex = 0xffff;
    let stripped = 0;

    if (version < 16) {
      classId = r.readUInt16();
      if (typeIdOrIndex < 0) classId = typeIdOrIndex;
    } else {
      const tt = typeTreeTypes[typeIdOrIndex];
      classId = tt ? tt.typeId : typeIdOrIndex;
      scriptTypeIndex = tt ? tt.scriptTypeIndex : 0xffff;
      if (tt && tt.isStrippedType) stripped = 1;
    }
    if (version < 11) r.readUInt16(); // isDestroyed
    if (version >= 11 && version < 17) {
      const sti = r.readInt16();
      scriptTypeIndex = sti < 0 ? 0xffff : sti;
    }
    if (version === 15 || version === 16) {
      stripped = r.readUInt8();
    }

    assetInfos.push({
      pathId,
      byteStart,
      absoluteByteStart: dataOffset + byteStart,
      byteSize,
      typeIdOrIndex,
      classId,
      scriptTypeIndex,
      stripped,
    });
  }

  const scriptTypes: AssetPPtr[] = [];
  if (version >= 11) {
    const scriptCount = r.readInt32();
    for (let i = 0; i < scriptCount; i++) {
      const fileId = r.readInt32();
      if (version >= 14) r.align(4);
      const pathId = version >= 14 ? r.readInt64() : BigInt(r.readInt32());
      scriptTypes.push({ fileId, pathId });
    }
  }

  const externals: AssetsFileExternal[] = [];
  const extCount = r.readInt32();
  for (let i = 0; i < extCount; i++) {
    let virtualAssetPathName = "";
    let guid = "00000000000000000000000000000000";
    let type = 0;
    if (version >= 6) {
      virtualAssetPathName = r.readCString();
    }
    if (version >= 5) {
      guid = r.readHash128();
      type = r.readInt32();
    }
    const pathName = r.readCString();
    externals.push({
      virtualAssetPathName,
      guid,
      type,
      pathName,
      originalPathName: pathName,
    });
  }

  const refTypes: TypeTreeType[] = [];
  if (version >= 20) {
    const refCount = r.readInt32();
    for (let i = 0; i < refCount; i++) {
      refTypes.push(
        readTypeTreeType(r, version, typeTreeEnabled, true, tpk)
      );
    }
  }

  const userInformation = version >= 5 ? r.readCString() : "";

  return {
    name,
    bytes,
    header,
    metadata: {
      unityVersion,
      targetPlatform,
      typeTreeEnabled,
      typeTreeTypes,
      assetInfos,
      scriptTypes,
      externals,
      refTypes,
      userInformation,
    },
  };
}

export function typeTreeToTemplate(tt: TypeTreeType): TemplateField | null {
  if (!tt.nodes || tt.nodes.length === 0) return null;
  const nodes = tt.nodes;
  const stack: { level: number; field: TemplateField }[] = [];
  let root: TemplateField | null = null;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const field: TemplateField = {
      typeName: n.typeName,
      fieldName: n.name,
      byteSize: n.byteSize,
      version: n.version,
      isArray: (n.typeFlags & 1) !== 0,
      isAligned: (n.metaFlags & 0x4000) !== 0,
      metaFlag: n.metaFlags,
      valueType: AssetValueType.None,
      children: [],
    };

    while (stack.length > 0 && stack[stack.length - 1].level >= n.level) {
      stack.pop();
    }
    if (stack.length > 0) {
      stack[stack.length - 1].field.children.push(field);
    } else {
      root = field;
    }
    stack.push({ level: n.level, field });
  }

  if (root) {
    finalizeValueTypes(root);
  }
  return root;
}

function finalizeValueTypes(f: TemplateField): void {
  for (const c of f.children) finalizeValueTypes(c);
  f.valueType = resolveValueType(f.typeName, f.isArray, f.children);
}

export function getTemplateForAsset(
  af: AssetsFile,
  info: AssetFileInfo,
  tpk?: TpkDatabase | null,
  forceCldb = false
): TemplateField | null {
  if (af.metadata.typeTreeEnabled && !forceCldb) {
    let tt: TypeTreeType | undefined;
    if (af.header.version >= 16) {
      tt = af.metadata.typeTreeTypes[info.typeIdOrIndex];
    } else {
      tt = af.metadata.typeTreeTypes.find((t) =>
        info.classId === 114 || info.classId < 0
          ? t.scriptTypeIndex === info.scriptTypeIndex
          : t.typeId === info.classId
      );
    }
    if (tt && tt.nodes.length > 0) {
      const tpl = typeTreeToTemplate(tt);
      if (tpl) return tpl;
    }
  }
  if (tpk) {
    const cid = info.classId < 0 ? 114 : info.classId;
    return tpk.getTemplateField(cid, af.metadata.unityVersion, false);
  }
  return null;
}

export function readAssetValueTree(
  af: AssetsFile,
  info: AssetFileInfo,
  template: TemplateField,
  tpk?: TpkDatabase | null
): AssetValueNode {
  const r = new BinaryReader(af.bytes, af.header.endianness);
  r.seek(Number(info.absoluteByteStart));
  const endLimit = Number(info.absoluteByteStart) + info.byteSize;
  return readField(r, template, af, tpk, endLimit);
}

function readField(
  r: BinaryReader,
  tpl: TemplateField,
  af: AssetsFile,
  tpk?: TpkDatabase | null,
  endLimit?: number
): AssetValueNode {
  if (endLimit !== undefined && r.pos > endLimit) {
    throw new Error(`Read past end of asset at ${tpl.fieldName}`);
  }

  if (tpl.isArray) {
    const size = r.readInt32();
    const safeSize = Math.max(0, Math.min(size, 50_000_000));
    if (tpl.valueType === AssetValueType.ByteArray) {
      const bytes = r.readBytesCopy(safeSize);
      if (tpl.isAligned || tpl.children[1]?.isAligned) r.align(4);
      return {
        typeName: tpl.typeName,
        fieldName: tpl.fieldName,
        valueType: AssetValueType.ByteArray,
        isArray: true,
        isAligned: tpl.isAligned,
        bytes,
        children: [],
      };
    }
    const elemTpl = tpl.children[1];
    const children: AssetValueNode[] = [];
    for (let i = 0; i < safeSize; i++) {
      children.push(readField(r, elemTpl, af, tpk, endLimit));
    }
    if (tpl.isAligned) r.align(4);
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: AssetValueType.Array,
      isArray: true,
      isAligned: tpl.isAligned,
      children,
    };
  }

  if (tpl.valueType === AssetValueType.String) {
    const str = r.readCountStringInt32(true);
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: AssetValueType.String,
      isArray: false,
      isAligned: true,
      value: str,
      children: [],
    };
  }

  if (tpl.valueType === AssetValueType.ManagedReferencesRegistry) {
    const regVer = r.readInt32();
    const references: ManagedRefEntry[] = [];
    if (regVer === 1) {
      let idx = 0;
      while (r.remaining > 0 && idx < 10000) {
        const cls = r.readCountStringInt32(true);
        const ns = r.readCountStringInt32(true);
        const asm = r.readCountStringInt32(true);
        if (cls === "" && ns === "" && asm === "") break;
        const refType = af.metadata.refTypes.find(
          (rt) => rt.klassName === cls && rt.nameSpace === ns && rt.asmName === asm
        );
        const data: AssetValueNode[] = [];
        if (refType) {
          const refTpl = typeTreeToTemplate(refType);
          if (refTpl) {
            for (const c of refTpl.children) {
              data.push(readField(r, c, af, tpk, endLimit));
            }
          }
        }
        references.push({
          rid: BigInt(idx++),
          type: { className: cls, namespace: ns, asmName: asm },
          data,
        });
      }
    } else if (regVer === 2) {
      const refCount = r.readInt32();
      for (let i = 0; i < refCount; i++) {
        const rid = r.readInt64();
        const cls = r.readCountStringInt32(true);
        const ns = r.readCountStringInt32(true);
        const asm = r.readCountStringInt32(true);
        const refType = af.metadata.refTypes.find(
          (rt) => rt.klassName === cls && rt.nameSpace === ns && rt.asmName === asm
        );
        const data: AssetValueNode[] = [];
        if (refType) {
          const refTpl = typeTreeToTemplate(refType);
          if (refTpl) {
            for (const c of refTpl.children) {
              data.push(readField(r, c, af, tpk, endLimit));
            }
          }
        }
        references.push({
          rid,
          type: { className: cls, namespace: ns, asmName: asm },
          data,
        });
      }
    }
    if (tpl.isAligned) r.align(4);
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: AssetValueType.ManagedReferencesRegistry,
      isArray: false,
      isAligned: tpl.isAligned,
      children: [],
      managedRefs: { version: regVer, references },
    };
  }

  if (tpl.valueType !== AssetValueType.None) {
    let value: string | number | boolean | bigint = 0;
    switch (tpl.valueType) {
      case AssetValueType.Bool:
        value = r.readBool();
        break;
      case AssetValueType.Int8:
        value = r.readInt8();
        break;
      case AssetValueType.UInt8:
        value = r.readUInt8();
        break;
      case AssetValueType.Int16:
        value = r.readInt16();
        break;
      case AssetValueType.UInt16:
        value = r.readUInt16();
        break;
      case AssetValueType.Int32:
        value = r.readInt32();
        break;
      case AssetValueType.UInt32:
        value = r.readUInt32();
        break;
      case AssetValueType.Int64:
        value = r.readInt64();
        break;
      case AssetValueType.UInt64:
        value = r.readUInt64();
        break;
      case AssetValueType.Float:
        value = r.readFloat32();
        break;
      case AssetValueType.Double:
        value = r.readFloat64();
        break;
    }
    if (tpl.isAligned) r.align(4);
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: tpl.valueType,
      isArray: false,
      isAligned: tpl.isAligned,
      value,
      children: [],
    };
  }

  const children: AssetValueNode[] = [];
  for (const childTpl of tpl.children) {
    children.push(readField(r, childTpl, af, tpk, endLimit));
  }
  if (tpl.isAligned) r.align(4);

  return {
    typeName: tpl.typeName,
    fieldName: tpl.fieldName,
    valueType: AssetValueType.None,
    isArray: false,
    isAligned: tpl.isAligned,
    children,
  };
}

export function writeAssetValueTree(
  node: AssetValueNode,
  bigEndian = false
): Uint8Array {
  const w = new BinaryWriter(1024, bigEndian);
  writeNode(w, node);
  return w.toUint8Array();
}

function writeNode(w: BinaryWriter, node: AssetValueNode): void {
  if (node.isArray) {
    if (node.valueType === AssetValueType.ByteArray) {
      const b = node.bytes ?? new Uint8Array(0);
      w.writeInt32(b.length);
      w.writeBytes(b);
      if (node.isAligned) w.align(4);
      return;
    }
    w.writeInt32(node.children.length);
    for (const c of node.children) {
      writeNode(w, c);
    }
    if (node.isAligned) w.align(4);
    return;
  }

  if (node.valueType === AssetValueType.String) {
    w.writeCountStringInt32(String(node.value ?? ""), true);
    return;
  }

  if (node.valueType !== AssetValueType.None && node.valueType !== AssetValueType.ManagedReferencesRegistry) {
    switch (node.valueType) {
      case AssetValueType.Bool:
        w.writeBool(Boolean(node.value));
        break;
      case AssetValueType.Int8:
        w.writeInt8(Number(node.value ?? 0));
        break;
      case AssetValueType.UInt8:
        w.writeUInt8(Number(node.value ?? 0));
        break;
      case AssetValueType.Int16:
        w.writeInt16(Number(node.value ?? 0));
        break;
      case AssetValueType.UInt16:
        w.writeUInt16(Number(node.value ?? 0));
        break;
      case AssetValueType.Int32:
        w.writeInt32(Number(node.value ?? 0));
        break;
      case AssetValueType.UInt32:
        w.writeUInt32(Number(node.value ?? 0));
        break;
      case AssetValueType.Int64:
        w.writeInt64(BigInt(node.value ?? 0));
        break;
      case AssetValueType.UInt64:
        w.writeUInt64(BigInt(node.value ?? 0));
        break;
      case AssetValueType.Float:
        w.writeFloat32(Number(node.value ?? 0));
        break;
      case AssetValueType.Double:
        w.writeFloat64(Number(node.value ?? 0));
        break;
    }
    if (node.isAligned) w.align(4);
    return;
  }

  for (const c of node.children) {
    writeNode(w, c);
  }
  if (node.isAligned) w.align(4);
}

export function buildDefaultValueTree(tpl: TemplateField): AssetValueNode {
  if (tpl.isArray) {
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: tpl.valueType,
      isArray: true,
      isAligned: tpl.isAligned,
      bytes: tpl.valueType === AssetValueType.ByteArray ? new Uint8Array(0) : undefined,
      children: [],
    };
  }
  if (tpl.valueType === AssetValueType.String) {
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: AssetValueType.String,
      isArray: false,
      isAligned: true,
      value: "",
      children: [],
    };
  }
  if (tpl.valueType === AssetValueType.Bool) {
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: AssetValueType.Bool,
      isArray: false,
      isAligned: tpl.isAligned,
      value: false,
      children: [],
    };
  }
  if (
    tpl.valueType === AssetValueType.Int64 ||
    tpl.valueType === AssetValueType.UInt64
  ) {
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: tpl.valueType,
      isArray: false,
      isAligned: tpl.isAligned,
      value: 0n,
      children: [],
    };
  }
  if (tpl.valueType !== AssetValueType.None) {
    return {
      typeName: tpl.typeName,
      fieldName: tpl.fieldName,
      valueType: tpl.valueType,
      isArray: false,
      isAligned: tpl.isAligned,
      value: 0,
      children: [],
    };
  }
  return {
    typeName: tpl.typeName,
    fieldName: tpl.fieldName,
    valueType: AssetValueType.None,
    isArray: false,
    isAligned: tpl.isAligned,
    children: tpl.children.map((c) => buildDefaultValueTree(c)),
  };
}

export function getChildField(
  node: AssetValueNode | undefined,
  name: string
): AssetValueNode | undefined {
  if (!node) return undefined;
  return node.children.find((c) => c.fieldName === name);
}

export function getArrayItems(
  node: AssetValueNode | undefined,
  name: string
): AssetValueNode[] {
  const f = getChildField(node, name);
  if (!f) return [];
  if (f.isArray) return f.children;
  if (f.children.length === 1 && f.children[0].isArray) {
    return f.children[0].children;
  }
  return f.children;
}

// Fast display name resolver mirroring UABEA's AssetNameUtils.GetDisplayNameFast
export function getFastAssetDisplayName(
  af: AssetsFile,
  info: AssetFileInfo,
  tpk?: TpkDatabase | null
): { assetName: string; typeName: string } {
  const version = af.header.version;
  let typeName = getClassNameById(info.classId);

  if (af.metadata.typeTreeEnabled) {
    const tt =
      version >= 16
        ? af.metadata.typeTreeTypes[info.typeIdOrIndex]
        : af.metadata.typeTreeTypes.find((t) => t.typeId === info.classId);
    if (tt && tt.nodes.length > 0 && tt.nodes[0].typeName) {
      typeName = tt.nodes[0].typeName;
    }
  } else if (tpk) {
    const tpkName = tpk.getClassName(
      info.classId < 0 ? 114 : info.classId,
      af.metadata.unityVersion
    );
    if (tpkName) typeName = tpkName;
  }

  let assetName = "Unnamed asset";
  try {
    const r = new BinaryReader(af.bytes, af.header.endianness);
    const start = Number(info.absoluteByteStart);
    r.seek(start);

    if (typeName === "GameObject") {
      const tpl = getTemplateForAsset(af, info, tpk);
      if (tpl) {
        const goTree = readAssetValueTree(af, info, tpl, tpk);
        const goName = String(getChildField(goTree, "m_Name")?.value ?? "");
        if (goName) assetName = goName;
      } else {
        const compCount = r.readInt32();
        const compSize = version > 0x10 ? 0x0c : 0x10;
        r.skip(compCount * compSize);
        r.skip(4); // m_Layer
        const len = r.readInt32();
        const endLimit = start + info.byteSize;
        if (len > 0 && len < 512 && r.pos + len <= endLimit) {
          const goName = r.readFixedString(len);
          if (goName) assetName = goName;
        }
      }
    } else if (typeName === "MonoBehaviour") {
      r.skip(0x1c);
      const mbName = r.readCountStringInt32(true);
      if (mbName) assetName = mbName;
    } else {
      const tpl = getTemplateForAsset(af, info, tpk);
      if (tpl && tpl.children[0]?.fieldName === "m_Name") {
        const len = r.readInt32();
        if (len > 0 && len < 512 && r.pos + len <= af.bytes.length) {
          const str = r.readFixedString(len);
          if (str) assetName = str;
        }
      }
    }
  } catch {
    // keep fallback name
  }

  return { assetName, typeName };
}

function writeTypeTreeType(
  w: BinaryWriter,
  tt: TypeTreeType,
  version: number,
  typeTreeEnabled: boolean,
  isRefType: boolean
): void {
  w.writeInt32(tt.typeId);
  if (version >= 16) w.writeBool(tt.isStrippedType);
  if (version >= 17) w.writeUInt16(tt.scriptTypeIndex);

  if (version >= 13) {
    if (
      (isRefType && tt.scriptTypeIndex !== 0xffff) ||
      (version < 16 && tt.typeId < 0) ||
      (version >= 16 && tt.typeId === 114)
    ) {
      w.writeHash128(tt.scriptIdHash);
    }
    w.writeHash128(tt.typeHash);
  }

  if (typeTreeEnabled) {
    w.writeInt32(tt.nodes.length);
    w.writeInt32(tt.stringBuffer.length);
    for (const n of tt.nodes) {
      w.writeUInt16(n.version);
      w.writeUInt8(n.level);
      w.writeUInt8(n.typeFlags);
      w.writeUInt32(n.typeStrOffset);
      w.writeUInt32(n.nameStrOffset);
      w.writeInt32(n.byteSize);
      w.writeInt32(n.index);
      w.writeInt32(n.metaFlags);
      if (version >= 19) w.writeUInt64(n.refTypeHash ?? 0n);
    }
    w.writeBytes(tt.stringBuffer);
    if (version >= 21) {
      if (isRefType) {
        w.writeCString(tt.klassName ?? "");
        w.writeCString(tt.nameSpace ?? "");
        w.writeCString(tt.asmName ?? "");
      } else {
        const deps = tt.typeDependencies ?? [];
        w.writeInt32(deps.length);
        for (const d of deps) w.writeInt32(d);
      }
    }
  }
}

export function writeAssetsFile(
  af: AssetsFile,
  replacers: AssetReplacer[] = [],
  tpk?: TpkDatabase | null
): Uint8Array {
  const version = af.header.version;
  const endianness = af.header.endianness;
  const replaceMap = new Map<
    string,
    Extract<AssetReplacer, { kind: "replace" }>
  >();
  const removeSet = new Set<string>();

  for (const rep of replacers) {
    const key = rep.pathId.toString();
    if (rep.kind === "remove") {
      removeSet.add(key);
      replaceMap.delete(key);
    } else {
      removeSet.delete(key);
      replaceMap.set(key, rep);
    }
  }

  // Clone TypeTreeTypes so we can append new types if an added asset isn't present
  const typeTreeTypes = [...af.metadata.typeTreeTypes];
  const findOrCreateTypeIndex = (classId: number, monoScriptIndex: number) => {
    const idx = typeTreeTypes.findIndex((t) =>
      classId === 114 || classId < 0
        ? t.typeId === 114 && t.scriptTypeIndex === monoScriptIndex
        : t.typeId === classId
    );
    if (idx !== -1) return idx;

    // Create minimal TypeTreeType entry (if tpk available, flatten nodes)
    const nodes: TypeTreeNode[] = [];
    const strChunks: number[] = [];
    if (af.metadata.typeTreeEnabled && tpk) {
      const tpl = tpk.getTemplateField(
        classId < 0 ? 114 : classId,
        af.metadata.unityVersion,
        false
      );
      if (tpl) {
        const flatten = (f: TemplateField, level: number) => {
          const typeOff = strChunks.length;
          for (const b of new TextEncoder().encode(f.typeName))
            strChunks.push(b);
          strChunks.push(0);
          const nameOff = strChunks.length;
          for (const b of new TextEncoder().encode(f.fieldName))
            strChunks.push(b);
          strChunks.push(0);
          nodes.push({
            version: f.version,
            level,
            typeFlags: f.isArray ? 1 : 0,
            typeStrOffset: typeOff,
            nameStrOffset: nameOff,
            byteSize: f.byteSize,
            index: nodes.length,
            metaFlags: f.metaFlag,
            refTypeHash: 0n,
            typeName: f.typeName,
            name: f.fieldName,
          });
          for (const c of f.children) flatten(c, level + 1);
        };
        flatten(tpl, 0);
      }
    }

    typeTreeTypes.push({
      typeId: classId < 0 ? 114 : classId,
      isStrippedType: false,
      scriptTypeIndex: monoScriptIndex,
      scriptIdHash: "00000000000000000000000000000000",
      typeHash: "00000000000000000000000000000000",
      nodes,
      stringBuffer: new Uint8Array(strChunks),
      typeDependencies: [],
    });
    return typeTreeTypes.length - 1;
  };

  interface PendingAsset {
    pathId: bigint;
    typeIdOrIndex: number;
    classId: number;
    scriptTypeIndex: number;
    stripped: number;
    data: Uint8Array;
  }

  const pendingAssets: PendingAsset[] = [];
  const seenPathIds = new Set<string>();

  for (const info of af.metadata.assetInfos) {
    const key = info.pathId.toString();
    if (removeSet.has(key)) continue;
    seenPathIds.add(key);

    const rep = replaceMap.get(key);
    if (rep) {
      pendingAssets.push({
        pathId: info.pathId,
        typeIdOrIndex:
          version >= 16
            ? findOrCreateTypeIndex(rep.classId, rep.monoScriptIndex)
            : info.typeIdOrIndex,
        classId: rep.classId,
        scriptTypeIndex: rep.monoScriptIndex,
        stripped: info.stripped,
        data: rep.data,
      });
    } else {
      const start = Number(info.absoluteByteStart);
      const raw = af.bytes.subarray(start, start + info.byteSize);
      pendingAssets.push({
        pathId: info.pathId,
        typeIdOrIndex: info.typeIdOrIndex,
        classId: info.classId,
        scriptTypeIndex: info.scriptTypeIndex,
        stripped: info.stripped,
        data: raw,
      });
    }
  }

  // Newly added assets
  for (const [key, rep] of replaceMap) {
    if (seenPathIds.has(key)) continue;
    pendingAssets.push({
      pathId: rep.pathId,
      typeIdOrIndex:
        version >= 16
          ? findOrCreateTypeIndex(rep.classId, rep.monoScriptIndex)
          : rep.classId,
      classId: rep.classId,
      scriptTypeIndex: rep.monoScriptIndex,
      stripped: 0,
      data: rep.data,
    });
  }

  // Build metadata section first to know metadataSize
  const mw = new BinaryWriter(65536, endianness);
  if (version >= 7) mw.writeCString(af.metadata.unityVersion);
  if (version >= 8) mw.writeUInt32(af.metadata.targetPlatform);
  if (version >= 13) mw.writeBool(af.metadata.typeTreeEnabled);

  mw.writeInt32(typeTreeTypes.length);
  for (const tt of typeTreeTypes) {
    writeTypeTreeType(mw, tt, version, af.metadata.typeTreeEnabled, false);
  }

  mw.writeInt32(pendingAssets.length);
  if (version >= 14) mw.align(4);

  let currentDataOffset = 0n;
  for (const asset of pendingAssets) {
    if (version >= 14) {
      mw.align(4);
      mw.writeInt64(asset.pathId);
    } else {
      mw.writeInt32(Number(asset.pathId));
    }

    if (version >= 22) {
      mw.writeInt64(currentDataOffset);
    } else {
      mw.writeUInt32(Number(currentDataOffset));
    }
    mw.writeUInt32(asset.data.length);
    mw.writeInt32(asset.typeIdOrIndex);

    if (version < 16) {
      mw.writeUInt16(asset.classId < 0 ? 114 : asset.classId);
    }
    if (version < 11) mw.writeUInt16(0);
    if (version >= 11 && version < 17) {
      mw.writeInt16(asset.scriptTypeIndex === 0xffff ? -1 : asset.scriptTypeIndex);
    }
    if (version === 15 || version === 16) mw.writeUInt8(asset.stripped);

    const paddedSize = BigInt((asset.data.length + 7) & ~7);
    currentDataOffset += paddedSize;
  }

  if (version >= 11) {
    mw.writeInt32(af.metadata.scriptTypes.length);
    for (const st of af.metadata.scriptTypes) {
      mw.writeInt32(st.fileId);
      if (version >= 14) mw.align(4);
      if (version >= 14) mw.writeInt64(st.pathId);
      else mw.writeInt32(Number(st.pathId));
    }
  }

  mw.writeInt32(af.metadata.externals.length);
  for (const ext of af.metadata.externals) {
    if (version >= 6) mw.writeCString(ext.virtualAssetPathName);
    if (version >= 5) {
      mw.writeHash128(ext.guid);
      mw.writeInt32(ext.type);
    }
    mw.writeCString(ext.pathName);
  }

  if (version >= 20) {
    mw.writeInt32(af.metadata.refTypes.length);
    for (const rt of af.metadata.refTypes) {
      writeTypeTreeType(mw, rt, version, af.metadata.typeTreeEnabled, true);
    }
  }

  if (version >= 5) {
    mw.writeCString(af.metadata.userInformation);
  }

  const metaBytes = mw.toUint8Array();
  const headerSize = version >= 22 ? 48 : 20;
  let dataOffset = BigInt(headerSize + metaBytes.length);
  if (dataOffset < 4096n) dataOffset = 4096n;
  dataOffset = (dataOffset + 15n) & ~15n;

  // Assemble full file
  const fw = new BinaryWriter(
    Number(dataOffset) + Number(currentDataOffset) + 64,
    true
  );
  const totalDataSize = pendingAssets.reduce(
    (acc, a, idx) =>
      acc +
      (idx === pendingAssets.length - 1
        ? BigInt(a.data.length)
        : BigInt((a.data.length + 7) & ~7)),
    0n
  );
  const fileSize = dataOffset + totalDataSize;

  if (version >= 22) {
    fw.writeUInt32(0);
    fw.writeUInt32(0);
    fw.writeUInt32(version);
    fw.writeUInt32(0);
    fw.writeBool(endianness);
    fw.writeUInt8(af.header.reserved);
    fw.writeUInt16(0);
    fw.writeUInt32(metaBytes.length);
    fw.writeInt64(fileSize);
    fw.writeInt64(dataOffset);
    fw.writeInt64(0n);
  } else {
    fw.writeUInt32(metaBytes.length);
    fw.writeUInt32(Number(fileSize));
    fw.writeUInt32(version);
    fw.writeUInt32(Number(dataOffset));
    if (version >= 9) {
      fw.writeBool(endianness);
      fw.writeUInt8(af.header.reserved);
      fw.writeUInt16(0);
    }
  }

  fw.writeBytes(metaBytes);
  while (fw.pos < Number(dataOffset)) {
    fw.writeUInt8(0);
  }

  for (let i = 0; i < pendingAssets.length; i++) {
    fw.writeBytes(pendingAssets[i].data);
    if (i < pendingAssets.length - 1) {
      fw.align(8);
    }
  }

  return fw.toUint8Array();
}
