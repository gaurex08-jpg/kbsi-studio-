import {
  AssetsFile,
  AssetValueNode,
  getChildField,
  getTemplateForAsset,
  readAssetValueTree,
} from "../assetsFile";
import { BundleEntry } from "../bundle";
import { TpkDatabase } from "../tpk";
import { decodeTextureToRGBA, extractTextureInfo } from "./textureCodec";

export interface ExtractedSprite {
  name: string;
  width: number;
  height: number;
  rgba: Uint8Array;
  sourceTextureName: string;
  sourceFileId: number;
  sourcePathId: bigint;
  rect: { x: number; y: number; width: number; height: number };
  pixelsToUnits: number;
  packingRotation: number;
}

export interface MaterialInfo {
  name: string;
  shaderFileId: number;
  shaderPathId: string;
  customRenderQueue: number;
  keywords: string[];
  texEnvs: { name: string; fileId: number; pathId: string; scale: [number, number]; offset: [number, number] }[];
  floats: { name: string; value: number }[];
  ints: { name: string; value: number }[];
  colors: { name: string; rgba: [number, number, number, number] }[];
}

export interface ShaderInfo {
  name: string;
  fallbackName: string;
  customEditorName: string;
  properties: { name: string; description: string; type: number; defaultVal: string }[];
  subShaderCount: number;
  passNames: string[];
  scriptText: string;
}

export function extractSpriteFromAsset(
  af: AssetsFile,
  allFiles: AssetsFile[],
  pathId: bigint,
  tpk: TpkDatabase | null,
  bundleEntries?: BundleEntry[],
  externalRes?: Map<string, Uint8Array>
): ExtractedSprite | null {
  const info = af.metadata.assetInfos.find((a) => a.pathId === pathId);
  if (!info) return null;
  const tpl = getTemplateForAsset(af, info, tpk);
  if (!tpl) return null;
  const node = readAssetValueTree(af, info, tpl);

  const name = String(getChildField(node, "m_Name")?.value ?? "Sprite");
  const pixelsToUnits = Number(getChildField(node, "m_PixelsToUnits")?.value ?? 100);
  const rd = getChildField(node, "m_RD");
  if (!rd) return null;

  const texPtr = getChildField(rd, "texture");
  const texFileId = Number(getChildField(texPtr!, "m_FileID")?.value ?? 0);
  const texPathIdRaw = getChildField(texPtr!, "m_PathID")?.value;
  const texPathId = typeof texPathIdRaw === "bigint" ? texPathIdRaw : BigInt(String(texPathIdRaw ?? "0"));

  const texRectNode = getChildField(rd, "textureRect") ?? getChildField(node, "m_Rect");
  const rx = Math.floor(Number(getChildField(texRectNode!, "x")?.value ?? 0));
  const ry = Math.floor(Number(getChildField(texRectNode!, "y")?.value ?? 0));
  const rw = Math.max(1, Math.ceil(Number(getChildField(texRectNode!, "width")?.value ?? 0)));
  const rh = Math.max(1, Math.ceil(Number(getChildField(texRectNode!, "height")?.value ?? 0)));

  const settingsRaw = Number(getChildField(rd, "settingsRaw")?.value ?? 0);
  const packed = settingsRaw & 1;
  const packingRotation = packed ? (settingsRaw >> 2) & 0xf : 0;

  if (texPathId === 0n) return null;

  const targetAf = texFileId === 0 ? af : allFiles[texFileId] ?? af;
  const texAsset = targetAf.metadata.assetInfos.find((a) => a.pathId === texPathId);
  if (!texAsset) return null;
  const texTpl = getTemplateForAsset(targetAf, texAsset, tpk);
  if (!texTpl) return null;

  const texTree = readAssetValueTree(targetAf, texAsset, texTpl);
  const texInfo = extractTextureInfo(texTree, bundleEntries, externalRes);
  if (!texInfo.rawBytes || texInfo.width <= 0 || texInfo.height <= 0) return null;
  const sheetRgba = decodeTextureToRGBA(
    texInfo.rawBytes,
    texInfo.width,
    texInfo.height,
    texInfo.format
  );
  if (!sheetRgba) return null;

  // decodeTextureToRGBA returns top-down RGBA; Unity Sprite textureRect uses bottom-up origin
  const clampX = Math.max(0, Math.min(rx, texInfo.width - 1));
  const clampW = Math.min(rw, texInfo.width - clampX);
  const topY = Math.max(0, texInfo.height - (ry + rh));
  const clampH = Math.min(rh, texInfo.height - topY);

  const cropped = new Uint8Array(clampW * clampH * 4);
  for (let y = 0; y < clampH; y++) {
    const srcStart = ((topY + y) * texInfo.width + clampX) * 4;
    cropped.set(sheetRgba.subarray(srcStart, srcStart + clampW * 4), y * clampW * 4);
  }

  let finalW = clampW;
  let finalH = clampH;
  let finalRgba = cropped;

  if (packingRotation === 1 || packingRotation === 2 || packingRotation === 3) {
    // 1=FlipH, 2=FlipV, 3=Rotate180
    const tmp = new Uint8Array(finalW * finalH * 4);
    for (let y = 0; y < finalH; y++) {
      for (let x = 0; x < finalW; x++) {
        const sx = packingRotation === 1 || packingRotation === 3 ? finalW - 1 - x : x;
        const sy = packingRotation === 2 || packingRotation === 3 ? finalH - 1 - y : y;
        const di = (y * finalW + x) * 4;
        const si = (sy * finalW + sx) * 4;
        tmp[di] = finalRgba[si];
        tmp[di + 1] = finalRgba[si + 1];
        tmp[di + 2] = finalRgba[si + 2];
        tmp[di + 3] = finalRgba[si + 3];
      }
    }
    finalRgba = tmp;
  } else if (packingRotation === 4) {
    // Rotate90 CCW (per AssetStudio Rotate(270))
    finalW = clampH;
    finalH = clampW;
    const tmp = new Uint8Array(finalW * finalH * 4);
    for (let y = 0; y < clampH; y++) {
      for (let x = 0; x < clampW; x++) {
        const dx = y;
        const dy = clampW - 1 - x;
        const si = (y * clampW + x) * 4;
        const di = (dy * finalW + dx) * 4;
        tmp[di] = finalRgba[si];
        tmp[di + 1] = finalRgba[si + 1];
        tmp[di + 2] = finalRgba[si + 2];
        tmp[di + 3] = finalRgba[si + 3];
      }
    }
    finalRgba = tmp;
  }

  return {
    name,
    width: finalW,
    height: finalH,
    rgba: finalRgba,
    sourceTextureName: texInfo.name,
    sourceFileId: texFileId,
    sourcePathId: texPathId,
    rect: { x: clampX, y: ry, width: finalW, height: finalH },
    pixelsToUnits,
    packingRotation,
  };
}

