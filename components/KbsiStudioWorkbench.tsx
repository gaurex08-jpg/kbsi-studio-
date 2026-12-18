"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FolderOpen,
  Upload,
  Download,
  FileArchive,
  Layers,
  Search,
  Filter,
  Plus,
  Trash2,
  Edit3,
  Eye,
  Cpu,
  Puzzle,
  Info,
  Save,
  Package,
  RefreshCw,
  ArrowUpDown,
  Image as ImageIcon,
  FileText,
  Music,
  Type as TypeIcon,
  Box,
  CloudUpload,
  Sparkles,
  CheckSquare,
  Square,
  X,
  Pencil,
  ChevronRight,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  AssetReplacer,
  AssetsFile,
  AssetsFileExternal,
  getTemplateForAsset,
  parseAssetsFile,
  readAssetValueTree,
  writeAssetsFile,
} from "@/lib/unity/assetsFile";
import {
  buildUnityBundle,
  BundleCompressionType,
  BundleEntry,
  detectFileType,
  mergeSplitBuffers,
  parseUnityBundle,
  UnityBundle,
} from "@/lib/unity/bundle";
import { getClassNameById } from "@/lib/unity/classIds";
import {
  EmipAffectedFile,
  EmipAssetReplacer,
  EmipPackage,
  emipReplacerToAssetReplacer,
  parseEmipPackage,
} from "@/lib/unity/emip";
import {
  dumpJsonAsset,
  dumpTextAsset,
  getRawAssetBytes,
  importJsonDump,
  importTextDump,
} from "@/lib/unity/importExport";
import { decodeTextureToRGBA, extractTextureInfo } from "@/lib/unity/plugins/textureCodec";
import { createSampleUnityBundle } from "@/lib/unity/sampleBundle";
import { loadTpkDatabase, TpkDatabase } from "@/lib/unity/tpk";
import {
  AssetRowItem,
  buildAssetRows,
  downloadBytes,
  downloadZip,
  saveBytesAs,
  formatBytes,
  sanitizeFilename,
  wildcardMatch,
} from "@/lib/unity/workspace";
import { TopNav, NavUser } from "./TopNav";
import { StudioOverviewGate } from "./StudioOverviewGate";
import {
  AudioClipPluginModal,
  FontPluginModal,
  MaterialPluginModal,
  MeshPluginModal,
  ShaderPluginModal,
  SpritePluginModal,
  TextAssetPluginModal,
  TexturePluginModal,
} from "./PluginModals";
import {
  AddAssetModal,
  AssetsFileInfoModal,
  CompressBundleModal,
  EditDataModal,
  EmipModal,
  FilterTypesModal,
  SceneHierarchyModal,
  SearchGoToModal,
  ViewDataModal,
} from "./InspectorModals";

type SortKey = "name" | "container" | "type" | "fileIndex" | "pathId" | "size" | "modified";

function AssetIcon({ classId }: { classId: number }) {
  if (classId === 28 || classId === 213)
    return <ImageIcon className="h-3.5 w-3.5 text-emerald-500" />;
  if (classId === 43) return <Box className="h-3.5 w-3.5 text-emerald-400" />;
  if (classId === 21 || classId === 48)
    return <Sparkles className="h-3.5 w-3.5 text-pink-400" />;
  if (classId === 49) return <FileText className="h-3.5 w-3.5 text-sky-400" />;
  if (classId === 83) return <Music className="h-3.5 w-3.5 text-amber-400" />;
  if (classId === 128) return <TypeIcon className="h-3.5 w-3.5 text-purple-400" />;
  if (classId === 1 || classId === 4 || classId === 224)
    return <Layers className="h-3.5 w-3.5 text-emerald-400" />;
  return <Box className="h-3.5 w-3.5 text-[var(--mut)]" />;
}

