"use client";

import { useEffect, useMemo, useState } from "react";
import {
  X,
  Copy,
  Check,
  Edit3,
  ChevronRight,
  ChevronDown,
  Layers,
  Info,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Search,
  Package,
  Archive,
  Upload,
  Download,
} from "lucide-react";
import {
  AssetsFile,
  AssetsFileExternal,
  AssetValueNode,
  buildDefaultValueTree,
  getTemplateForAsset,
  readAssetValueTree,
  writeAssetValueTree,
} from "@/lib/unity/assetsFile";
import { BUILD_TARGETS } from "@/lib/unity/classIds";
import { BundleCompressionType } from "@/lib/unity/bundle";
import {
  EmipPackage,
  parseEmipPackage,
  writeEmipPackage,
} from "@/lib/unity/emip";
import {
  dumpJsonAsset,
  dumpTextAsset,
  importJsonDump,
  importTextDump,
} from "@/lib/unity/importExport";
import { TpkDatabase } from "@/lib/unity/tpk";
import {
  AssetRowItem,
  buildSceneHierarchy,
  downloadBytes,
  formatBytes,
  SceneTreeNode,
} from "@/lib/unity/workspace";
import { AssetDataTree } from "./AssetDataTree";

function Dialog({
  title,
  subtitle,
  onClose,
  maxWidth = "max-w-4xl",
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div
        className={`flex max-h-[90vh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-[var(--line-strong)] bg-[var(--card)] shadow-2xl`}
      >
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-[var(--fg)]">{title}</h3>
            {subtitle && <p className="text-[11px] text-[var(--mut)]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-surface flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function ViewDataModal({
  item,
  files,
  tpk,
  onEdit,
  onVisitPPtr,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  tpk?: TpkDatabase | null;
  onEdit: () => void;
  onVisitPPtr: (fileIndex: number, fileId: number, pathId: bigint) => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const root = useMemo(() => {
    try {
      const af = files[item.fileIndex];
      const tpl = getTemplateForAsset(af, item.info, tpk);
      if (!tpl) return null;
      return readAssetValueTree(af, item.info, tpl, tpk);
    } catch {
      return null;
    }
  }, [item, files, tpk]);

  return (
    <Dialog
      title={`View Data — ${item.type} ${item.name}`}
      subtitle={`${item.fileName} / PathID ${item.pathIdStr} (${formatBytes(item.size)})`}
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onEdit}
              className="btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Data
            </button>
            {root && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(dumpJsonAsset(root));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="btn-surface flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied JSON" : "Copy JSON"}
              </button>
            )}
          </div>
        </div>

        <AssetDataTree
          root={root}
          onVisitPPtr={(fid, pid) => onVisitPPtr(item.fileIndex, fid, pid)}
        />
      </div>
    </Dialog>
  );
}

