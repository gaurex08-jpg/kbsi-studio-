import { BinaryReader, BinaryWriter } from "./binary";
import { AssetPPtr, AssetReplacer } from "./assetsFile";

export interface EmipAssetReplacer {
  replacerType: 0 | 2; // 0 = remover, 2 = adder/replacer
  fileId: number;
  pathId: bigint;
  classId: number;
  monoScriptIndex: number;
  preloadDependencies: AssetPPtr[];
  propertiesHash?: string;
  scriptHash?: string;
  data?: Uint8Array;
}

export interface EmipBundleReplacer {
  oldName: string;
  newName: string;
  hasSerializedData: boolean;
  assetReplacers: EmipAssetReplacer[];
}

export interface EmipAffectedFile {
  isBundle: boolean;
  path: string;
  replacers: (EmipAssetReplacer | EmipBundleReplacer)[];
}

export interface EmipPackage {
  magic: string;
  includesCldb: boolean;
  modName: string;
  modCreators: string;
  modDescription: string;
  affectedFiles: EmipAffectedFile[];
}

function parseEmipReplacer(r: BinaryReader): EmipAssetReplacer | EmipBundleReplacer {
  const replacerType = r.readInt16();
  const fileType = r.readUInt8();

  if (fileType === 0) {
    // BundleReplacer
    const oldName = r.readCountStringInt16();
    const newName = r.readCountStringInt16();
    const hasSerializedData = r.readUInt8() !== 0;
    const count = Number(r.readInt64());
    const assetReplacers: EmipAssetReplacer[] = [];
    for (let i = 0; i < count; i++) {
      assetReplacers.push(parseEmipReplacer(r) as EmipAssetReplacer);
    }
    return {
      oldName,
      newName,
      hasSerializedData,
      assetReplacers,
    };
  }

  // AssetsReplacer (fileType === 1)
  r.readUInt8(); // unknown01 (always 1)
  const fileId = r.readInt32();
  const pathId = r.readInt64();
  const classId = r.readInt32();
  const monoScriptIndex = r.readUInt16();

  const depCount = r.readInt32();
  const preloadDependencies: AssetPPtr[] = [];
  for (let i = 0; i < depCount; i++) {
    preloadDependencies.push({
      fileId: r.readInt32(),
      pathId: r.readInt64(),
    });
  }

  if (replacerType === 0) {
    return {
      replacerType: 0,
      fileId,
      pathId,
      classId,
      monoScriptIndex,
      preloadDependencies,
    };
  }

  const flag1 = r.readUInt8() !== 0;
  if (flag1) {
    throw new Error("Unsupported EMIP flag1=1");
  }
  const hasPropsHash = r.readUInt8() !== 0;
  const propertiesHash = hasPropsHash ? r.readHash128() : undefined;
  const hasScriptHash = r.readUInt8() !== 0;
  const scriptHash = hasScriptHash ? r.readHash128() : undefined;
  const hasCldb = r.readUInt8() !== 0;
  if (hasCldb) {
    throw new Error("Embedded per-replacer CLDB inside EMIP is not supported");
  }

  const bufLen = Number(r.readInt64());
  const data = r.readBytesCopy(bufLen);

  return {
    replacerType: 2,
    fileId,
    pathId,
    classId,
    monoScriptIndex,
    preloadDependencies,
    propertiesHash,
    scriptHash,
    data,
  };
}

export function parseEmipPackage(bytes: Uint8Array): EmipPackage {
  const r = new BinaryReader(bytes, false);
  const magic = r.readFixedString(4);
  if (magic !== "EMIP") {
    throw new Error(`Invalid EMIP magic: ${magic}`);
  }
  const includesCldb = r.readUInt8() !== 0;
  const modName = r.readCountStringInt16();
  const modCreators = r.readCountStringInt16();
  const modDescription = r.readCountStringInt16();

  if (includesCldb) {
    throw new Error("EMIP packages with embedded ClassDatabaseFile are not supported");
  }

  const affectedFilesCount = r.readInt32();
  const affectedFiles: EmipAffectedFile[] = [];
  for (let i = 0; i < affectedFilesCount; i++) {
    const isBundle = r.readUInt8() !== 0;
    const path = r.readCountStringInt16();
    const repCount = r.readInt32();
    const replacers: (EmipAssetReplacer | EmipBundleReplacer)[] = [];
    for (let j = 0; j < repCount; j++) {
      replacers.push(parseEmipReplacer(r));
    }
    affectedFiles.push({ isBundle, path, replacers });
  }

  return {
    magic,
    includesCldb,
    modName,
    modCreators,
    modDescription,
    affectedFiles,
  };
}

export function writeEmipPackage(pkg: EmipPackage): Uint8Array {
  const w = new BinaryWriter(8192, false);
  w.writeFixedString("EMIP");
  w.writeBool(false); // includesCldb
  w.writeCountStringInt16(pkg.modName || "");
  w.writeCountStringInt16(pkg.modCreators || "");
  w.writeCountStringInt16(pkg.modDescription || "");

  w.writeInt32(pkg.affectedFiles.length);
  for (const af of pkg.affectedFiles) {
    w.writeBool(af.isBundle);
    w.writeCountStringInt16(af.path);
    w.writeInt32(af.replacers.length);
    for (const rep of af.replacers) {
      if ("oldName" in rep) {
        w.writeInt16(4);
        w.writeUInt8(0);
        w.writeCountStringInt16(rep.oldName);
        w.writeCountStringInt16(rep.newName);
        w.writeBool(rep.hasSerializedData);
        w.writeInt64(BigInt(rep.assetReplacers.length));
        for (const ar of rep.assetReplacers) {
          writeEmipAssetReplacer(w, ar);
        }
      } else {
        writeEmipAssetReplacer(w, rep);
      }
    }
  }
  return w.toUint8Array();
}

function writeEmipAssetReplacer(w: BinaryWriter, rep: EmipAssetReplacer): void {
  w.writeInt16(rep.replacerType);
  w.writeUInt8(1); // AssetsReplacer
  w.writeUInt8(1);
  w.writeInt32(rep.fileId);
  w.writeInt64(rep.pathId);
  w.writeInt32(rep.classId);
  w.writeUInt16(rep.monoScriptIndex);
  w.writeInt32(rep.preloadDependencies.length);
  for (const dep of rep.preloadDependencies) {
    w.writeInt32(dep.fileId);
    w.writeInt64(dep.pathId);
  }
  if (rep.replacerType === 2) {
    w.writeUInt8(0); // flag1
    w.writeBool(Boolean(rep.propertiesHash));
    if (rep.propertiesHash) w.writeHash128(rep.propertiesHash);
    w.writeBool(Boolean(rep.scriptHash));
    if (rep.scriptHash) w.writeHash128(rep.scriptHash);
    w.writeUInt8(0); // no cldb
    const data = rep.data ?? new Uint8Array(0);
    w.writeInt64(BigInt(data.byteLength));
    w.writeBytes(data);
  }
}

export function emipReplacerToAssetReplacer(rep: EmipAssetReplacer): AssetReplacer {
  if (rep.replacerType === 0) {
    return { kind: "remove", pathId: rep.pathId };
  }
  return {
    kind: "replace",
    pathId: rep.pathId,
    classId: rep.classId,
    monoScriptIndex: rep.monoScriptIndex,
    data: rep.data ?? new Uint8Array(0),
  };
}