export function KbsiStudioWorkbench({
  user,
  announcement,
  requireLogin,
  maintenanceMode,
}: {
  user: NavUser | null;
  announcement?: string;
  requireLogin?: boolean;
  maintenanceMode?: boolean;
}) {
  const [tpk, setTpk] = useState<TpkDatabase | null>(null);
  const [bundle, setBundle] = useState<UnityBundle | null>(null);
  const [selectedBundleEntryId, setSelectedBundleEntryId] = useState<string>("");
  const [assetsFiles, setAssetsFiles] = useState<AssetsFile[]>([]);
  const [fromBundleEntryName, setFromBundleEntryName] = useState<string | null>(null);

  // Key: `${fileIndex}:${pathId}`
  const [replacersByFile, setReplacersByFile] = useState<
    Map<number, Map<string, AssetReplacer>>
  >(new Map());
  const [externalRes, setExternalRes] = useState<Map<string, Uint8Array>>(
    new Map()
  );

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [primaryKey, setPrimaryKey] = useState<string | null>(null);

  const [quickFilter, setQuickFilter] = useState("");
  const [hiddenClassIds, setHiddenClassIds] = useState<Set<number>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>("pathId");
  const [sortAsc, setSortAsc] = useState(true);

  const [lastSearch, setLastSearch] = useState<{
    pattern: string;
    caseSens: boolean;
    down: boolean;
    idx: number;
  } | null>(null);

  const [toast, setToast] = useState<{ msg: string; kind?: "ok" | "err" } | null>(
    null
  );
  const [dragOver, setDragOver] = useState(false);

  // Active modals
  const [modal, setModal] = useState<
    | null
    | { type: "viewData"; item: AssetRowItem }
    | { type: "editData"; item: AssetRowItem }
    | { type: "scene"; initialGoPathId?: bigint }
    | { type: "fileInfo"; tab: "general" | "typetree" | "deps" | "scripts" }
    | { type: "addAsset" }
    | { type: "filterTypes" }
    | { type: "search" }
    | { type: "goto" }
    | { type: "compress" }
    | { type: "emipCreate" }
    | { type: "emipLoad" }
    | { type: "pluginTexture"; selection: AssetRowItem[] }
    | { type: "pluginText"; item: AssetRowItem }
    | { type: "pluginAudio"; item: AssetRowItem }
    | { type: "pluginFont"; item: AssetRowItem }
    | { type: "pluginMesh"; item: AssetRowItem }
    | { type: "pluginSprite"; item: AssetRowItem }
    | { type: "pluginMaterial"; item: AssetRowItem }
    | { type: "pluginShader"; item: AssetRowItem }
    | { type: "cloudSave" }
  >(null);

  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(
    null
  );
  const [cloudTitle, setCloudTitle] = useState("");
  const [cloudPublic, setCloudPublic] = useState(false);
  const [busyMsg, setBusyMsg] = useState("");

  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const notify = useCallback((msg: string, kind: "ok" | "err" = "ok") => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    loadTpkDatabase()
      .then((db) => setTpk(db))
      .catch(() => notify("Could not load classdata.tpk", "err"));
  }, [notify]);

  const modifiedKeys = useMemo(() => {
    const s = new Set<string>();
    for (const [fi, map] of replacersByFile) {
      for (const [pid] of map) s.add(`${fi}:${pid}`);
    }
    return s;
  }, [replacersByFile]);

  const totalPendingReplacers = useMemo(() => {
    let count = 0;
    for (const [, m] of replacersByFile) count += m.size;
    return count;
  }, [replacersByFile]);

  const allRows = useMemo(
    () => buildAssetRows(assetsFiles, modifiedKeys, tpk),
    [assetsFiles, modifiedKeys, tpk]
  );

  const usedTypes = useMemo(() => {
    const map = new Map<number, { name: string; count: number }>();
    for (const r of allRows) {
      const existing = map.get(r.classId);
      if (existing) existing.count++;
      else map.set(r.classId, { name: r.type || getClassNameById(r.classId), count: 1 });
    }
    return Array.from(map.entries())
      .map(([classId, v]) => ({ classId, ...v }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allRows]);

  const visibleRows = useMemo(() => {
    const q = quickFilter.trim().toLowerCase();
    const filtered = allRows.filter((r) => {
      if (hiddenClassIds.has(r.classId)) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.type.toLowerCase().includes(q) ||
        r.container.toLowerCase().includes(q) ||
        r.pathIdStr.includes(q)
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.name.localeCompare(b.name);
          break;
        case "container":
          cmp = a.container.localeCompare(b.container);
          break;
        case "type":
          cmp = a.type.localeCompare(b.type);
          break;
        case "fileIndex":
          cmp = a.fileIndex - b.fileIndex;
          break;
        case "pathId":
          cmp = a.pathId < b.pathId ? -1 : a.pathId > b.pathId ? 1 : 0;
          break;
        case "size":
          cmp = a.size - b.size;
          break;
        case "modified":
          cmp = Number(a.modified) - Number(b.modified);
          break;
      }
      return sortAsc ? cmp : -cmp;
    });
    return sorted;
  }, [allRows, hiddenClassIds, quickFilter, sortKey, sortAsc]);

  const selectedRows = useMemo(
    () => visibleRows.filter((r) => selectedKeys.has(r.key)),
    [visibleRows, selectedKeys]
  );

  const primaryItem = useMemo(
    () =>
      allRows.find((r) => r.key === primaryKey) ??
      selectedRows[0] ??
      null,
    [allRows, primaryKey, selectedRows]
  );

  // Live Texture2D quick-preview in sidebar
  const [thumbReady, setThumbReady] = useState(false);
  useEffect(() => {
    setThumbReady(false);
    if (!primaryItem || primaryItem.classId !== 28) return;
    const canvas = thumbCanvasRef.current;
    if (!canvas) return;
    try {
      const af = assetsFiles[primaryItem.fileIndex];
      const tpl = getTemplateForAsset(af, primaryItem.info, tpk);
      if (!tpl) return;
      const node = readAssetValueTree(af, primaryItem.info, tpl, tpk);
      const info = extractTextureInfo(node, bundle?.entries, externalRes);
      if (!info.rawBytes || info.width <= 0 || info.height <= 0) return;
      const rgba = decodeTextureToRGBA(
        info.rawBytes,
        info.width,
        info.height,
        info.format
      );
      if (!rgba) return;
      canvas.width = info.width;
      canvas.height = info.height;
      canvas
        .getContext("2d")
        ?.putImageData(
          new ImageData(new Uint8ClampedArray(rgba), info.width, info.height),
          0,
          0
        );
      setThumbReady(true);
    } catch {
      setThumbReady(false);
    }
  }, [primaryItem, assetsFiles, bundle, externalRes, tpk]);

  // Open files (Bundle, Assets, Split0, EMIP, resS/resource)
  const handleOpenFiles = async (fileList: FileList | File[]) => {
    const filesArr = Array.from(fileList);
    if (filesArr.length === 0) return;
    setBusyMsg("Parsing Unity file(s)…");

    try {
      // Handle .split0+.split1+... merge automatically
      if (filesArr.some((f) => /\.split\d+$/i.test(f.name))) {
        const splitParts = await Promise.all(
          filesArr
            .filter((f) => /\.split\d+$/i.test(f.name))
            .map(async (f) => ({
              name: f.name,
              bytes: new Uint8Array(await f.arrayBuffer()),
            }))
        );
        const { mergedName, bytes } = await mergeSplitBuffers(splitParts);
        await loadSingleOrMultiBuffer([{ name: mergedName, bytes }]);
        setBusyMsg("");
        return;
      }

      const loaded = await Promise.all(
        filesArr.map(async (f) => ({
          name: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
        }))
      );
      await loadSingleOrMultiBuffer(loaded);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : "Failed to open file(s)", "err");
    } finally {
      setBusyMsg("");
    }
  };

  const loadSingleOrMultiBuffer = async (
    items: { name: string; bytes: Uint8Array }[]
  ) => {
    const first = items[0];
    const kind = detectFileType(first.bytes);

    if (kind === "emip") {
      const pkg = parseEmipPackage(first.bytes);
      if (assetsFiles.length === 0) {
        notify(`Loaded EMIP "${pkg.modName}" — open target .assets first, then apply via Mod Loader.`);
      } else {
        applyEmipPackage(pkg);
      }
      return;
    }

    if (kind === "bundle") {
      const parsed = parseUnityBundle(first.bytes, first.name);
      setBundle(parsed);
      setAssetsFiles([]);
      setReplacersByFile(new Map());
      setSelectedKeys(new Set());
      setPrimaryKey(null);
      setFromBundleEntryName(null);
      const firstSer = parsed.entries.find((e) => e.isSerialized) ?? parsed.entries[0];
      if (firstSer) setSelectedBundleEntryId(firstSer.id);
      notify(`Opened UnityFS Bundle "${parsed.fileName}" (${parsed.entries.length} entries, ${parsed.compressionType.toUpperCase()})`);
      return;
    }

    // Separate .resS / .resource sidecars from .assets files
    const nextRes = new Map(externalRes);
    const parsedAssets: AssetsFile[] = [];
    for (const item of items) {
      if (item.name.endsWith(".resS") || item.name.endsWith(".resource")) {
        nextRes.set(item.name, item.bytes);
        continue;
      }
      if (detectFileType(item.bytes) === "assets") {
        parsedAssets.push(parseAssetsFile(item.bytes, item.name, tpk));
      }
    }
    setExternalRes(nextRes);

    if (parsedAssets.length > 0) {
      setBundle(null);
      setAssetsFiles(parsedAssets);
      setReplacersByFile(new Map());
      setSelectedKeys(new Set());
      setPrimaryKey(null);
      setFromBundleEntryName(null);
      notify(`Loaded ${parsedAssets.length} AssetsFile(s)`);
    } else if (nextRes.size > externalRes.size) {
      notify("Attached streaming .resS / .resource file(s)");
    } else {
      notify("Unrecognized file format. Expected UnityFS bundle, .assets, .split0, or .emip.", "err");
    }
  };

  const openBundleEntryInfo = (entry: BundleEntry) => {
    try {
      const af = parseAssetsFile(entry.data, entry.name, tpk);
      setAssetsFiles([af]);
      setFromBundleEntryName(entry.name);
      setReplacersByFile(new Map());
      setSelectedKeys(new Set());
      setPrimaryKey(null);
      notify(`Opened "${entry.name}" (${af.metadata.assetInfos.length} assets)`);
    } catch (e: unknown) {
      notify(
        e instanceof Error
          ? e.message
          : "Selected entry is not a valid serialized AssetsFile",
        "err"
      );
    }
  };

  const applyAssetReplacement = useCallback(
    (
      fileIndex: number,
      pathId: bigint,
      classId: number,
      monoScriptIndex: number,
      data: Uint8Array
    ) => {
      const af = assetsFiles[fileIndex];
      if (!af) return;

      const rep: AssetReplacer = {
        kind: "replace",
        pathId,
        classId,
        monoScriptIndex,
        data,
      };

      const nextMap = new Map(replacersByFile);
      const fileMap = new Map(nextMap.get(fileIndex) ?? []);
      fileMap.set(pathId.toString(), rep);
      nextMap.set(fileIndex, fileMap);
      setReplacersByFile(nextMap);

      // Live-rebuild AssetsFile in memory so previews, dumps, and view data reflect edits immediately!
      const rebuiltBytes = writeAssetsFile(af, Array.from(fileMap.values()), tpk);
      const rebuiltAf = parseAssetsFile(rebuiltBytes, af.name, tpk);
      const nextFiles = [...assetsFiles];
      nextFiles[fileIndex] = rebuiltAf;
      setAssetsFiles(nextFiles);

      // Also sync back into bundle entry if opened from bundle
      if (bundle && fromBundleEntryName) {
        setBundle((prev) =>
          prev
            ? {
                ...prev,
                entries: prev.entries.map((e) =>
                  e.name === fromBundleEntryName
                    ? {
                        ...e,
                        data: rebuiltBytes,
                        decompressedSize: BigInt(rebuiltBytes.byteLength),
                        isModified: true,
                      }
                    : e
                ),
              }
            : prev
        );
      }

      notify(`Updated PathID ${pathId.toString()}`);
    },
    [assetsFiles, replacersByFile, tpk, bundle, fromBundleEntryName, notify]
  );

  const removeAssets = (items: AssetRowItem[]) => {
    const grouped = new Map<number, bigint[]>();
    for (const item of items) {
      const arr = grouped.get(item.fileIndex) ?? [];
      arr.push(item.pathId);
      grouped.set(item.fileIndex, arr);
    }

    const nextMap = new Map(replacersByFile);
    const nextFiles = [...assetsFiles];

    for (const [fi, pids] of grouped) {
      const fileMap = new Map(nextMap.get(fi) ?? []);
      for (const pid of pids) {
        fileMap.set(pid.toString(), { kind: "remove", pathId: pid });
      }
      nextMap.set(fi, fileMap);
      const rebuiltBytes = writeAssetsFile(
        nextFiles[fi],
        Array.from(fileMap.values()),
        tpk
      );
      nextFiles[fi] = parseAssetsFile(rebuiltBytes, nextFiles[fi].name, tpk);

      if (bundle && fromBundleEntryName) {
        setBundle((prev) =>
          prev
            ? {
                ...prev,
                entries: prev.entries.map((e) =>
                  e.name === fromBundleEntryName
                    ? {
                        ...e,
                        data: rebuiltBytes,
                        decompressedSize: BigInt(rebuiltBytes.byteLength),
                        isModified: true,
                      }
                    : e
                ),
              }
            : prev
        );
      }
    }

    setReplacersByFile(nextMap);
    setAssetsFiles(nextFiles);
    setSelectedKeys(new Set());
    setPrimaryKey(null);
    notify(`Removed ${items.length} asset(s)`);
  };

  const applyEmipPackage = (pkg: EmipPackage) => {
    let applied = 0;
    const nextMap = new Map(replacersByFile);
    const nextFiles = [...assetsFiles];

    for (const aff of pkg.affectedFiles) {
      if (aff.isBundle) continue;
      const targetIdx = nextFiles.findIndex(
        (f) => aff.path.endsWith(f.name) || f.name.endsWith(aff.path)
      );
      const fi = targetIdx !== -1 ? targetIdx : 0;
      if (!nextFiles[fi]) continue;
      const fileMap = new Map(nextMap.get(fi) ?? []);
      for (const r of aff.replacers) {
        if ("oldName" in r) continue;
        const ar = emipReplacerToAssetReplacer(r);
        fileMap.set(ar.pathId.toString(), ar);
        applied++;
      }
      nextMap.set(fi, fileMap);
      const rebuilt = writeAssetsFile(nextFiles[fi], Array.from(fileMap.values()), tpk);
      nextFiles[fi] = parseAssetsFile(rebuilt, nextFiles[fi].name, tpk);
    }

    setReplacersByFile(nextMap);
    setAssetsFiles(nextFiles);
    notify(`Applied EMIP "${pkg.modName}" (${applied} replacers)`);
  };

  const buildEmipFromWorkspace = (meta: {
    modName: string;
    modCreators: string;
    modDescription: string;
    basePath: string;
  }): EmipPackage => {
    const affectedFiles: EmipAffectedFile[] = [];
    for (const [fi, map] of replacersByFile) {
      if (map.size === 0) continue;
      const af = assetsFiles[fi];
      const replacers: EmipAssetReplacer[] = [];
      for (const [, rep] of map) {
        if (rep.kind === "remove") {
          replacers.push({
            replacerType: 0,
            fileId: fi,
            pathId: rep.pathId,
            classId: 0,
            monoScriptIndex: 0xffff,
            preloadDependencies: [],
          });
        } else {
          replacers.push({
            replacerType: 2,
            fileId: fi,
            pathId: rep.pathId,
            classId: rep.classId,
            monoScriptIndex: rep.monoScriptIndex,
            preloadDependencies: [],
            data: rep.data,
          });
        }
      }
      const prefix = meta.basePath ? meta.basePath.replace(/\/?$/, "/") : "";
      affectedFiles.push({
        isBundle: false,
        path: `${prefix}${af.name}`,
        replacers,
      });
    }
    return {
      magic: "EMIP",
      includesCldb: false,
      modName: meta.modName,
      modCreators: meta.modCreators,
      modDescription: meta.modDescription,
      affectedFiles,
    };
  };

  const isDirty =
    (bundle?.entries.some((e) => e.isModified || e.isNew) ?? false) ||
    (bundle?.removedOriginalNames.length ?? 0) > 0 ||
    Array.from(replacersByFile.values()).some((m) => m.size > 0);

  const saveModifiedAssetsFiles = async (usePicker = false) => {
    try {
      if (bundle) {
        setBusyMsg("Building bundle…");
        await new Promise((r) => setTimeout(r, 30));
        const bytes = buildUnityBundle(bundle, bundle.compressionType);
        // sanity check: the bundle we write must re-open cleanly
        parseUnityBundle(bytes, bundle.fileName);
        if (usePicker) {
          const r = await saveBytesAs(bytes, bundle.fileName);
          if (r === "cancelled") return;
        } else {
          downloadBytes(bytes, bundle.fileName);
        }
        notify(`Saved bundle "${bundle.fileName}" (${(bytes.byteLength / 1048576).toFixed(2)} MB)`);
        return;
      }
      for (const af of assetsFiles) {
        if (usePicker) {
          const r = await saveBytesAs(af.bytes, af.name);
          if (r === "cancelled") return;
        } else {
          downloadBytes(af.bytes, af.name);
        }
      }
      notify(`Saved ${assetsFiles.length} AssetsFile(s)`);
    } catch (e: unknown) {
      notify(e instanceof Error ? `Save failed: ${e.message}` : "Save failed", "err");
    } finally {
      setBusyMsg("");
    }
  };

  // Search helper
  const runSearch = useCallback(
    (pattern: string, caseSens: boolean, down: boolean, startIdx = 0) => {
      const total = visibleRows.length;
      if (total === 0) return;
      for (let step = 0; step < total; step++) {
        const i = down
          ? (startIdx + step) % total
          : (startIdx - step + total) % total;
        if (wildcardMatch(visibleRows[i].name, pattern, caseSens)) {
          const row = visibleRows[i];
          setSelectedKeys(new Set([row.key]));
          setPrimaryKey(row.key);
          setLastSearch({ pattern, caseSens, down, idx: i });
          notify(`Matched "${row.name}" (row ${i + 1})`);
          return;
        }
      }
      notify(`No assets matching "${pattern}"`, "err");
    },
    [visibleRows, notify]
  );

  // Keyboard shortcuts matching UABEA
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modal) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (bundle || assetsFiles.length > 0) void saveModifiedAssetsFiles(e.shiftKey);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        if (assetsFiles.length > 0) {
          e.preventDefault();
          setModal({ type: "search" });
        }
      } else if (e.key === "F3" && lastSearch) {
        e.preventDefault();
        runSearch(
          lastSearch.pattern,
          lastSearch.caseSens,
          lastSearch.down,
          lastSearch.down ? lastSearch.idx + 1 : lastSearch.idx - 1
        );
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
        if (assetsFiles.length > 0) {
          e.preventDefault();
          setModal({ type: "goto" });
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "e") {
        if (assetsFiles.length > 0) {
          e.preventDefault();
          setModal({ type: "filterTypes" });
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        if (assetsFiles.length > 0) {
          e.preventDefault();
          setModal({ type: "addAsset" });
        }
      } else if (e.key === "F4" && assetsFiles.length > 0) {
        e.preventDefault();
        setModal({ type: "fileInfo", tab: "general" });
      } else if (e.key === "F8" && assetsFiles.length > 0) {
        e.preventDefault();
        setModal({ type: "scene" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal, assetsFiles, bundle, replacersByFile, lastSearch, runSearch]);

  // Raw & Dump I/O
  const handleExportRaw = async () => {
    const items = selectedRows.length > 0 ? selectedRows : primaryItem ? [primaryItem] : [];
    if (items.length === 0) return;
    if (items.length === 1) {
      const it = items[0];
      const raw = getRawAssetBytes(assetsFiles[it.fileIndex], it.info);
      downloadBytes(raw, `${sanitizeFilename(it.name)}-${it.fileName}-${it.pathIdStr}.dat`);
    } else {
      await downloadZip(
        items.map((it) => ({
          path: `${sanitizeFilename(it.name)}-${it.fileName}-${it.pathIdStr}.dat`,
          data: getRawAssetBytes(assetsFiles[it.fileIndex], it.info),
        })),
        "kbsi-raw-assets.zip"
      );
    }
  };

  const handleExportDump = async (ext: "txt" | "json") => {
    const items = selectedRows.length > 0 ? selectedRows : primaryItem ? [primaryItem] : [];
    if (items.length === 0) return;

    const buildStr = (it: AssetRowItem) => {
      const af = assetsFiles[it.fileIndex];
      const tpl = getTemplateForAsset(af, it.info, tpk);
      if (!tpl) return "Asset failed to deserialize (no TypeTree/TPK).";
      const root = readAssetValueTree(af, it.info, tpl, tpk);
      return ext === "json" ? dumpJsonAsset(root) : dumpTextAsset(root);
    };

    if (items.length === 1) {
      const it = items[0];
      downloadBytes(
        new TextEncoder().encode(buildStr(it)),
        `${sanitizeFilename(it.name)}-${it.fileName}-${it.pathIdStr}.${ext}`
      );
    } else {
      await downloadZip(
        items.map((it) => ({
          path: `${sanitizeFilename(it.name)}-${it.fileName}-${it.pathIdStr}.${ext}`,
          data: buildStr(it),
        })),
        `kbsi-dumps-${ext}.zip`
      );
    }
  };

  const handleImportRaw = async (file: File) => {
    if (!primaryItem) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    applyAssetReplacement(
      primaryItem.fileIndex,
      primaryItem.pathId,
      primaryItem.classId,
      primaryItem.scriptTypeIndex,
      bytes
    );
  };

  const handleImportDump = async (file: File) => {
    if (!primaryItem) return;
    try {
      const txt = await file.text();
      const af = assetsFiles[primaryItem.fileIndex];
      let compiled: Uint8Array;
      if (file.name.toLowerCase().endsWith(".json")) {
        const tpl = getTemplateForAsset(af, primaryItem.info, tpk);
        if (!tpl) throw new Error("Template required for JSON import.");
        compiled = importJsonDump(txt, tpl, af.header.endianness);
      } else {
        compiled = importTextDump(txt, af.header.endianness);
      }
      applyAssetReplacement(
        primaryItem.fileIndex,
        primaryItem.pathId,
        primaryItem.classId,
        primaryItem.scriptTypeIndex,
        compiled
      );
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : "Dump import failed", "err");
    }
  };

  const handleOpenPlugin = () => {
    const items = selectedRows.length > 0 ? selectedRows : primaryItem ? [primaryItem] : [];
    if (items.length === 0) return;

    const allTex = items.every((i) => i.classId === 28);
    if (allTex) {
      setModal({ type: "pluginTexture", selection: items });
      return;
    }
    if (items.length === 1) {
      const it = items[0];
      if (it.classId === 49) {
        setModal({ type: "pluginText", item: it });
        return;
      }
      if (it.classId === 83) {
        setModal({ type: "pluginAudio", item: it });
        return;
      }
      if (it.classId === 128) {
        setModal({ type: "pluginFont", item: it });
        return;
      }
      if (it.classId === 43) {
        setModal({ type: "pluginMesh", item: it });
        return;
      }
      if (it.classId === 213) {
        setModal({ type: "pluginSprite", item: it });
        return;
      }
      if (it.classId === 21) {
        setModal({ type: "pluginMaterial", item: it });
        return;
      }
      if (it.classId === 48) {
        setModal({ type: "pluginShader", item: it });
        return;
      }
    }
    notify("Plugins support Texture2D, Mesh (.obj), Sprite, Material, Shader, AudioClip, TextAsset, and Font.", "err");
  };

  const handleSaveCloudSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const supabase = createClient();
    const manifest = {
      files: assetsFiles.map((f) => ({
        name: f.name,
        unityVersion: f.metadata.unityVersion,
        assetCount: f.metadata.assetInfos.length,
      })),
      modifiedCount: totalPendingReplacers,
      bundleName: bundle?.fileName ?? null,
    };
    const { error } = await supabase.from("saved_projects").insert({
      user_id: user.id,
      title: cloudTitle.trim() || bundle?.fileName || assetsFiles[0]?.name || "Untitled Workspace",
      bundle_name: bundle?.fileName ?? assetsFiles[0]?.name ?? "",
      unity_version: assetsFiles[0]?.metadata.unityVersion ?? bundle?.engineVersion ?? "",
      asset_count: allRows.length,
      manifest,
      is_public: cloudPublic,
    });
    if (error) {
      notify(error.message, "err");
    } else {
      await supabase.from("activity_logs").insert({
        user_id: user.id,
        actor_email: user.email,
        action: "save_project_snapshot",
        target: cloudTitle || bundle?.fileName || "workspace",
      });
      notify("Saved workspace snapshot to Cloud Vault!");
      setModal(null);
    }
  };

  const activeBundleEntry = bundle?.entries.find((e) => e.id === selectedBundleEntryId) ?? null;

  if (maintenanceMode && user?.role !== "admin") {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <TopNav user={user} active="studio" tpkReady={Boolean(tpk)} announcement={announcement} />
        <main className="mx-auto max-w-lg px-6 py-24 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500">
            <Cpu className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold">Maintenance in Progress</h1>
          <p className="mt-2 text-sm text-[var(--mut)]">
            KBSI STUDIO MAX is temporarily in maintenance mode. Administrators can sign in via the Login Portal.
          </p>
        </main>
      </div>
    );
  }

  if (!user) {
    return <StudioOverviewGate announcement={announcement} />;
  }

  return (
    <div
      className="min-h-screen bg-[var(--bg)] text-[var(--fg)]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) handleOpenFiles(e.dataTransfer.files);
      }}
    >
      <TopNav user={user} active="studio" tpkReady={Boolean(tpk)} announcement={announcement} />

      {toast && (
        <div
          className={`fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
            toast.kind === "err"
              ? "border-red-500/40 bg-red-500/15 text-red-400"
              : "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{toast.msg}</span>
        </div>
      )}

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-emerald-500/10 backdrop-blur-xs">
          <div className="rounded-3xl border-2 border-dashed border-emerald-500 bg-[var(--card)] px-10 py-8 text-center shadow-2xl">
            <Upload className="mx-auto h-10 w-10 text-emerald-500" />
            <p className="mt-2 text-base font-semibold">Drop Unity Bundle, .assets, .split0, or .emip</p>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6">
        {/* Global Top Action Ribbon */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="btn-primary flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs">
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Open Bundle / Assets</span>
              <input
                type="file"
                multiple
                hidden
                onChange={(e) => e.target.files && handleOpenFiles(e.target.files)}
              />
            </label>

            <button
              type="button"
              onClick={() => setModal({ type: "emipLoad" })}
              className="btn-surface flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
            >
              <Package className="h-3.5 w-3.5 text-emerald-500" />
              <span>Load .emip</span>
            </button>

            <label className="btn-surface flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs">
              <Upload className="h-3.5 w-3.5 text-emerald-500" />
              <span>Attach .resS / .resource</span>
              <input
                type="file"
                multiple
                hidden
                onChange={(e) => e.target.files && handleOpenFiles(e.target.files)}
              />
            </label>

            {(bundle || assetsFiles.length > 0) && (
              <>
                <button
                  type="button"
                  onClick={() => void saveModifiedAssetsFiles(false)}
                  title="Save modified file (Ctrl+S)"
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-black shadow-lg shadow-emerald-500/30 transition hover:bg-emerald-400 active:scale-95"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{bundle ? "Save Bundle" : "Save .assets"}</span>
                  {isDirty && <span className="h-2 w-2 animate-pulse rounded-full bg-black/70" title="Unsaved changes" />}
                </button>

                <button
                  type="button"
                  onClick={() => void saveModifiedAssetsFiles(true)}
                  title="Save As… (Ctrl+Shift+S)"
                  className="btn-surface flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
                >
                  <Save className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Save As</span>
                </button>

                {bundle && (
                  <button
                    type="button"
                    onClick={() => setModal({ type: "compress" })}
                    className="btn-surface flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
                  >
                    <FileArchive className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Compress (LZ4/LZMA)</span>
                  </button>
                )}

                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setCloudTitle(bundle?.fileName || assetsFiles[0]?.name || "");
                      setModal({ type: "cloudSave" });
                    }}
                    className="btn-surface flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
                  >
                    <CloudUpload className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Save Cloud Snapshot</span>
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {busyMsg && (
              <span className="flex items-center gap-1.5 text-xs text-emerald-500">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                {busyMsg}
              </span>
            )}
            {(bundle || assetsFiles.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setBundle(null);
                  setAssetsFiles([]);
                  setReplacersByFile(new Map());
                  setSelectedKeys(new Set());
                  setPrimaryKey(null);
                  setFromBundleEntryName(null);
                }}
                className="btn-surface flex items-center gap-1 rounded-xl px-3 py-2 text-xs text-[var(--mut)] hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" />
                Close All
              </button>
            )}
          </div>
        </section>

        {/* Empty Landing Hero */}
        {!bundle && assetsFiles.length === 0 && (
          <section className="relative overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--card)] p-8 sm:p-14">
            <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl" />
            <div className="mx-auto max-w-2xl text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-emerald-500">
                <Cpu className="h-3.5 w-3.5" />
                UNITY ASSET BUNDLE &amp; MOD STUDIO
              </span>
              <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-5xl">
                KBSI STUDIO <span className="text-emerald-500">MAX</span>
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[var(--mut)] sm:text-base">
                Open <span className="font-semibold text-[var(--fg)]">.unity3d / .bundle</span>,{" "}
                <span className="font-semibold text-[var(--fg)]">.assets</span>,{" "}
                <span className="font-semibold text-[var(--fg)]">.split0</span>, or{" "}
                <span className="font-semibold text-[var(--fg)]">.emip</span> packages directly in your browser.
                Inspect TypeTrees, edit textures, audio, fonts, and scenes, then recompress with LZ4 or LZMA.
              </p>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <label className="btn-primary flex cursor-pointer items-center gap-2 rounded-full px-6 py-3 text-sm">
                  <Upload className="h-4 w-4" />
                  Select or Drop Unity Files
                  <input
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => e.target.files && handleOpenFiles(e.target.files)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const bytes = createSampleUnityBundle();
                    loadSingleOrMultiBuffer([
                      { name: "kbsi_sample_mod.unity3d", bytes },
                    ]);
                  }}
                  className="btn-surface flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                >
                  <Sparkles className="h-4 w-4 text-emerald-500" />
                  Load Sample Bundle
                </button>
              </div>

              <div className="mt-10 grid gap-3 text-left sm:grid-cols-4">
                {[
                  ["UnityFS Codec", "LZ4, LZ4HC & LZMA unpack & recompress"],
                  ["Texture2D Studio", "RGBA, DXT1/5, ETC2 decode + PNG/TGA I/O"],
                  ["Scene & TypeTree", "Transform hierarchy, PPtr jump, TPK 398 classes"],
                  ["EMIP Mod Maker", "Build & apply .emip installer packages"],
                ].map(([title, desc]) => (
                  <div
                    key={title}
                    className="rounded-2xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3.5"
                  >
                    <div className="text-xs font-semibold text-emerald-500">{title}</div>
                    <div className="mt-1 text-[11px] leading-snug text-[var(--mut)]">{desc}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Bundle Manager Panel (UABEA MainWindow) */}
        {bundle && (
          <section className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <FileArchive className="h-4 w-4 text-emerald-500" />
                  <h2 className="text-sm font-bold">{bundle.fileName}</h2>
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-500">
                    {bundle.signature} v{bundle.version} · {bundle.compressionType}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--mut)]">
                  Engine: {bundle.engineVersion} · {bundle.entries.length} archived file(s)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!activeBundleEntry || !activeBundleEntry.isSerialized}
                  onClick={() => activeBundleEntry && openBundleEntryInfo(activeBundleEntry)}
                  className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs"
                >
                  <Info className="h-3.5 w-3.5" />
                  Info (Inspect Assets)
                </button>
                <button
                  type="button"
                  disabled={!activeBundleEntry}
                  onClick={() =>
                    activeBundleEntry &&
                    downloadBytes(activeBundleEntry.data, activeBundleEntry.name)
                  }
                  className="btn-surface flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadZip(
                      bundle.entries.map((e) => ({ path: e.name, data: e.data })),
                      `${bundle.fileName}-extracted.zip`
                    )
                  }
                  className="btn-surface flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-500" />
                  Export All (.zip)
                </button>
                <label className="btn-surface flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs">
                  <Upload className="h-3.5 w-3.5" />
                  Import
                  <input
                    type="file"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const data = new Uint8Array(await f.arrayBuffer());
                      const isSer = detectFileType(data) === "assets";
                      setBundle((prev) => {
                        if (!prev) return prev;
                        const exists = prev.entries.some((x) => x.name === f.name);
                        const entries = exists
                          ? prev.entries.map((x) =>
                              x.name === f.name
                                ? {
                                    ...x,
                                    data,
                                    decompressedSize: BigInt(data.byteLength),
                                    isSerialized: isSer,
                                    isModified: true,
                                  }
                                : x
                            )
                          : [
                              ...prev.entries,
                              {
                                id: `${Date.now()}-${f.name}`,
                                name: f.name,
                                originalName: f.name,
                                offset: 0n,
                                decompressedSize: BigInt(data.byteLength),
                                flags: isSer ? 0x04 : 0,
                                isSerialized: isSer,
                                isModified: true,
                                isNew: true,
                                data,
                              },
                            ];
                        return { ...prev, entries };
                      });
                      notify(`Imported "${f.name}" into bundle`);
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={!activeBundleEntry}
                  onClick={() =>
                    activeBundleEntry &&
                    setRenameTarget({ id: activeBundleEntry.id, name: activeBundleEntry.name })
                  }
                  className="btn-surface flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Rename
                </button>
                <button
                  type="button"
                  disabled={!activeBundleEntry}
                  onClick={() => {
                    if (!activeBundleEntry) return;
                    setBundle((prev) =>
                      prev
                        ? {
                            ...prev,
                            entries: prev.entries.filter(
                              (e) => e.id !== activeBundleEntry.id
                            ),
                            removedOriginalNames: [
                              ...prev.removedOriginalNames,
                              activeBundleEntry.originalName,
                            ],
                          }
                        : prev
                    );
                    setSelectedBundleEntryId("");
                  }}
                  className="btn-surface flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>
            </div>

            {renameTarget && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setBundle((prev) =>
                    prev
                      ? {
                          ...prev,
                          entries: prev.entries.map((x) =>
                            x.id === renameTarget.id
                              ? { ...x, name: renameTarget.name, isModified: true }
                              : x
                          ),
                        }
                      : prev
                  );
                  setRenameTarget(null);
                }}
                className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-xs"
              >
                <span className="text-[var(--mut)]">New entry name:</span>
                <input
                  autoFocus
                  value={renameTarget.name}
                  onChange={(e) =>
                    setRenameTarget({ ...renameTarget, name: e.target.value })
                  }
                  className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-xs"
                />
                <button type="submit" className="btn-primary rounded-lg px-3 py-1">
                  Apply
                </button>
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="btn-surface rounded-lg px-3 py-1"
                >
                  Cancel
                </button>
              </form>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              {bundle.entries.map((entry) => {
                const active = entry.id === selectedBundleEntryId;
                const badge = entry.isSerialized
                  ? "ASSETS"
                  : entry.name.endsWith(".resS")
                    ? "RESS"
                    : entry.name.endsWith(".resource")
                      ? "RES"
                      : "DATA";
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedBundleEntryId(entry.id)}
                    onDoubleClick={() => entry.isSerialized && openBundleEntryInfo(entry)}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                      active
                        ? "border-emerald-500 bg-emerald-500/12 text-[var(--fg)]"
                        : "border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--mut)] hover:border-[var(--line-strong)]"
                    }`}
                  >
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-500">
                      {badge}
                    </span>
                    <span className="font-medium text-[var(--fg)]">
                      {entry.name}
                      {entry.isModified ? "*" : ""}
                    </span>
                    <span className="font-mono-apple text-[10px] text-[var(--mut)]">
                      {formatBytes(entry.data.byteLength)}
                    </span>
                    {entry.isSerialized && (
                      <ChevronRight className="h-3.5 w-3.5 text-emerald-500" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Assets Info Studio (UABEA InfoWindow) */}
        {assetsFiles.length > 0 && (
          <section className="space-y-3">
            {/* InfoWindow Menu & Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mut)]" />
                  <input
                    placeholder="Quick filter name / type / PathID…"
                    value={quickFilter}
                    onChange={(e) => setQuickFilter(e.target.value)}
                    className="w-56 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] py-1.5 pr-3 pl-8 text-xs text-[var(--fg)] outline-none focus:border-emerald-500 sm:w-64"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setModal({ type: "search" })}
                  className="btn-surface rounded-xl px-3 py-1.5 text-xs"
                  title="Search by Name (Ctrl+F)"
                >
                  Search
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ type: "goto" })}
                  className="btn-surface rounded-xl px-3 py-1.5 text-xs"
                  title="Go To Asset (Ctrl+G)"
                >
                  Go To
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ type: "filterTypes" })}
                  className={`btn-surface flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs ${
                    hiddenClassIds.size > 0 ? "border-emerald-500 text-emerald-500" : ""
                  }`}
                >
                  <Filter className="h-3.5 w-3.5" />
                  Filter Types
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ type: "addAsset" })}
                  className="btn-surface flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5 text-emerald-500" />
                  Add Asset
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setModal({ type: "scene" })}
                  className="btn-surface flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs"
                >
                  <Layers className="h-3.5 w-3.5 text-emerald-500" />
                  Scene Hierarchy
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ type: "fileInfo", tab: "general" })}
                  className="btn-surface flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs"
                >
                  <Info className="h-3.5 w-3.5 text-emerald-500" />
                  File Info / Deps
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ type: "emipCreate" })}
                  className="btn-surface flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs"
                >
                  <Package className="h-3.5 w-3.5 text-emerald-500" />
                  Create .emip ({totalPendingReplacers})
                </button>
              </div>
            </div>

            {/* DataGrid + Inspector Split */}
            <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
              {/* Assets DataGrid */}
              <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)]">
                <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2 text-[11px] text-[var(--mut)]">
                  <span>
                    Showing <strong className="text-[var(--fg)]">{visibleRows.length}</strong> of{" "}
                    {allRows.length} assets
                    {selectedKeys.size > 0 && ` · ${selectedKeys.size} selected`}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedKeys.size === visibleRows.length) {
                          setSelectedKeys(new Set());
                        } else {
                          setSelectedKeys(new Set(visibleRows.map((r) => r.key)));
                        }
                      }}
                      className="text-emerald-500 hover:underline"
                    >
                      {selectedKeys.size === visibleRows.length && visibleRows.length > 0
                        ? "Deselect All"
                        : "Select All Visible"}
                    </button>
                  </div>
                </div>

                <div className="max-h-[62vh] overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-[var(--line)] bg-[var(--bg-elevated)] text-[11px] font-semibold text-[var(--mut)]">
                      <tr>
                        <th className="w-8 px-3 py-2.5" />
                        {(
                          [
                            ["name", "Name"],
                            ["container", "Container"],
                            ["type", "Type"],
                            ["fileIndex", "File"],
                            ["pathId", "Path ID"],
                            ["size", "Size"],
                            ["modified", "Mod"],
                          ] as [SortKey, string][]
                        ).map(([key, label]) => (
                          <th
                            key={key}
                            onClick={() => {
                              if (sortKey === key) setSortAsc(!sortAsc);
                              else {
                                setSortKey(key);
                                setSortAsc(true);
                              }
                            }}
                            className="cursor-pointer px-3 py-2.5 select-none hover:text-[var(--fg)]"
                          >
                            <span className="inline-flex items-center gap-1">
                              {label}
                              <ArrowUpDown className="h-3 w-3 opacity-50" />
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {visibleRows.map((row) => {
                        const checked = selectedKeys.has(row.key);
                        const isPrimary = primaryKey === row.key;
                        return (
                          <tr
                            key={row.key}
                            onClick={(e) => {
                              setPrimaryKey(row.key);
                              if (e.ctrlKey || e.metaKey) {
                                const next = new Set(selectedKeys);
                                if (next.has(row.key)) next.delete(row.key);
                                else next.add(row.key);
                                setSelectedKeys(next);
                              } else {
                                setSelectedKeys(new Set([row.key]));
                              }
                            }}
                            onDoubleClick={() => setModal({ type: "viewData", item: row })}
                            className={`cursor-pointer transition-colors ${
                              isPrimary
                                ? "bg-emerald-500/15"
                                : checked
                                  ? "bg-emerald-500/8"
                                  : "hover:bg-[var(--card-hover)]"
                            }`}
                          >
                            <td
                              className="px-3 py-2"
                              onClick={(e) => {
                                e.stopPropagation();
                                const next = new Set(selectedKeys);
                                if (next.has(row.key)) next.delete(row.key);
                                else next.add(row.key);
                                setSelectedKeys(next);
                                setPrimaryKey(row.key);
                              }}
                            >
                              {checked ? (
                                <CheckSquare className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Square className="h-3.5 w-3.5 text-[var(--mut)]" />
                              )}
                            </td>
                            <td className="max-w-[220px] truncate px-3 py-2 font-medium text-[var(--fg)]">
                              <span className="inline-flex items-center gap-2">
                                <AssetIcon classId={row.classId} />
                                <span className="truncate">{row.name}</span>
                              </span>
                            </td>
                            <td className="max-w-[180px] truncate px-3 py-2 text-[var(--mut)]">
                              {row.container}
                            </td>
                            <td className="px-3 py-2 text-[var(--mut)]">{row.type}</td>
                            <td className="font-mono-apple px-3 py-2 text-[var(--mut)]">
                              {row.fileIndex}
                            </td>
                            <td className="font-mono-apple px-3 py-2 text-[var(--fg)]">
                              {row.pathIdStr}
                            </td>
                            <td className="font-mono-apple px-3 py-2 text-[var(--mut)]">
                              {row.size}
                            </td>
                            <td className="px-3 py-2 font-bold text-emerald-500">
                              {row.modified ? "*" : ""}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right Inspector Sidebar (UABEA InfoWindow Right Panel) */}
              <aside className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4">
                <div className="space-y-2 text-xs">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--mut)]">
                      Name
                    </div>
                    <div className="mt-0.5 truncate rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-medium">
                      {primaryItem?.name ?? "—"}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--mut)]">
                        Path ID
                      </div>
                      <div className="font-mono-apple mt-0.5 truncate rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
                        {primaryItem?.pathIdStr ?? "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--mut)]">
                        File ID
                      </div>
                      <div className="font-mono-apple mt-0.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
                        {primaryItem ? primaryItem.fileIndex : "—"}
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--mut)]">
                      Type
                    </div>
                    <div className="font-mono-apple mt-0.5 truncate rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
                      {primaryItem
                        ? `0x${(primaryItem.classId >>> 0).toString(16).toUpperCase()} (${primaryItem.type})`
                        : "—"}
                    </div>
                  </div>
                </div>

                {/* Live Texture Thumbnail if Texture2D */}
                {primaryItem?.classId === 28 && (
                  <div className="checker-bg flex h-32 items-center justify-center overflow-hidden rounded-xl border border-[var(--line)] p-2">
                    <canvas
                      ref={thumbCanvasRef}
                      className={`max-h-full max-w-full rounded ${
                        thumbReady ? "block" : "hidden"
                      }`}
                    />
                    {!thumbReady && (
                      <span className="text-[11px] text-[var(--mut)]">
                        Click Plugins to inspect texture
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    disabled={!primaryItem}
                    onClick={() => primaryItem && setModal({ type: "viewData", item: primaryItem })}
                    className="btn-surface flex items-center justify-center gap-1.5 rounded-xl py-2"
                  >
                    <Eye className="h-3.5 w-3.5 text-emerald-500" />
                    View Data
                  </button>
                  <button
                    type="button"
                    disabled={!primaryItem}
                    onClick={() =>
                      primaryItem &&
                      setModal({
                        type: "scene",
                        initialGoPathId:
                          primaryItem.classId === 1 ? primaryItem.pathId : undefined,
                      })
                    }
                    className="btn-surface flex items-center justify-center gap-1.5 rounded-xl py-2"
                  >
                    <Layers className="h-3.5 w-3.5 text-emerald-500" />
                    View Scene
                  </button>

                  <label
                    className={`btn-surface flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 ${
                      !primaryItem ? "pointer-events-none opacity-40" : ""
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import Raw
                    <input
                      type="file"
                      hidden
                      onChange={(e) => e.target.files?.[0] && handleImportRaw(e.target.files[0])}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!primaryItem && selectedRows.length === 0}
                    onClick={handleExportRaw}
                    className="btn-surface flex items-center justify-center gap-1.5 rounded-xl py-2"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Raw
                  </button>

                  <label
                    className={`btn-surface flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 ${
                      !primaryItem ? "pointer-events-none opacity-40" : ""
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import Dump
                    <input
                      type="file"
                      accept=".txt,.json"
                      hidden
                      onChange={(e) => e.target.files?.[0] && handleImportDump(e.target.files[0])}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!primaryItem && selectedRows.length === 0}
                    onClick={() => handleExportDump("txt")}
                    className="btn-surface flex items-center justify-center gap-1.5 rounded-xl py-2"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export .txt
                  </button>

                  <button
                    type="button"
                    disabled={!primaryItem && selectedRows.length === 0}
                    onClick={() => handleExportDump("json")}
                    className="btn-surface flex items-center justify-center gap-1.5 rounded-xl py-2"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export .json
                  </button>
                  <button
                    type="button"
                    disabled={!primaryItem}
                    onClick={() => primaryItem && setModal({ type: "editData", item: primaryItem })}
                    className="btn-surface flex items-center justify-center gap-1.5 rounded-xl py-2"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-emerald-500" />
                    Edit Data
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!primaryItem && selectedRows.length === 0}
                  onClick={handleOpenPlugin}
                  className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs"
                >
                  <Puzzle className="h-4 w-4" />
                  Plugins (Texture / Mesh / Sprite / Audio / Font)
                </button>

                <button
                  type="button"
                  disabled={!primaryItem && selectedRows.length === 0}
                  onClick={() =>
                    removeAssets(selectedRows.length > 0 ? selectedRows : primaryItem ? [primaryItem] : [])
                  }
                  className="btn-surface flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs text-red-400 hover:border-red-500/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Selected
                </button>
              </aside>
            </div>
          </section>
        )}
      </main>

      {/* Modals */}
      {modal?.type === "viewData" && (
        <ViewDataModal
          item={modal.item}
          files={assetsFiles}
          tpk={tpk}
          onEdit={() => setModal({ type: "editData", item: modal.item })}
          onVisitPPtr={(curIdx, fid, pid) => {
            const targetIdx = fid === 0 ? curIdx : fid - 1;
            const targetKey = `${targetIdx}:${pid.toString()}`;
            const found = allRows.find((r) => r.key === targetKey);
            if (found) {
              setSelectedKeys(new Set([found.key]));
              setPrimaryKey(found.key);
              setModal({ type: "viewData", item: found });
            } else {
              notify(`Target asset (${targetIdx}/${pid.toString()}) is not loaded`, "err");
            }
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "editData" && (
        <EditDataModal
          item={modal.item}
          files={assetsFiles}
          tpk={tpk}
          onSaveBytes={(bytes) =>
            applyAssetReplacement(
              modal.item.fileIndex,
              modal.item.pathId,
              modal.item.classId,
              modal.item.scriptTypeIndex,
              bytes
            )
          }
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "scene" && (
        <SceneHierarchyModal
          files={assetsFiles}
          tpk={tpk}
          initialGoPathId={modal.initialGoPathId}
          onVisitPPtr={(curIdx, fid, pid) => {
            const targetIdx = fid === 0 ? curIdx : fid - 1;
            const found = allRows.find((r) => r.key === `${targetIdx}:${pid.toString()}`);
            if (found) {
              setSelectedKeys(new Set([found.key]));
              setPrimaryKey(found.key);
              setModal({ type: "viewData", item: found });
            }
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "fileInfo" && (
        <AssetsFileInfoModal
          files={assetsFiles}
          initialTab={modal.tab}
          tpk={tpk}
          onUpdateExternals={(fi, externals: AssetsFileExternal[]) => {
            const next = [...assetsFiles];
            const updated: AssetsFile = {
              ...next[fi],
              metadata: { ...next[fi].metadata, externals },
            };
            const bytes = writeAssetsFile(
              updated,
              Array.from(replacersByFile.get(fi)?.values() ?? []),
              tpk
            );
            next[fi] = parseAssetsFile(bytes, updated.name, tpk);
            setAssetsFiles(next);
            notify("Updated file dependencies");
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "addAsset" && (
        <AddAssetModal
          files={assetsFiles}
          tpk={tpk}
          onAdd={(fi, pid, cid, monoId, bytes) =>
            applyAssetReplacement(fi, pid, cid, monoId, bytes)
          }
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "filterTypes" && (
        <FilterTypesModal
          usedTypes={usedTypes}
          hiddenTypes={hiddenClassIds}
          onApply={setHiddenClassIds}
          onClose={() => setModal(null)}
        />
      )}

      {(modal?.type === "search" || modal?.type === "goto") && (
        <SearchGoToModal
          mode={modal.type}
          files={assetsFiles}
          onSearch={(pattern, cs, down) => runSearch(pattern, cs, down, 0)}
          onGoTo={(fi, pid) => {
            const key = `${fi}:${pid.toString()}`;
            const found = allRows.find((r) => r.key === key);
            if (found) {
              setSelectedKeys(new Set([found.key]));
              setPrimaryKey(found.key);
              notify(`Selected ${found.name}`);
            } else {
              notify(`Asset ${fi}/${pid.toString()} not found`, "err");
            }
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "compress" && bundle && (
        <CompressBundleModal
          onCompress={(comp, onProg) => {
            const out = buildUnityBundle(bundle, comp, onProg);
            downloadBytes(out, `${bundle.fileName.replace(/\.unity3d$/i, "")}_${comp}.unity3d`);
            notify(`Compressed bundle with ${comp.toUpperCase()}`);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {(modal?.type === "emipCreate" || modal?.type === "emipLoad") && (
        <EmipModal
          mode={modal.type === "emipCreate" ? "create" : "load"}
          files={assetsFiles}
          pendingReplacersCount={totalPendingReplacers}
          buildPackage={buildEmipFromWorkspace}
          onApplyEmip={applyEmipPackage}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginTexture" && (
        <TexturePluginModal
          selection={modal.selection}
          files={assetsFiles}
          bundleEntries={bundle?.entries}
          externalRes={externalRes}
          tpk={tpk}
          onReplaceAsset={applyAssetReplacement}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginText" && (
        <TextAssetPluginModal
          item={modal.item}
          files={assetsFiles}
          tpk={tpk}
          onReplaceAsset={applyAssetReplacement}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginAudio" && (
        <AudioClipPluginModal
          item={modal.item}
          files={assetsFiles}
          bundleEntries={bundle?.entries}
          externalRes={externalRes}
          tpk={tpk}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginFont" && (
        <FontPluginModal
          item={modal.item}
          files={assetsFiles}
          tpk={tpk}
          onReplaceAsset={applyAssetReplacement}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginMesh" && (
        <MeshPluginModal
          item={modal.item}
          files={assetsFiles}
          bundleEntries={bundle?.entries}
          externalRes={externalRes}
          tpk={tpk}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginSprite" && (
        <SpritePluginModal
          item={modal.item}
          files={assetsFiles}
          bundleEntries={bundle?.entries}
          externalRes={externalRes}
          tpk={tpk}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginMaterial" && (
        <MaterialPluginModal
          item={modal.item}
          files={assetsFiles}
          tpk={tpk}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "pluginShader" && (
        <ShaderPluginModal
          item={modal.item}
          files={assetsFiles}
          tpk={tpk}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "cloudSave" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveCloudSnapshot}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--line-strong)] bg-[var(--card)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Save Snapshot to Cloud Vault</h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="btn-surface flex h-7 w-7 items-center justify-center rounded-full"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <input
              placeholder="Project / Mod Title"
              value={cloudTitle}
              onChange={(e) => setCloudTitle(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={cloudPublic}
                onChange={(e) => setCloudPublic(e.target.checked)}
                className="accent-emerald-500"
              />
              Share manifest publicly in community gallery
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="btn-surface rounded-xl px-4 py-2 text-xs">
                Cancel
              </button>
              <button type="submit" className="btn-primary rounded-xl px-4 py-2 text-xs">
                Save Snapshot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