function getArrayEntries(node: AssetValueNode | undefined): AssetValueNode[] {
  if (!node) return [];
  const arr = node.children?.[0];
  return arr?.isArray ? arr.children : node.children;
}

export function extractMaterialInfo(node: AssetValueNode): MaterialInfo {
  const name = String(getChildField(node, "m_Name")?.value ?? "Material");
  const shaderPtr = getChildField(node, "m_Shader");
  const shaderFileId = Number(getChildField(shaderPtr!, "m_FileID")?.value ?? 0);
  const shaderPathId = String(getChildField(shaderPtr!, "m_PathID")?.value ?? "0");
  const customRenderQueue = Number(getChildField(node, "m_CustomRenderQueue")?.value ?? -1);

  const kwStr = String(getChildField(node, "m_ShaderKeywords")?.value ?? "");
  const validKw = getArrayEntries(getChildField(node, "m_ValidKeywords")).map((c) => String(c.value ?? ""));
  const keywords = [...(kwStr ? kwStr.split(/\s+/).filter(Boolean) : []), ...validKw];

  const props = getChildField(node, "m_SavedProperties");

  const texEnvs = getArrayEntries(getChildField(props!, "m_TexEnvs")).map((pair) => {
    const k = String(getChildField(pair, "first")?.value ?? pair.children[0]?.value ?? "");
    const val = getChildField(pair, "second") ?? pair.children[1];
    const tex = getChildField(val!, "m_Texture");
    const sc = getChildField(val!, "m_Scale");
    const off = getChildField(val!, "m_Offset");
    return {
      name: k,
      fileId: Number(getChildField(tex!, "m_FileID")?.value ?? 0),
      pathId: String(getChildField(tex!, "m_PathID")?.value ?? "0"),
      scale: [
        Number(getChildField(sc!, "x")?.value ?? 1),
        Number(getChildField(sc!, "y")?.value ?? 1),
      ] as [number, number],
      offset: [
        Number(getChildField(off!, "x")?.value ?? 0),
        Number(getChildField(off!, "y")?.value ?? 0),
      ] as [number, number],
    };
  });

  const floats = getArrayEntries(getChildField(props!, "m_Floats")).map((pair) => ({
    name: String(getChildField(pair, "first")?.value ?? pair.children[0]?.value ?? ""),
    value: Number(getChildField(pair, "second")?.value ?? pair.children[1]?.value ?? 0),
  }));

  const ints = getArrayEntries(getChildField(props!, "m_Ints")).map((pair) => ({
    name: String(getChildField(pair, "first")?.value ?? pair.children[0]?.value ?? ""),
    value: Number(getChildField(pair, "second")?.value ?? pair.children[1]?.value ?? 0),
  }));

  const colors = getArrayEntries(getChildField(props!, "m_Colors")).map((pair) => {
    const col = getChildField(pair, "second") ?? pair.children[1];
    return {
      name: String(getChildField(pair, "first")?.value ?? pair.children[0]?.value ?? ""),
      rgba: [
        Number(getChildField(col!, "r")?.value ?? 1),
        Number(getChildField(col!, "g")?.value ?? 1),
        Number(getChildField(col!, "b")?.value ?? 1),
        Number(getChildField(col!, "a")?.value ?? 1),
      ] as [number, number, number, number],
    };
  });

  return {
    name,
    shaderFileId,
    shaderPathId,
    customRenderQueue,
    keywords,
    texEnvs,
    floats,
    ints,
    colors,
  };
}

