import { AssetValueNode, getChildField, writeAssetValueTree } from "../assetsFile";

export function extractTextAsset(node: AssetValueNode): {
  name: string;
  bytes: Uint8Array;
  text: string;
} {
  const name = String(getChildField(node, "m_Name")?.value ?? "TextAsset");
  const scriptField = getChildField(node, "m_Script");
  let bytes: Uint8Array;
  if (scriptField?.bytes) {
    bytes = scriptField.bytes;
  } else if (typeof scriptField?.value === "string") {
    bytes = new TextEncoder().encode(scriptField.value);
  } else {
    bytes = new Uint8Array(0);
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return { name, bytes, text };
}

export function buildModifiedTextAssetBytes(
  node: AssetValueNode,
  newBytes: Uint8Array,
  bigEndian = false
): Uint8Array {
  const scriptField = getChildField(node, "m_Script");
  if (!scriptField) {
    throw new Error("m_Script field not found in TextAsset");
  }
  if (scriptField.bytes !== undefined || scriptField.isArray) {
    scriptField.bytes = newBytes;
  } else {
    scriptField.value = new TextDecoder("utf-8").decode(newBytes);
  }
  return writeAssetValueTree(node, bigEndian);
}

export function extractFontAsset(node: AssetValueNode): {
  name: string;
  bytes: Uint8Array;
  ext: "otf" | "ttf";
} {
  const name = String(getChildField(node, "m_Name")?.value ?? "Font");
  const fontData = getChildField(node, "m_FontData");
  const bytes = fontData?.bytes ?? new Uint8Array(0);
  const isOtf =
    bytes.length >= 4 &&
    bytes[0] === 0x4f &&
    bytes[1] === 0x54 &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x4f;
  return { name, bytes, ext: isOtf ? "otf" : "ttf" };
}

export function buildModifiedFontBytes(
  node: AssetValueNode,
  newFontBytes: Uint8Array,
  bigEndian = false
): Uint8Array {
  const fontData = getChildField(node, "m_FontData");
  if (!fontData) {
    throw new Error("m_FontData field not found in Font asset");
  }
  fontData.bytes = newFontBytes;
  return writeAssetValueTree(node, bigEndian);
}
