import JSZip from "jszip";
import {
  AssetsFile,
  AssetFileInfo,
  getArrayItems,
  getChildField,
  getFastAssetDisplayName,
  getTemplateForAsset,
  readAssetValueTree,
} from "./assetsFile";
import { TpkDatabase } from "./tpk";

export interface AssetRowItem {
  key: string; // `${fileIndex}:${pathId}`
  fileIndex: number;
  fileName: string;
  pathId: bigint;
  pathIdStr: string;
  classId: number;
  typeIdOrIndex: number;
  scriptTypeIndex: number;
  name: string;
  container: string;
  type: string;
  size: number;
  modified: boolean;
  info: AssetFileInfo;
}

export interface SceneTreeNode {
  key: string;
  name: string;
  fileIndex: number;
  gameObjectPathId: bigint;
  transformPathId: bigint;
  components: { fileId: number; pathId: bigint; typeName: string }[];
  children: SceneTreeNode[];
}

export function buildContainerMap(
  files: AssetsFile[],
  tpk?: TpkDatabase | null
): Map<string, string> {
  const map = new Map<string, string>();
  for (let fi = 0; fi < files.length; fi++) {
    const af = files[fi];
    for (const info of af.metadata.assetInfos) {
      if (info.classId !== 142 && info.classId !== 147) continue;
      try {
        const tpl = getTemplateForAsset(af, info, tpk);
        if (!tpl) continue;
        const root = readAssetValueTree(af, info, tpl, tpk);
        const pairs = getArrayItems(root, "m_Container");
        for (const pair of pairs) {
          const path = String(getChildField(pair, "first")?.value ?? "");
          const sec = getChildField(pair, "second");
          const pptr = info.classId === 142 ? getChildField(sec, "asset") : sec;
          const fId = Number(getChildField(pptr, "m_FileID")?.value ?? 0);
          const pId = getChildField(pptr, "m_PathID")?.value;
          if (pId !== undefined && BigInt(pId) !== 0n && path) {
            // Map local fileId=0 or external dependency index
            const targetFileIdx = fId === 0 ? fi : fId - 1;
            map.set(`${targetFileIdx}:${BigInt(pId).toString()}`, path);
          }
        }
      } catch {
        // ignore container parse errors
      }
    }
  }
  return map;
}

export function buildAssetRows(
  files: AssetsFile[],
  modifiedKeys: Set<string>,
  tpk?: TpkDatabase | null
): AssetRowItem[] {
  const containers = buildContainerMap(files, tpk);
  const rows: AssetRowItem[] = [];

  for (let fi = 0; fi < files.length; fi++) {
    const af = files[fi];
    for (const info of af.metadata.assetInfos) {
      const pidStr = info.pathId.toString();
      const key = `${fi}:${pidStr}`;
      const { assetName, typeName } = getFastAssetDisplayName(af, info, tpk);
      rows.push({
        key,
        fileIndex: fi,
        fileName: af.name,
        pathId: info.pathId,
        pathIdStr: pidStr,
        classId: info.classId,
        typeIdOrIndex: info.typeIdOrIndex,
        scriptTypeIndex: info.scriptTypeIndex,
        name: assetName.slice(0, 120),
        container: containers.get(key) ?? "",
        type: typeName.slice(0, 100),
        size: info.byteSize,
        modified: modifiedKeys.has(key),
        info,
      });
    }
  }

  return rows;
}

