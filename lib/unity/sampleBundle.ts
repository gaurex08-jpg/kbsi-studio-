import { BinaryWriter } from "./binary";
import { buildUnityBundle, UnityBundle } from "./bundle";

function writeSampleAssetsFile(): Uint8Array {
  const mw = new BinaryWriter(4096, false);
  const unityVersion = "2022.3.20f1";

  // Exact 2022.3.20f1 release layout matching classdata.tpk
  const makeGameObject = (name: string, compPid: bigint) => {
    const w = new BinaryWriter(256, false);
    w.writeInt32(1); // m_Component.Array.size
    w.writeInt32(0); // component.m_FileID
    w.writeInt64(compPid); // component.m_PathID
    w.writeUInt32(0); // m_Layer
    w.writeCountStringInt32(name, true); // m_Name
    w.writeUInt16(0); // m_Tag
    w.writeBool(true); // m_IsActive
    return w.toUint8Array();
  };

  const makeTransform = (goPid: bigint) => {
    const w = new BinaryWriter(256, false);
    w.writeInt32(0); w.writeInt64(goPid); // m_GameObject
    w.writeFloat32(0); w.writeFloat32(0); w.writeFloat32(0); w.writeFloat32(1); // m_LocalRotation
    w.writeFloat32(0); w.writeFloat32(0); w.writeFloat32(0); // m_LocalPosition
    w.writeFloat32(1); w.writeFloat32(1); w.writeFloat32(1); // m_LocalScale
    w.align(4);
    w.writeInt32(0); // m_Children.Array.size
    w.writeInt32(0); w.writeInt64(0n); // m_Father
    return w.toUint8Array();
  };

  const makeTextAsset = (name: string, script: string) => {
    const w = new BinaryWriter(512, false);
    w.writeCountStringInt32(name, true);
    w.writeCountStringInt32(script, true);
    return w.toUint8Array();
  };

  const makeTexture2D = (name: string, width: number, height: number) => {
    const w = new BinaryWriter(width * height * 4 + 256, false);
    w.writeCountStringInt32(name, true);
    w.writeInt32(0); // m_ForcedFallbackFormat
    w.writeBool(false); // m_DownscaleFallback
    w.writeBool(false); w.align(4); // m_IsAlphaChannelOptional
    w.writeInt32(width);
    w.writeInt32(height);
    const imgSize = width * height * 4;
    w.writeUInt32(imgSize); // m_CompleteImageSize
    w.writeInt32(0); // m_MipsStripped
    w.writeInt32(4); // m_TextureFormat = RGBA32
    w.writeInt32(1); // m_MipCount
    w.writeBool(true); // m_IsReadable
    w.writeBool(false); // m_IsPreProcessed
    w.writeBool(false); w.align(4); // m_IgnoreMipmapLimit
    w.writeCountStringInt32("", true); // m_MipmapLimitGroupName
    w.writeBool(false); w.align(4); // m_StreamingMipmaps
    w.writeInt32(0); w.align(4); // m_StreamingMipmapsPriority
    w.writeInt32(1); // m_ImageCount
    w.writeInt32(2); // m_TextureDimension (2D)
    // GLTextureSettings
    w.writeInt32(1); // m_FilterMode
    w.writeInt32(1); // m_Aniso
    w.writeFloat32(0); // m_MipBias
    w.writeInt32(0); // m_WrapU
    w.writeInt32(0); // m_WrapV
    w.writeInt32(0); // m_WrapW
    w.writeInt32(0); // m_LightmapFormat
    w.writeInt32(1); // m_ColorSpace
    w.writeInt32(0); // m_PlatformBlob.Array.size
    // image data byte array
    w.writeInt32(imgSize);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const stripe = ((x + y) >> 3) % 2 === 0;
        const border = x < 4 || y < 4 || x >= width - 4 || y >= height - 4;
        if (border) {
          w.writeUInt8(16); w.writeUInt8(185); w.writeUInt8(129); w.writeUInt8(255);
        } else if (stripe) {
          w.writeUInt8(10); w.writeUInt8(14); w.writeUInt8(12); w.writeUInt8(255);
        } else {
          w.writeUInt8(22); w.writeUInt8(163); w.writeUInt8(74); w.writeUInt8(255);
        }
      }
    }
    w.align(4);
    // m_StreamData
    w.writeUInt64(0n); // offset
    w.writeUInt32(0); // size
    w.writeCountStringInt32("", true); // path
    return w.toUint8Array();
  };

  const assets = [
    { pathId: 1n, classId: 1, data: makeGameObject("KBSI_Bus_Chassis", 2n) },
    { pathId: 2n, classId: 4, data: makeTransform(1n) },
    {
      pathId: 3n,
      classId: 49,
      data: makeTextAsset(
        "kbsi_manifest",
        JSON.stringify(
          {
            studio: "KBSI STUDIO MAX",
            vehicle: "Jetbus 5 SHD",
            version: "2026.1",
            liverySlots: ["body_main", "glass_tint", "wheels"],
          },
          null,
          2
        )
      ),
    },
    { pathId: 4n, classId: 28, data: makeTexture2D("livery_kbsi_green_black", 128, 128) },
  ];

  // Metadata
  mw.writeCString(unityVersion);
  mw.writeUInt32(19); // StandaloneWindows64
  mw.writeBool(false); // TypeTree stripped (uses classdata.tpk!)
  mw.writeInt32(0); // typeCount = 0

  mw.writeInt32(assets.length);
  mw.align(4);
  let curOff = 0;
  for (const a of assets) {
    mw.align(4);
    mw.writeInt64(a.pathId);
    mw.writeUInt32(curOff);
    mw.writeUInt32(a.data.byteLength);
    mw.writeInt32(a.classId);
    mw.writeUInt16(a.classId);
    mw.writeInt16(-1); // scriptTypeIndex (required in format v11-16)
    mw.writeUInt8(0); // stripped (v15)
    curOff += (a.data.byteLength + 7) & ~7;
  }

  mw.writeInt32(0); // scriptTypes
  mw.writeInt32(0); // externals
  mw.writeCString(""); // userInformation

  const metaBytes = mw.toUint8Array();
  const dataOffset = 4096;
  const fileSize = dataOffset + curOff;

  const fw = new BinaryWriter(fileSize, true);
  fw.writeUInt32(metaBytes.byteLength);
  fw.writeUInt32(fileSize);
  fw.writeUInt32(15);
  fw.writeUInt32(dataOffset);
  fw.writeBool(false);
  fw.writeUInt8(0);
  fw.writeUInt16(0);
  fw.writeBytes(metaBytes);
  while (fw.pos < dataOffset) fw.writeUInt8(0);
  for (const a of assets) {
    fw.writeBytes(a.data);
    fw.align(8);
  }
  return fw.toUint8Array();
}

export function createSampleUnityBundle(): Uint8Array {
  const assetsBytes = writeSampleAssetsFile();
  const bundle: UnityBundle = {
    fileName: "kbsi_sample_mod.unity3d",
    signature: "UnityFS",
    version: 7,
    playerVersion: "5.x.x",
    engineVersion: "2022.3.20f1",
    flags: 0x43,
    compressionType: "lz4",
    blocksHash: "00000000000000000000000000000000",
    blocks: [],
    removedOriginalNames: [],
    entries: [
      {
        id: "0-CAB-kbsi-sample",
        name: "CAB-kbsi_sample_bus",
        originalName: "CAB-kbsi_sample_bus",
        offset: 0n,
        decompressedSize: BigInt(assetsBytes.byteLength),
        flags: 0x04,
        isSerialized: true,
        isModified: false,
        isNew: false,
        data: assetsBytes,
      },
    ],
  };
  return buildUnityBundle(bundle, "lz4");
}