export function EditDataModal({
  item,
  files,
  tpk,
  onSaveBytes,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  tpk?: TpkDatabase | null;
  onSaveBytes: (bytes: Uint8Array) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"txt" | "json">("txt");
  const [text, setText] = useState("");
  const [jsonText, setJsonText] = useState("");
  const [err, setErr] = useState("");

  const af = files[item.fileIndex];
  const template = useMemo(
    () => getTemplateForAsset(af, item.info, tpk),
    [af, item, tpk]
  );

  useEffect(() => {
    try {
      if (!template) throw new Error("No TypeTree or TPK template available.");
      const root = readAssetValueTree(af, item.info, template, tpk);
      setText(dumpTextAsset(root));
      setJsonText(dumpJsonAsset(root));
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to deserialize asset");
    }
  }, [af, item, template, tpk]);

  const handleCompile = () => {
    setErr("");
    try {
      if (mode === "txt") {
        const compiled = importTextDump(text, af.header.endianness);
        onSaveBytes(compiled);
      } else {
        if (!template) throw new Error("Template required for JSON import.");
        const compiled = importJsonDump(jsonText, template, af.header.endianness);
        onSaveBytes(compiled);
      }
      onClose();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Compile error");
    }
  };

  return (
    <Dialog
      title={`Edit Data — ${item.type} ${item.name}`}
      subtitle={`${item.fileName} / PathID ${item.pathIdStr}`}
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("txt")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              mode === "txt"
                ? "bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30"
                : "text-[var(--mut)] hover:bg-[var(--card-hover)]"
            }`}
          >
            UABE Text Dump (.txt)
          </button>
          <button
            type="button"
            onClick={() => setMode("json")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              mode === "json"
                ? "bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30"
                : "text-[var(--mut)] hover:bg-[var(--card-hover)]"
            }`}
          >
            JSON Dump (.json)
          </button>
        </div>

        <textarea
          value={mode === "txt" ? text : jsonText}
          onChange={(e) =>
            mode === "txt" ? setText(e.target.value) : setJsonText(e.target.value)
          }
          rows={20}
          spellCheck={false}
          className="font-mono-apple w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3 text-xs leading-relaxed text-[var(--fg)] outline-none focus:border-emerald-500"
        />

        {err && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
            Cancel
          </button>
          <button type="button" onClick={handleCompile} className="btn-primary rounded-xl px-4 py-2 text-xs">
            Compile &amp; Apply Changes
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function SceneBranch({
  node,
  depth,
  selectedKey,
  onSelect,
}: {
  node: SceneTreeNode;
  depth: number;
  selectedKey: string | null;
  onSelect: (n: SceneTreeNode) => void;
}) {
  const [open, setOpen] = useState(depth < 2);
  const hasKids = node.children.length > 0;
  const active = selectedKey === node.key;

  return (
    <div>
      <div
        onClick={() => onSelect(node)}
        className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition ${
          active
            ? "bg-emerald-500/15 font-semibold text-emerald-500"
            : "text-[var(--fg)] hover:bg-[var(--card-hover)]"
        }`}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (hasKids) setOpen(!open);
          }}
          className="flex h-4 w-4 items-center justify-center text-[var(--mut)]"
        >
          {hasKids ? (
            open ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )
          ) : (
            <span className="h-1 w-1 rounded-full bg-[var(--line-strong)]" />
          )}
        </button>
        <Layers className="h-3.5 w-3.5 shrink-0 text-emerald-500/80" />
        <span className="truncate">{node.name}</span>
      </div>

      {open &&
        node.children.map((c) => (
          <SceneBranch
            key={c.key}
            node={c}
            depth={depth + 1}
            selectedKey={selectedKey}
            onSelect={onSelect}
          />
        ))}
    </div>
  );
}

export function SceneHierarchyModal({
  files,
  tpk,
  initialGoPathId,
  onVisitPPtr,
  onClose,
}: {
  files: AssetsFile[];
  tpk?: TpkDatabase | null;
  initialGoPathId?: bigint;
  onVisitPPtr: (fileIndex: number, fileId: number, pathId: bigint) => void;
  onClose: () => void;
}) {
  const [fileIdx, setFileIdx] = useState(0);
  const [selected, setSelected] = useState<SceneTreeNode | null>(null);

  const tree = useMemo(
    () => (files[fileIdx] ? buildSceneHierarchy(files[fileIdx], fileIdx, tpk) : []),
    [files, fileIdx, tpk]
  );

  useEffect(() => {
    if (!initialGoPathId) return;
    const findGo = (nodes: SceneTreeNode[]): SceneTreeNode | null => {
      for (const n of nodes) {
        if (n.gameObjectPathId === initialGoPathId) return n;
        const found = findGo(n.children);
        if (found) return found;
      }
      return null;
    };
    const match = findGo(tree);
    if (match) setSelected(match);
  }, [initialGoPathId, tree]);

  const componentRoots = useMemo(() => {
    if (!selected) return [];
    const af = files[selected.fileIndex];
    if (!af) return [];
    return selected.components.map((comp) => {
      const targetAf = comp.fileId === 0 ? af : files[comp.fileId - 1] ?? af;
      const info = targetAf.metadata.assetInfos.find((a) => a.pathId === comp.pathId);
      if (!info) return { title: `${comp.typeName} (${comp.pathId.toString()})`, root: null };
      try {
        const tpl = getTemplateForAsset(targetAf, info, tpk);
        const root = tpl ? readAssetValueTree(targetAf, info, tpl, tpk) : null;
        return { title: `${comp.typeName} (PathID ${comp.pathId.toString()})`, root };
      } catch {
        return { title: comp.typeName, root: null };
      }
    });
  }, [selected, files, tpk]);

  return (
    <Dialog
      title="Scene Hierarchy Inspector"
      subtitle="Transform & GameObject parent-child tree + live Component inspector"
      onClose={onClose}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--mut)]">Assets File:</span>
          <select
            value={fileIdx}
            onChange={(e) => {
              setFileIdx(Number(e.target.value));
              setSelected(null);
            }}
            className="rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--fg)]"
          >
            {files.map((f, i) => (
              <option key={f.name + i} value={i}>
                {i} - {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-4 md:grid-cols-[1fr_1.4fr]">
          <div className="max-h-[60vh] overflow-auto rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-2">
            {tree.length === 0 ? (
              <p className="p-4 text-center text-xs text-[var(--mut)]">
                No Transform hierarchy found in this file.
              </p>
            ) : (
              tree.map((node) => (
                <SceneBranch
                  key={node.key}
                  node={node}
                  depth={0}
                  selectedKey={selected?.key ?? null}
                  onSelect={setSelected}
                />
              ))
            )}
          </div>

          <div className="max-h-[60vh] space-y-3 overflow-auto">
            {!selected ? (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-6 text-center text-xs text-[var(--mut)]">
                Select a GameObject on the left to inspect its components.
              </div>
            ) : (
              componentRoots.map((c, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3"
                >
                  <div className="mb-2 text-xs font-semibold text-emerald-500">
                    {c.title}
                  </div>
                  <AssetDataTree
                    root={c.root}
                    onVisitPPtr={(fid, pid) =>
                      onVisitPPtr(selected.fileIndex, fid, pid)
                    }
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

export function AssetsFileInfoModal({
  files,
  initialTab = "general",
  tpk,
  onUpdateExternals,
  onClose,
}: {
  files: AssetsFile[];
  initialTab?: "general" | "typetree" | "deps" | "scripts";
  tpk?: TpkDatabase | null;
  onUpdateExternals: (fileIndex: number, externals: AssetsFileExternal[]) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState(initialTab);
  const [fileIdx, setFileIdx] = useState(0);
  const [selectedTypeIdx, setSelectedTypeIdx] = useState(0);
  const [depInput, setDepInput] = useState({ pathName: "", guid: "00000000000000000000000000000000", type: 0 });

  const af = files[fileIdx];
  const types = af ? [...af.metadata.typeTreeTypes, ...af.metadata.refTypes] : [];
  const activeType = types[selectedTypeIdx];

  if (!af) return null;

  return (
    <Dialog
      title={`Assets File Info — ${af.name}`}
      subtitle={`Unity ${af.metadata.unityVersion} · Format v${af.header.version}`}
      onClose={onClose}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["general", "General"],
                ["typetree", "Type Tree"],
                ["deps", "Dependencies"],
                ["scripts", "Scripts"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition ${
                  tab === id
                    ? "bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30"
                    : "btn-surface"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={fileIdx}
            onChange={(e) => {
              setFileIdx(Number(e.target.value));
              setSelectedTypeIdx(0);
            }}
            className="rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--fg)]"
          >
            {files.map((f, i) => (
              <option key={f.name + i} value={i}>
                {i} - {f.name}
              </option>
            ))}
          </select>
        </div>

        {tab === "general" && (
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["Metadata Size", `${af.header.metadataSize.toLocaleString()} bytes`],
              ["File Size", `${af.header.fileSize.toString()} bytes`],
              ["Format Version", `${af.header.version} (0x${af.header.version.toString(16)})`],
              ["First File Offset", `${af.header.dataOffset.toString()} bytes`],
              ["Endianness", af.header.endianness ? "Big Endian" : "Little Endian"],
              ["Engine Version", af.metadata.unityVersion],
              [
                "Target Platform",
                `${BUILD_TARGETS[af.metadata.targetPlatform] ?? "Unknown"} (${af.metadata.targetPlatform})`,
              ],
              ["TypeTree Enabled", af.metadata.typeTreeEnabled ? "Enabled" : "Disabled (Stripped)"],
            ].map(([k, v]) => (
              <div
                key={k}
                className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3"
              >
                <div className="text-[11px] text-[var(--mut)]">{k}</div>
                <div className="font-mono-apple mt-0.5 text-xs font-semibold text-[var(--fg)]">
                  {v}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "typetree" && (
          <div className="grid gap-4 md:grid-cols-[1fr_1.4fr]">
            <div className="max-h-[55vh] space-y-1 overflow-auto rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-2">
              {types.map((t, idx) => {
                const label =
                  t.nodes[0]?.typeName ||
                  tpk?.getClassName(t.typeId, af.metadata.unityVersion) ||
                  `0x${t.typeId.toString(16)}`;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedTypeIdx(idx)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                      selectedTypeIdx === idx
                        ? "bg-emerald-500/15 font-semibold text-emerald-500"
                        : "hover:bg-[var(--card-hover)]"
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    <span className="font-mono-apple text-[10px] text-[var(--mut)]">
                      0x{(t.typeId >>> 0).toString(16)}
                      {t.isRefType ? " REF" : ""}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="max-h-[55vh] overflow-auto rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
              {activeType ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div><span className="text-[var(--mut)]">TypeHash:</span> <span className="font-mono-apple">{activeType.typeHash}</span></div>
                    <div><span className="text-[var(--mut)]">ScriptHash:</span> <span className="font-mono-apple">{activeType.scriptIdHash}</span></div>
                  </div>
                  {activeType.nodes.length === 0 ? (
                    <p className="text-xs text-[var(--mut)]">No embedded TypeTree nodes (stripped).</p>
                  ) : (
                    <div className="font-mono-apple space-y-0.5 text-xs">
                      {activeType.nodes.map((n, ni) => (
                        <div
                          key={ni}
                          style={{ paddingLeft: `${n.level * 14}px` }}
                          className="flex items-center gap-1.5 py-0.5"
                        >
                          <span className="text-[var(--tree-type)]">{n.typeName}</span>
                          <span className="text-[var(--tree-field)]">{n.name}</span>
                          {(n.metaFlags & 0x4000) !== 0 && (
                            <span className="rounded bg-emerald-500/10 px-1 text-[9px] text-emerald-500">
                              aligned
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[var(--mut)]">Select a type on the left.</p>
              )}
            </div>
          </div>
        )}

        {tab === "deps" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
                <span className="font-mono-apple font-semibold text-emerald-500">0</span> - {af.name} (Self)
              </div>
              {af.metadata.externals.map((ext, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-mono-apple mr-2 font-semibold text-emerald-500">
                      {idx + 1}
                    </span>
                    <span>{ext.pathName || ext.guid}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => {
                        const next = [...af.metadata.externals];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        onUpdateExternals(fileIdx, next);
                      }}
                      className="btn-surface rounded-lg p-1.5"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === af.metadata.externals.length - 1}
                      onClick={() => {
                        const next = [...af.metadata.externals];
                        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                        onUpdateExternals(fileIdx, next);
                      }}
                      className="btn-surface rounded-lg p-1.5"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = af.metadata.externals.filter((_, j) => j !== idx);
                        onUpdateExternals(fileIdx, next);
                      }}
                      className="btn-surface rounded-lg p-1.5 text-red-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
              <input
                placeholder="Dependency path (e.g. resources/unity_builtin_extra)"
                value={depInput.pathName}
                onChange={(e) => setDepInput({ ...depInput, pathName: e.target.value })}
                className="min-w-[220px] flex-1 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--fg)]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!depInput.pathName.trim()) return;
                  const next = [
                    ...af.metadata.externals,
                    {
                      virtualAssetPathName: "",
                      guid: depInput.guid,
                      type: depInput.type,
                      pathName: depInput.pathName.trim(),
                      originalPathName: depInput.pathName.trim(),
                    },
                  ];
                  onUpdateExternals(fileIdx, next);
                  setDepInput({ ...depInput, pathName: "" });
                }}
                className="btn-primary flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Dependency
              </button>
            </div>
          </div>
        )}

        {tab === "scripts" && (
          <div className="max-h-[55vh] space-y-1.5 overflow-auto">
            {af.metadata.scriptTypes.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--mut)]">
                No MonoScript references in this file.
              </p>
            ) : (
              af.metadata.scriptTypes.map((st, idx) => {
                const targetAf = st.fileId === 0 ? af : files[st.fileId - 1];
                let label = `FileID ${st.fileId} / PathID ${st.pathId.toString()}`;
                if (targetAf) {
                  const info = targetAf.metadata.assetInfos.find(
                    (a) => a.pathId === st.pathId
                  );
                  if (info) {
                    try {
                      const tpl = getTemplateForAsset(targetAf, info, tpk);
                      if (tpl) {
                        const root = readAssetValueTree(targetAf, info, tpl, tpk);
                        const ns = String(root.children.find((c) => c.fieldName === "m_Namespace")?.value ?? "");
                        const cls = String(root.children.find((c) => c.fieldName === "m_ClassName")?.value ?? "");
                        if (cls) label = ns ? `${ns}.${cls}` : cls;
                      }
                    } catch {}
                  }
                }
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                  >
                    <span className="font-mono-apple mr-2 font-semibold text-emerald-500">
                      {idx}
                    </span>
                    <span>{label}</span>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function AddAssetModal({
  files,
  tpk,
  onAdd,
  onClose,
}: {
  files: AssetsFile[];
  tpk?: TpkDatabase | null;
  onAdd: (fileIndex: number, pathId: bigint, classId: number, monoId: number, data: Uint8Array) => void;
  onClose: () => void;
}) {
  const [fileIdx, setFileIdx] = useState(0);
  const [pathIdStr, setPathIdStr] = useState("1");
  const [typeInput, setTypeInput] = useState("49");
  const [monoIdStr, setMonoIdStr] = useState("-1");
  const [zeroed, setZeroed] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    const af = files[fileIdx];
    if (!af) return;
    let maxId = 0n;
    for (const info of af.metadata.assetInfos) {
      if (info.pathId > maxId) maxId = info.pathId;
    }
    setPathIdStr((maxId + 1n).toString());
  }, [fileIdx, files]);

  const classList = useMemo(() => {
    const af = files[fileIdx];
    if (!tpk || !af) return [];
    return tpk.listClasses(af.metadata.unityVersion);
  }, [tpk, files, fileIdx]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const af = files[fileIdx];
      const pathId = BigInt(pathIdStr.trim());
      const monoId = monoIdStr.trim() === "-1" ? 0xffff : parseInt(monoIdStr, 10);
      let classId = parseInt(typeInput.trim(), 10);
      if (Number.isNaN(classId)) {
        const found = tpk?.findClassIdByName(
          typeInput.trim(),
          af.metadata.unityVersion
        );
        if (found === null || found === undefined) {
          throw new Error(`Unknown Unity class "${typeInput}"`);
        }
        classId = found;
      }

      let bytes: Uint8Array = new Uint8Array(0);
      if (zeroed && tpk) {
        const tpl = tpk.getTemplateField(classId, af.metadata.unityVersion, false);
        if (tpl) {
          const def = buildDefaultValueTree(tpl);
          bytes = writeAssetValueTree(def, af.header.endianness);
        }
      }
      onAdd(fileIdx, pathId, classId, monoId, bytes);
      onClose();
    } catch (ex: unknown) {
      setErr(ex instanceof Error ? ex.message : "Invalid input");
    }
  };

  return (
    <Dialog title="Add New Asset" subtitle="Insert a new serialized asset entry" onClose={onClose} maxWidth="max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block text-[var(--mut)]">Target Assets File</label>
          <select
            value={fileIdx}
            onChange={(e) => setFileIdx(Number(e.target.value))}
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
          >
            {files.map((f, i) => (
              <option key={i} value={i}>
                {i} - {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-[var(--mut)]">Path ID</label>
            <input
              value={pathIdStr}
              onChange={(e) => setPathIdStr(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--mut)]">Mono Script ID (-1 = None)</label>
            <input
              value={monoIdStr}
              onChange={(e) => setMonoIdStr(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[var(--mut)]">Class Type ID or Name (e.g. 28 or Texture2D)</label>
          <input
            list="tpk-classes"
            value={typeInput}
            onChange={(e) => setTypeInput(e.target.value)}
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
          />
          <datalist id="tpk-classes">
            {classList.map((c) => (
              <option key={c.classId} value={c.name}>
                {c.classId} - {c.name}
              </option>
            ))}
          </datalist>
        </div>

        <label className="flex cursor-pointer items-center gap-2 pt-1">
          <input
            type="checkbox"
            checked={zeroed}
            onChange={(e) => setZeroed(e.target.checked)}
            className="accent-emerald-500"
          />
          Create zeroed default asset fields from TPK ClassDB
        </label>

        {err && <p className="text-red-400">{err}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2">
            Cancel
          </button>
          <button type="submit" className="btn-primary rounded-xl px-4 py-2">
            Add Asset
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function FilterTypesModal({
  usedTypes,
  hiddenTypes,
  onApply,
  onClose,
}: {
  usedTypes: { classId: number; name: string; count: number }[];
  hiddenTypes: Set<number>;
  onApply: (nextHidden: Set<number>) => void;
  onClose: () => void;
}) {
  const [hidden, setHidden] = useState(new Set(hiddenTypes));

  return (
    <Dialog title="Filter by Asset Type" subtitle="Toggle visible asset classes in the DataGrid" onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setHidden(new Set())}
            className="btn-surface rounded-lg px-3 py-1.5 text-xs"
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => setHidden(new Set(usedTypes.map((u) => u.classId)))}
            className="btn-surface rounded-lg px-3 py-1.5 text-xs"
          >
            Deselect All
          </button>
        </div>

        <div className="max-h-72 space-y-1 overflow-auto rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-2">
          {usedTypes.map((u) => {
            const visible = !hidden.has(u.classId);
            return (
              <label
                key={u.classId}
                className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-[var(--card-hover)]"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => {
                      const next = new Set(hidden);
                      if (visible) next.add(u.classId);
                      else next.delete(u.classId);
                      setHidden(next);
                    }}
                    className="accent-emerald-500"
                  />
                  {u.name}
                </span>
                <span className="font-mono-apple text-[11px] text-[var(--mut)]">{u.count}</span>
              </label>
            );
          })}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(hidden);
              onClose();
            }}
            className="btn-primary rounded-xl px-4 py-2 text-xs"
          >
            Apply Filter
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function SearchGoToModal({
  mode,
  files,
  onSearch,
  onGoTo,
  onClose,
}: {
  mode: "search" | "goto";
  files: AssetsFile[];
  onSearch: (pattern: string, caseSensitive: boolean, down: boolean) => void;
  onGoTo: (fileIndex: number, pathId: bigint) => void;
  onClose: () => void;
}) {
  const [pattern, setPattern] = useState("*livery*");
  const [caseSens, setCaseSens] = useState(false);
  const [down, setDown] = useState(true);
  const [fileIdx, setFileIdx] = useState(0);
  const [pathId, setPathId] = useState("1");

  return (
    <Dialog
      title={mode === "search" ? "Search Assets by Name" : "Go To Asset"}
      subtitle={mode === "search" ? "Supports wildcards (* and ?). Press F3 to find next." : "Jump directly to File ID + Path ID"}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      {mode === "search" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(pattern, caseSens, down);
            onClose();
          }}
          className="space-y-3 text-xs"
        >
          <input
            autoFocus
            placeholder="*name*"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
          />
          <div className="flex items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={caseSens}
                onChange={(e) => setCaseSens(e.target.checked)}
                className="accent-emerald-500"
              />
              Case sensitive
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={down}
                onChange={(e) => setDown(e.target.checked)}
                className="accent-emerald-500"
              />
              Search down
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2">
              Cancel
            </button>
            <button type="submit" className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2">
              <Search className="h-3.5 w-3.5" /> Find
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onGoTo(fileIdx, BigInt(pathId.trim() || "0"));
            onClose();
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="mb-1 block text-[var(--mut)]">File ID</label>
            <select
              value={fileIdx}
              onChange={(e) => setFileIdx(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            >
              {files.map((f, i) => (
                <option key={i} value={i}>
                  {i} - {f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[var(--mut)]">Path ID</label>
            <input
              autoFocus
              value={pathId}
              onChange={(e) => setPathId(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2">
              Cancel
            </button>
            <button type="submit" className="btn-primary rounded-xl px-4 py-2">
              Jump to Asset
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function CompressBundleModal({
  onCompress,
  onClose,
}: {
  onCompress: (comp: BundleCompressionType, onProgress: (pct: number) => void) => void;
  onClose: () => void;
}) {
  const [comp, setComp] = useState<BundleCompressionType>("lz4");
  const [progress, setProgress] = useState<number | null>(null);

  return (
    <Dialog title="Save &amp; Compress UnityFS Bundle" subtitle="Select compression method for the output bundle" onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4 text-xs">
        <div className="grid gap-2">
          {(
            [
              ["lz4", "LZ4 (Recommended)", "Fast load speed, moderate file size"],
              ["lz4hc", "LZ4HC", "Slightly smaller blocks with fast decode"],
              ["lzma", "LZMA", "Smallest bundle size, slower compression"],
              ["none", "Uncompressed", "Instant save, largest file size"],
            ] as const
          ).map(([id, label, desc]) => (
            <button
              key={id}
              type="button"
              onClick={() => setComp(id)}
              className={`rounded-xl border p-3 text-left transition ${
                comp === id
                  ? "border-emerald-500 bg-emerald-500/12"
                  : "border-[var(--line)] bg-[var(--bg-elevated)]"
              }`}
            >
              <div className="font-semibold text-[var(--fg)]">{label}</div>
              <div className="text-[11px] text-[var(--mut)]">{desc}</div>
            </button>
          ))}
        </div>

        {progress !== null && (
          <div className="space-y-1">
            <div className="h-2 overflow-hidden rounded-full bg-[var(--line)]">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="text-right text-[11px] text-[var(--mut)]">{progress}%</div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2">
            Cancel
          </button>
          <button
            type="button"
            disabled={progress !== null}
            onClick={() => {
              setProgress(10);
              setTimeout(() => {
                onCompress(comp, (p) => setProgress(p));
                onClose();
              }, 30);
            }}
            className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2"
          >
            <Archive className="h-3.5 w-3.5" />
            Export Compressed Bundle
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function EmipModal({
  mode,
  files,
  pendingReplacersCount,
  buildPackage,
  onApplyEmip,
  onClose,
}: {
  mode: "create" | "load";
  files: AssetsFile[];
  pendingReplacersCount: number;
  buildPackage: (meta: { modName: string; modCreators: string; modDescription: string; basePath: string }) => EmipPackage;
  onApplyEmip: (pkg: EmipPackage) => void;
  onClose: () => void;
}) {
  const [modName, setModName] = useState("KBSI Studio Mod");
  const [modCreators, setModCreators] = useState("KBSI STUDIO MAX");
  const [modDescription, setModDescription] = useState("");
  const [basePath, setBasePath] = useState("");
  const [loadedPkg, setLoadedPkg] = useState<EmipPackage | null>(null);
  const [err, setErr] = useState("");

  const handleUploadEmip = async (file: File) => {
    setErr("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setLoadedPkg(parseEmipPackage(bytes));
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Invalid .emip file");
    }
  };

  return (
    <Dialog
      title={mode === "create" ? "EMIP Mod Maker — Create Package" : "Load EMIP Mod Installer Package"}
      subtitle={
        mode === "create"
          ? `${pendingReplacersCount} modified/removed asset replacers ready to package`
          : "Inspect and apply a .emip package onto currently loaded assets"
      }
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      {mode === "create" ? (
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block text-[var(--mut)]">Mod Name</label>
            <input
              value={modName}
              onChange={(e) => setModName(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--mut)]">Author / Credits</label>
            <input
              value={modCreators}
              onChange={(e) => setModCreators(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--mut)]">Description</label>
            <textarea
              rows={3}
              value={modDescription}
              onChange={(e) => setModDescription(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--mut)]">Relative Base Folder Prefix (optional)</label>
            <input
              placeholder="e.g. bus_Data/"
              value={basePath}
              onChange={(e) => setBasePath(e.target.value)}
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2">
              Cancel
            </button>
            <button
              type="button"
              disabled={pendingReplacersCount === 0}
              onClick={() => {
                const pkg = buildPackage({ modName, modCreators, modDescription, basePath });
                const bytes = writeEmipPackage(pkg);
                downloadBytes(bytes, `${modName.replace(/\s+/g, "_") || "mod"}.emip`);
                onClose();
              }}
              className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2"
            >
              <Download className="h-3.5 w-3.5" />
              Download .emip
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 text-xs">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--bg-elevated)] p-6 text-center hover:border-emerald-500">
            <Upload className="h-6 w-6 text-emerald-500" />
            <span>Choose .emip Mod Package</span>
            <input
              type="file"
              accept=".emip"
              hidden
              onChange={(e) => e.target.files?.[0] && handleUploadEmip(e.target.files[0])}
            />
          </label>

          {loadedPkg && (
            <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
              <div className="flex items-center gap-2 font-semibold text-emerald-500">
                <Package className="h-4 w-4" />
                {loadedPkg.modName || "Untitled Mod"}
              </div>
              <div className="text-[11px] text-[var(--mut)]">By: {loadedPkg.modCreators || "Unknown"}</div>
              {loadedPkg.modDescription && <p>{loadedPkg.modDescription}</p>}
              <div className="pt-1 text-[11px] text-[var(--mut)]">
                Targets {loadedPkg.affectedFiles.length} file(s) · Loaded files: {files.length}
              </div>
            </div>
          )}

          {err && <p className="text-red-400">{err}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2">
              Cancel
            </button>
            <button
              type="button"
              disabled={!loadedPkg || files.length === 0}
              onClick={() => {
                if (loadedPkg) {
                  onApplyEmip(loadedPkg);
                  onClose();
                }
              }}
              className="btn-primary rounded-xl px-4 py-2"
            >
              Apply Mod to Open Workspace
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