export function buildSceneHierarchy(
  af: AssetsFile,
  fileIndex: number,
  tpk?: TpkDatabase | null
): SceneTreeNode[] {
  const transformNodes = new Map<
    string,
    {
      transformPid: bigint;
      goPid: bigint;
      fatherPid: bigint;
      childrenPids: bigint[];
    }
  >();

  const gameObjects = new Map<
    string,
    { name: string; components: { fileId: number; pathId: bigint; typeName: string }[] }
  >();

  const infoByPid = new Map<string, AssetFileInfo>();
  for (const info of af.metadata.assetInfos) {
    infoByPid.set(info.pathId.toString(), info);
  }

  for (const info of af.metadata.assetInfos) {
    if (info.classId === 1) {
      // GameObject
      try {
        const tpl = getTemplateForAsset(af, info, tpk);
        if (!tpl) continue;
        const root = readAssetValueTree(af, info, tpl, tpk);
        const name = String(getChildField(root, "m_Name")?.value ?? "GameObject");
        const compPairs = getArrayItems(root, "m_Component");
        const components: { fileId: number; pathId: bigint; typeName: string }[] = [];
        for (const pair of compPairs) {
          const ptr = getChildField(pair, "component") ?? pair.children[pair.children.length - 1];
          const fid = Number(getChildField(ptr, "m_FileID")?.value ?? 0);
          const pid = BigInt(
            (getChildField(ptr, "m_PathID")?.value as string | number | bigint) ?? 0
          );
          const targetInfo = fid === 0 ? infoByPid.get(pid.toString()) : undefined;
          const typeName = targetInfo
            ? getFastAssetDisplayName(af, targetInfo, tpk).typeName
            : "Component";
          components.push({ fileId: fid, pathId: pid, typeName });
        }
        gameObjects.set(info.pathId.toString(), { name, components });
      } catch {
        // ignore
      }
    } else if (info.classId === 4 || info.classId === 224) {
      // Transform or RectTransform
      try {
        const tpl = getTemplateForAsset(af, info, tpk);
        if (!tpl) continue;
        const root = readAssetValueTree(af, info, tpl, tpk);
        const goPtr = getChildField(root, "m_GameObject");
        const goPid = BigInt(
          (getChildField(goPtr, "m_PathID")?.value as string | number | bigint) ?? 0
        );
        const fatherPtr = getChildField(root, "m_Father");
        const fatherPid = BigInt(
          (getChildField(fatherPtr, "m_PathID")?.value as string | number | bigint) ?? 0
        );
        const childrenArr = getArrayItems(root, "m_Children");
        const childrenPids: bigint[] = [];
        for (const cp of childrenArr) {
          const cpid = BigInt(
            (getChildField(cp, "m_PathID")?.value as string | number | bigint) ?? 0
          );
          if (cpid !== 0n) childrenPids.push(cpid);
        }
        transformNodes.set(info.pathId.toString(), {
          transformPid: info.pathId,
          goPid,
          fatherPid,
          childrenPids,
        });
      } catch {
        // ignore
      }
    }
  }

  const visited = new Set<string>();
  const buildNode = (tPid: bigint): SceneTreeNode | null => {
    const key = tPid.toString();
    if (visited.has(key)) return null;
    visited.add(key);
    const t = transformNodes.get(key);
    if (!t) return null;
    const go = gameObjects.get(t.goPid.toString());
    const children: SceneTreeNode[] = [];
    for (const cpid of t.childrenPids) {
      const childNode = buildNode(cpid);
      if (childNode) children.push(childNode);
    }
    return {
      key: `${fileIndex}:${t.goPid.toString()}`,
      name: go?.name || `GameObject_${t.goPid.toString()}`,
      fileIndex,
      gameObjectPathId: t.goPid,
      transformPathId: t.transformPid,
      components: go?.components ?? [],
      children,
    };
  };

  const roots: SceneTreeNode[] = [];
  for (const [, t] of transformNodes) {
    if (t.fatherPid === 0n) {
      const node = buildNode(t.transformPid);
      if (node) roots.push(node);
    }
  }
  return roots;
}

export function wildcardMatch(
  text: string,
  pattern: string,
  caseSensitive: boolean
): boolean {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  const rx = new RegExp(`^${escaped}$`, caseSensitive ? "" : "i");
  return rx.test(text);
}

export function sanitizeFilename(name: string): string {
  return (name || "unnamed").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadBytes(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  downloadBlob(new Blob([copy.buffer]), filename);
}

export async function downloadZip(
  items: { path: string; data: Uint8Array | string }[],
  zipFilename: string
): Promise<void> {
  const zip = new JSZip();
  for (const item of items) {
    zip.file(item.path, item.data);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  downloadBlob(blob, zipFilename);
}

/** Save to disk: native "Save As" dialog when supported (Chromium), otherwise a normal download. */
export async function saveBytesAs(bytes: Uint8Array, filename: string): Promise<"picker" | "download" | "cancelled"> {
  const w = window as unknown as {
    showSaveFilePicker?: (o: unknown) => Promise<{ createWritable: () => Promise<{ write: (d: BlobPart) => Promise<void>; close: () => Promise<void> }> }>;
  };
  if (typeof w.showSaveFilePicker === "function") {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: filename });
      const ws = await handle.createWritable();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await ws.write(copy);
      await ws.close();
      return "picker";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
    }
  }
  downloadBytes(bytes, filename);
  return "download";
}