export function extractShaderInfo(node: AssetValueNode): ShaderInfo {
  const parsed = getChildField(node, "m_ParsedForm");
  const name = String(
    getChildField(parsed!, "m_Name")?.value ??
      getChildField(node, "m_Name")?.value ??
      "Shader"
  );
  const fallbackName = String(getChildField(parsed!, "m_FallbackName")?.value ?? "");
  const customEditorName = String(getChildField(parsed!, "m_CustomEditorName")?.value ?? "");

  const scriptField = getChildField(node, "m_Script");
  let legacyScript = "";
  if (scriptField?.bytes?.length) {
    legacyScript = new TextDecoder("utf-8", { fatal: false }).decode(scriptField.bytes);
  } else if (typeof scriptField?.value === "string") {
    legacyScript = scriptField.value;
  }

  const propEntries = getArrayEntries(getChildField(getChildField(parsed!, "m_PropInfo")!, "m_Props"));
  const properties = propEntries.map((p) => {
    const pName = String(getChildField(p, "m_Name")?.value ?? "");
    const desc = String(getChildField(p, "m_Description")?.value ?? "");
    const type = Number(getChildField(p, "m_Type")?.value ?? 0);
    const defTex = getChildField(p, "m_DefTexture");
    const defName = String(getChildField(defTex!, "m_DefaultName")?.value ?? "white");
    const d0 = Number(getChildField(p, "m_DefValue[0]")?.value ?? 0);
    const d1 = Number(getChildField(p, "m_DefValue[1]")?.value ?? 0);
    const d2 = Number(getChildField(p, "m_DefValue[2]")?.value ?? 0);
    const d3 = Number(getChildField(p, "m_DefValue[3]")?.value ?? 0);

    let defaultVal = `${d0}`;
    if (type === 0 || type === 1) defaultVal = `(${d0}, ${d1}, ${d2}, ${d3})`;
    else if (type === 2) defaultVal = `${d0}`;
    else if (type === 3) defaultVal = `Range(${d1}, ${d2}) = ${d0}`;
    else if (type === 4) defaultVal = `"${defName}" {}`;

    return { name: pName, description: desc, type, defaultVal };
  });

  const subShaders = getArrayEntries(getChildField(parsed!, "m_SubShaders"));
  const passNames: string[] = [];
  for (const sub of subShaders) {
    for (const pass of getArrayEntries(getChildField(sub, "m_Passes"))) {
      const n = String(getChildField(pass, "m_Name")?.value ?? "");
      if (n) passNames.push(n);
    }
  }

  if (legacyScript.trim()) {
    return {
      name,
      fallbackName,
      customEditorName,
      properties,
      subShaderCount: subShaders.length,
      passNames,
      scriptText: legacyScript,
    };
  }

  const lines: string[] = [`Shader "${name}" {`, "  Properties {"];
  const typeNames: Record<number, string> = {
    0: "Color",
    1: "Vector",
    2: "Float",
    3: "Range",
    4: "2D",
  };
  for (const pr of properties) {
    const tLabel = pr.type === 3 ? `Range(${pr.defaultVal.match(/\(([^)]+)\)/)?.[1] ?? "0, 1"})` : (typeNames[pr.type] ?? "Float");
    const rhs = pr.type === 3 ? pr.defaultVal.split("=").pop()?.trim() ?? "0" : pr.defaultVal;
    lines.push(`    ${pr.name} ("${pr.description}", ${tLabel}) = ${rhs}`);
  }
  lines.push("  }");
  for (let i = 0; i < subShaders.length; i++) {
    lines.push(`  SubShader { // SubShader #${i}`);
    for (const p of passNames) lines.push(`    // Pass "${p}"`);
    lines.push("  }");
  }
  if (fallbackName) lines.push(`  Fallback "${fallbackName}"`);
  if (customEditorName) lines.push(`  CustomEditor "${customEditorName}"`);
  lines.push("}");

  return {
    name,
    fallbackName,
    customEditorName,
    properties,
    subShaderCount: subShaders.length,
    passNames,
    scriptText: lines.join("\n"),
  };
}
