"use client";

import { useEffect, useRef, useState } from "react";
import {
  Box,
  Download,
  Upload,
  Image as ImageIcon,
  FileText,
  Music,
  Palette,
  Sparkles,
  Type as TypeIcon,
  X,
  Check,
  AlertCircle,
} from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  AssetsFile,
  AssetValueNode,
  getTemplateForAsset,
  readAssetValueTree,
} from "@/lib/unity/assetsFile";
import { BundleEntry } from "@/lib/unity/bundle";
import { TEXTURE_FORMATS } from "@/lib/unity/classIds";
import { TpkDatabase } from "@/lib/unity/tpk";
import {
  buildModifiedTextureBytes,
  decodeTextureToRGBA,
  encodeTga32,
  extractTextureInfo,
  TextureInfo,
} from "@/lib/unity/plugins/textureCodec";
import {
  extractAudioClipInfo,
  extractPlayableAudio,
} from "@/lib/unity/plugins/audioPlugin";
import {
  buildModifiedFontBytes,
  buildModifiedTextAssetBytes,
  extractFontAsset,
  extractTextAsset,
} from "@/lib/unity/plugins/textAndFontPlugin";
import {
  buildWavefrontObj,
  extractMeshFromAsset,
  ParsedMeshData,
} from "@/lib/unity/plugins/meshPlugin";
import {
  ExtractedSprite,
  extractMaterialInfo,
  extractShaderInfo,
  extractSpriteFromAsset,
  MaterialInfo,
  ShaderInfo,
} from "@/lib/unity/plugins/spriteAndMaterialPlugin";
import {
  AssetRowItem,
  downloadBlob,
  downloadBytes,
  downloadZip,
  sanitizeFilename,
} from "@/lib/unity/workspace";

function ModalFrame({
  title,
  subtitle,
  icon,
  onClose,
  maxWidth = "max-w-4xl",
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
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
          <div className="flex items-center gap-2.5">
            {icon && (
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
                {icon}
              </div>
            )}
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg)]">{title}</h3>
              {subtitle && (
                <p className="text-[11px] text-[var(--mut)]">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-surface flex h-8 w-8 items-center justify-center rounded-full"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

const SUPPORTED_ENCODE_FORMATS = [4, 3, 5, 14, 10, 12, 7, 13, 63, 1];

export function TexturePluginModal({
  selection,
  files,
  bundleEntries,
  externalRes,
  tpk,
  onReplaceAsset,
  onClose,
}: {
  selection: AssetRowItem[];
  files: AssetsFile[];
  bundleEntries?: BundleEntry[];
  externalRes: Map<string, Uint8Array>;
  tpk?: TpkDatabase | null;
  onReplaceAsset: (fileIndex: number, pathId: bigint, classId: number, monoId: number, bytes: Uint8Array) => void;
  onClose: () => void;
}) {
  const isBatch = selection.length > 1;
  const first = selection[0];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [texNode, setTexNode] = useState<AssetValueNode | null>(null);
  const [texInfo, setTexInfo] = useState<TextureInfo | null>(null);
  const [rgba, setRgba] = useState<Uint8Array | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Editable properties (mirroring UABEA EditDialog)
  const [name, setName] = useState("");
  const [format, setFormat] = useState(4);
  const [mipMap, setMipMap] = useState(true);
  const [isReadable, setIsReadable] = useState(false);
  const [filterMode, setFilterMode] = useState(1);
  const [aniso, setAniso] = useState(1);
  const [mipBias, setMipBias] = useState(0);
  const [wrapU, setWrapU] = useState(0);
  const [wrapV, setWrapV] = useState(0);
  const [lightmapFmt, setLightmapFmt] = useState(0);
  const [colorSpace, setColorSpace] = useState(1);

  const [replacementImg, setReplacementImg] = useState<{
    rgba: Uint8Array;
    width: number;
    height: number;
    fileName: string;
  } | null>(null);

  const [batchFormat, setBatchFormat] = useState<"png" | "tga">("png");
  const [batchStatus, setBatchStatus] = useState("");

  useEffect(() => {
    if (isBatch || !first) return;
    try {
      const af = files[first.fileIndex];
      const tpl = getTemplateForAsset(af, first.info, tpk);
      if (!tpl) throw new Error("Template not found for Texture2D");
      const node = readAssetValueTree(af, first.info, tpl, tpk);
      const info = extractTextureInfo(node, bundleEntries, externalRes);
      setTexNode(node);
      setTexInfo(info);
      setName(info.name);
      setFormat(info.format);
      setMipMap(info.mipMap);
      setIsReadable(info.isReadable);
      setFilterMode(info.filterMode);
      setAniso(info.aniso);
      setMipBias(info.mipBias);
      setWrapU(info.wrapU);
      setWrapV(info.wrapV);
      setLightmapFmt(info.lightmapFormat);
      setColorSpace(info.colorSpace);

      if (info.rawBytes && info.width > 0 && info.height > 0) {
        const decoded = decodeTextureToRGBA(
          info.rawBytes,
          info.width,
          info.height,
          info.format
        );
        setRgba(decoded);
        if (!decoded) {
          setErr(
            `Preview decode for ${info.formatName} is not natively decoded yet. You can still upload a new PNG/JPG/WebP to replace it.`
          );
        }
      } else if (info.streamSize > 0) {
        setErr(
          `Texture streams from "${info.streamPath}". Attach the matching .resS file in the workspace toolbar if not inside a bundle.`
        );
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to load texture");
    }
  }, [isBatch, first, files, bundleEntries, externalRes, tpk]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const pixels = replacementImg?.rgba ?? rgba;
    const w = replacementImg?.width ?? texInfo?.width ?? 0;
    const h = replacementImg?.height ?? texInfo?.height ?? 0;
    if (!canvas || !pixels || w <= 0 || h <= 0) return;

    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const imgData = new ImageData(new Uint8ClampedArray(pixels), w, h);
    ctx.putImageData(imgData, 0, 0);
  }, [rgba, replacementImg, texInfo]);

  const handleUploadImage = async (file: File) => {
    setErr("");
    try {
      const bmp = await createImageBitmap(file);
      const off = document.createElement("canvas");
      off.width = bmp.width;
      off.height = bmp.height;
      const ctx = off.getContext("2d")!;
      ctx.drawImage(bmp, 0, 0);
      const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      setReplacementImg({
        rgba: new Uint8Array(data.buffer.slice(0)),
        width: bmp.width,
        height: bmp.height,
        fileName: file.name,
      });
    } catch {
      setErr("Could not decode uploaded image file.");
    }
  };

  const handleExportSingle = async (ext: "png" | "tga") => {
    const pixels = replacementImg?.rgba ?? rgba;
    const w = replacementImg?.width ?? texInfo?.width ?? 0;
    const h = replacementImg?.height ?? texInfo?.height ?? 0;
    if (!pixels || w <= 0 || h <= 0) {
      setErr("No decoded pixel data available to export.");
      return;
    }
    const baseName = `${sanitizeFilename(name)}-${first.fileName}-${first.pathIdStr}`;
    if (ext === "tga") {
      downloadBytes(encodeTga32(pixels, w, h), `${baseName}.tga`);
    } else {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d")!.putImageData(
        new ImageData(new Uint8ClampedArray(pixels), w, h),
        0,
        0
      );
      c.toBlob((blob) => {
        if (blob) downloadBlob(blob, `${baseName}.png`);
      }, "image/png");
    }
  };

  const handleSaveTexture = () => {
    if (!texNode || !texInfo) return;
    setErr("");
    try {
      const pixels = replacementImg?.rgba ?? rgba;
      const w = replacementImg?.width ?? texInfo.width;
      const h = replacementImg?.height ?? texInfo.height;
      if (!pixels || w <= 0 || h <= 0) {
        throw new Error("Upload a replacement image or ensure texture decoded cleanly first.");
      }
      const targetFormat = SUPPORTED_ENCODE_FORMATS.includes(format) ? format : 4;
      const outBytes = buildModifiedTextureBytes(
        texNode,
        {
          name,
          format: targetFormat,
          mipMap,
          isReadable,
          filterMode,
          aniso,
          mipBias,
          wrapU,
          wrapV,
          lightmapFormat: lightmapFmt,
          colorSpace,
          rgbaPixels: pixels,
          width: w,
          height: h,
        },
        files[first.fileIndex].header.endianness
      );
      onReplaceAsset(
        first.fileIndex,
        first.pathId,
        first.classId,
        first.scriptTypeIndex,
        outBytes
      );
      onClose();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to encode texture");
    }
  };

  const handleBatchExport = async () => {
    setBusy(true);
    setBatchStatus("Decoding textures…");
    const zipItems: { path: string; data: Uint8Array }[] = [];
    let skipped = 0;

    for (const item of selection) {
      try {
        const af = files[item.fileIndex];
        const tpl = getTemplateForAsset(af, item.info, tpk);
        if (!tpl) {
          skipped++;
          continue;
        }
        const node = readAssetValueTree(af, item.info, tpl, tpk);
        const info = extractTextureInfo(node, bundleEntries, externalRes);
        if (!info.rawBytes || info.width <= 0 || info.height <= 0) {
          skipped++;
          continue;
        }
        const decoded = decodeTextureToRGBA(
          info.rawBytes,
          info.width,
          info.height,
          info.format
        );
        if (!decoded) {
          skipped++;
          continue;
        }
        const fname = `${sanitizeFilename(info.name)}-${item.fileName}-${item.pathIdStr}.${batchFormat}`;
        if (batchFormat === "tga") {
          zipItems.push({ path: fname, data: encodeTga32(decoded, info.width, info.height) });
        } else {
          const c = document.createElement("canvas");
          c.width = info.width;
          c.height = info.height;
          c.getContext("2d")!.putImageData(
            new ImageData(new Uint8ClampedArray(decoded), info.width, info.height),
            0,
            0
          );
          const blob = await new Promise<Blob | null>((res) =>
            c.toBlob(res, "image/png")
          );
          if (blob) {
            zipItems.push({
              path: fname,
              data: new Uint8Array(await blob.arrayBuffer()),
            });
          }
        }
      } catch {
        skipped++;
      }
    }

    if (zipItems.length > 0) {
      await downloadZip(zipItems, `kbsi-textures-batch-${batchFormat}.zip`);
      setBatchStatus(
        `Exported ${zipItems.length} textures${skipped > 0 ? ` (${skipped} skipped)` : ""}.`
      );
    } else {
      setBatchStatus("No decodable textures in selection.");
    }
    setBusy(false);
  };

  if (isBatch) {
    return (
      <ModalFrame
        title={`Batch Texture Plugin (${selection.length} Texture2D selected)`}
        subtitle="Export all selected textures into a ZIP archive"
        icon={<ImageIcon className="h-4 w-4" />}
        onClose={onClose}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--mut)]">
              Export Image Format
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(["png", "tga"] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setBatchFormat(fmt)}
                  className={`rounded-xl border px-4 py-2.5 text-xs font-semibold uppercase transition ${
                    batchFormat === fmt
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-500"
                      : "border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--mut)]"
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          {batchStatus && (
            <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
              {batchStatus}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
              Close
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleBatchExport}
              className="btn-primary flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              {busy ? "Exporting…" : `Export ${selection.length} Textures (.zip)`}
            </button>
          </div>
        </div>
      </ModalFrame>
    );
  }

  return (
    <ModalFrame
      title={`Texture2D Studio — ${name || first.name}`}
      subtitle={
        texInfo
          ? `${replacementImg?.width ?? texInfo.width}×${replacementImg?.height ?? texInfo.height}px · ${texInfo.formatName} · Mips: ${texInfo.mipCount}`
          : "Loading texture…"
      }
      icon={<ImageIcon className="h-4 w-4" />}
      onClose={onClose}
      maxWidth="max-w-5xl"
    >
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-3">
          <div className="checker-bg flex min-h-[300px] items-center justify-center overflow-hidden rounded-xl border border-[var(--line)] p-3">
            {rgba || replacementImg ? (
              <canvas
                ref={canvasRef}
                className="max-h-[420px] max-w-full rounded shadow-lg"
                style={{ imageRendering: "auto" }}
              />
            ) : (
              <span className="text-xs text-[var(--mut)]">
                No decoded preview available
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportSingle("png")}
              className="btn-surface flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-emerald-500" />
              Export PNG
            </button>
            <button
              type="button"
              onClick={() => handleExportSingle("tga")}
              className="btn-surface flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-emerald-500" />
              Export TGA
            </button>
            <label className="btn-primary flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs">
              <Upload className="h-3.5 w-3.5" />
              {replacementImg ? `Loaded: ${replacementImg.fileName}` : "Load New Image (PNG/JPG/WebP)"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => e.target.files?.[0] && handleUploadImage(e.target.files[0])}
              />
            </label>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--mut)]">
            Texture Settings
          </h4>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="col-span-2">
              <label className="mb-1 block text-[11px] text-[var(--mut)]">Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--fg)] outline-none focus:border-emerald-500"
              />
            </div>

            <div className="col-span-2">
              <label className="mb-1 block text-[11px] text-[var(--mut)]">
                Texture Format (Encode)
              </label>
              <select
                value={SUPPORTED_ENCODE_FORMATS.includes(format) ? format : 4}
                onChange={(e) => setFormat(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--fg)] outline-none focus:border-emerald-500"
              >
                {SUPPORTED_ENCODE_FORMATS.map((fid) => (
                  <option key={fid} value={fid}>
                    {TEXTURE_FORMATS[fid]} ({fid})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--mut)]">Filter Mode</label>
              <select
                value={filterMode}
                onChange={(e) => setFilterMode(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
              >
                <option value={0}>Point</option>
                <option value={1}>Bilinear</option>
                <option value={2}>Trilinear</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--mut)]">Color Space</label>
              <select
                value={colorSpace}
                onChange={(e) => setColorSpace(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
              >
                <option value={0}>Gamma</option>
                <option value={1}>Linear</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--mut)]">Wrap U</label>
              <select
                value={wrapU}
                onChange={(e) => setWrapU(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
              >
                <option value={0}>Repeat</option>
                <option value={1}>Clamp</option>
                <option value={2}>Mirror</option>
                <option value={3}>MirrorOnce</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--mut)]">Wrap V</label>
              <select
                value={wrapV}
                onChange={(e) => setWrapV(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
              >
                <option value={0}>Repeat</option>
                <option value={1}>Clamp</option>
                <option value={2}>Mirror</option>
                <option value={3}>MirrorOnce</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--mut)]">Aniso Level</label>
              <input
                type="number"
                value={aniso}
                onChange={(e) => setAniso(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--mut)]">Mip Bias</label>
              <input
                type="number"
                step="0.1"
                value={mipBias}
                onChange={(e) => setMipBias(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={mipMap}
                onChange={(e) => setMipMap(e.target.checked)}
                className="accent-emerald-500"
              />
              Has MipMaps
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={isReadable}
                onChange={(e) => setIsReadable(e.target.checked)}
                className="accent-emerald-500"
              />
              Is Readable
            </label>
          </div>

          {err && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-500">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{err}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveTexture}
              className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
            >
              <Check className="h-3.5 w-3.5" />
              Save Texture Changes
            </button>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

export function TextAssetPluginModal({
  item,
  files,
  tpk,
  onReplaceAsset,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  tpk?: TpkDatabase | null;
  onReplaceAsset: (fileIndex: number, pathId: bigint, classId: number, monoId: number, bytes: Uint8Array) => void;
  onClose: () => void;
}) {
  const [node, setNode] = useState<AssetValueNode | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    try {
      const af = files[item.fileIndex];
      const tpl = getTemplateForAsset(af, item.info, tpk);
      if (!tpl) throw new Error("Template not found for TextAsset");
      const n = readAssetValueTree(af, item.info, tpl, tpk);
      const parsed = extractTextAsset(n);
      setNode(n);
      setText(parsed.text);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to read TextAsset");
    }
  }, [item, files, tpk]);

  const handleSave = () => {
    if (!node) return;
    try {
      const bytes = buildModifiedTextAssetBytes(
        node,
        new TextEncoder().encode(text),
        files[item.fileIndex].header.endianness
      );
      onReplaceAsset(
        item.fileIndex,
        item.pathId,
        item.classId,
        item.scriptTypeIndex,
        bytes
      );
      onClose();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Save failed");
    }
  };

  return (
    <ModalFrame
      title={`TextAsset Editor — ${item.name}`}
      subtitle={`${item.fileName} / PathID ${item.pathIdStr}`}
      icon={<FileText className="h-4 w-4" />}
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadBytes(
                new TextEncoder().encode(text),
                `${sanitizeFilename(item.name)}-${item.fileName}-${item.pathIdStr}.txt`
              )
            }
            className="btn-surface flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            Export .txt
          </button>
          <label className="btn-surface flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs">
            <Upload className="h-3.5 w-3.5 text-emerald-500" />
            Import .txt
            <input
              type="file"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setText(await f.text());
              }}
            />
          </label>
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={18}
          className="font-mono-apple w-full rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--fg)] outline-none focus:border-emerald-500"
        />

        {err && <p className="text-xs text-red-500">{err}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
            Cancel
          </button>
          <button type="button" onClick={handleSave} className="btn-primary rounded-xl px-4 py-2 text-xs">
            Save TextAsset
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

export function AudioClipPluginModal({
  item,
  files,
  bundleEntries,
  externalRes,
  tpk,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  bundleEntries?: BundleEntry[];
  externalRes: Map<string, Uint8Array>;
  tpk?: TpkDatabase | null;
  onClose: () => void;
}) {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioOut, setAudioOut] = useState<{ bytes: Uint8Array; ext: string } | null>(null);
  const [meta, setMeta] = useState<{ format: string; channels: number; freq: number; len: number; source: string } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let createdUrl: string | null = null;
    try {
      const af = files[item.fileIndex];
      const tpl = getTemplateForAsset(af, item.info, tpk);
      if (!tpl) throw new Error("Template not found for AudioClip");
      const node = readAssetValueTree(af, item.info, tpl, tpk);
      const info = extractAudioClipInfo(node, bundleEntries, externalRes);
      setMeta({
        format: info.formatLabel,
        channels: info.channels,
        freq: info.frequency,
        len: info.lengthSec,
        source: info.sourcePath || "Embedded",
      });
      const playable = extractPlayableAudio(info);
      if (playable) {
        setAudioOut({ bytes: playable.bytes, ext: playable.ext });
        const copy = new Uint8Array(playable.bytes.byteLength);
        copy.set(playable.bytes);
        createdUrl = URL.createObjectURL(new Blob([copy.buffer], { type: playable.mime }));
        setAudioUrl(createdUrl);
      } else {
        setErr(
          info.sourcePath
            ? `Audio streams from "${info.sourcePath}". Attach the matching .resource file in the workspace toolbar.`
            : "No embedded audio bytes found."
        );
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to parse AudioClip");
    }
    return () => {
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item, files, bundleEntries, externalRes, tpk]);

  return (
    <ModalFrame
      title={`AudioClip Studio — ${item.name}`}
      subtitle={meta ? `${meta.format} · ${meta.freq} Hz · ${meta.channels} ch · ${meta.len.toFixed(2)}s` : "Loading…"}
      icon={<Music className="h-4 w-4" />}
      onClose={onClose}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {meta && (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3 text-xs">
            <div><span className="text-[var(--mut)]">Format:</span> {meta.format}</div>
            <div><span className="text-[var(--mut)]">Sample Rate:</span> {meta.freq} Hz</div>
            <div><span className="text-[var(--mut)]">Channels:</span> {meta.channels}</div>
            <div><span className="text-[var(--mut)]">Source:</span> {meta.source}</div>
          </div>
        )}

        {audioUrl && (
          <audio controls src={audioUrl} className="w-full" />
        )}

        {err && <p className="text-xs text-amber-500">{err}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
            Close
          </button>
          {audioOut && (
            <button
              type="button"
              onClick={() =>
                downloadBytes(
                  audioOut.bytes,
                  `${sanitizeFilename(item.name)}-${item.fileName}-${item.pathIdStr}.${audioOut.ext}`
                )
              }
              className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Export .{audioOut.ext}
            </button>
          )}
        </div>
      </div>
    </ModalFrame>
  );
}

export function FontPluginModal({
  item,
  files,
  tpk,
  onReplaceAsset,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  tpk?: TpkDatabase | null;
  onReplaceAsset: (fileIndex: number, pathId: bigint, classId: number, monoId: number, bytes: Uint8Array) => void;
  onClose: () => void;
}) {
  const [node, setNode] = useState<AssetValueNode | null>(null);
  const [fontBytes, setFontBytes] = useState<Uint8Array>(new Uint8Array(0));
  const [ext, setExt] = useState<"ttf" | "otf">("ttf");
  const [fontFamily, setFontFamily] = useState<string>("");
  const [err, setErr] = useState("");

  useEffect(() => {
    try {
      const af = files[item.fileIndex];
      const tpl = getTemplateForAsset(af, item.info, tpk);
      if (!tpl) throw new Error("Template not found for Font");
      const n = readAssetValueTree(af, item.info, tpl, tpk);
      const parsed = extractFontAsset(n);
      setNode(n);
      setFontBytes(parsed.bytes);
      setExt(parsed.ext);
      if (parsed.bytes.length > 0) {
        const fam = `kbsi_preview_${Date.now()}`;
        const copy = new Uint8Array(parsed.bytes.byteLength);
        copy.set(parsed.bytes);
        const face = new FontFace(fam, copy.buffer);
        face.load().then((loaded) => {
          document.fonts.add(loaded);
          setFontFamily(fam);
        }).catch(() => {});
      } else {
        setErr("This Font asset does not embed m_FontData bytes.");
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to load Font");
    }
  }, [item, files, tpk]);

  const handleImportFont = async (file: File) => {
    if (!node) return;
    try {
      const newBytes = new Uint8Array(await file.arrayBuffer());
      const outBytes = buildModifiedFontBytes(
        node,
        newBytes,
        files[item.fileIndex].header.endianness
      );
      onReplaceAsset(
        item.fileIndex,
        item.pathId,
        item.classId,
        item.scriptTypeIndex,
        outBytes
      );
      onClose();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Font import failed");
    }
  };

  return (
    <ModalFrame
      title={`Font Studio — ${item.name}`}
      subtitle={`${ext.toUpperCase()} · ${fontBytes.length.toLocaleString()} bytes`}
      icon={<TypeIcon className="h-4 w-4" />}
      onClose={onClose}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div
          className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-5 text-center"
          style={fontFamily ? { fontFamily } : undefined}
        >
          <p className="text-2xl font-medium">KBSI STUDIO MAX 2026</p>
          <p className="mt-2 text-sm text-[var(--mut)]">
            ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789
          </p>
        </div>

        {err && <p className="text-xs text-amber-500">{err}</p>}

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
            Close
          </button>
          {fontBytes.length > 0 && (
            <button
              type="button"
              onClick={() =>
                downloadBytes(
                  fontBytes,
                  `${sanitizeFilename(item.name)}-${item.fileName}-${item.pathIdStr}.${ext}`
                )
              }
              className="btn-surface flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-emerald-500" />
              Export .{ext}
            </button>
          )}
          <label className="btn-primary flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs">
            <Upload className="h-3.5 w-3.5" />
            Import .ttf / .otf
            <input
              type="file"
              accept=".ttf,.otf"
              hidden
              onChange={(e) => e.target.files?.[0] && handleImportFont(e.target.files[0])}
            />
          </label>
        </div>
      </div>
    </ModalFrame>
  );
}

/* ============================================================================
 *  5. MESH 3D STUDIO & OBJ EXPORTER (ClassID 43)
 * ========================================================================== */
export function MeshPluginModal({
  item,
  files,
  bundleEntries,
  externalRes,
  tpk,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  bundleEntries?: BundleEntry[];
  externalRes?: Map<string, Uint8Array>;
  tpk: TpkDatabase | null;
  onClose: () => void;
}) {
  const [mesh, setMesh] = useState<ParsedMeshData | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [err, setErr] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const matRef = useRef<THREE.MeshStandardMaterial | null>(null);

  useEffect(() => {
    try {
      const af = files[item.fileIndex];
      const parsed = extractMeshFromAsset(af, item.pathId, tpk, bundleEntries, externalRes);
      if (!parsed || parsed.vertexCount === 0) {
        setErr("Mesh has 0 vertices or external .resS stream was not loaded.");
        return;
      }
      setMesh(parsed);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to decode Unity Mesh.");
    }
  }, [item, files, tpk, bundleEntries, externalRes]);

  useEffect(() => {
    if (matRef.current) matRef.current.wireframe = wireframe;
  }, [wireframe]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !mesh) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 320);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.01, 2000);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
    if (mesh.normals) geom.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
    if (mesh.uv0) geom.setAttribute("uv", new THREE.BufferAttribute(mesh.uv0, 2));
    if (mesh.indices.length > 0) geom.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    if (!mesh.normals) geom.computeVertexNormals();
    geom.computeBoundingSphere();

    const mat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      roughness: 0.38,
      metalness: 0.25,
      wireframe,
      side: THREE.DoubleSide,
    });
    matRef.current = mat;

    const model = new THREE.Mesh(geom, mat);
    scene.add(model);

    const radius = Math.max(geom.boundingSphere?.radius ?? 1, 0.1);
    const center = geom.boundingSphere?.center ?? new THREE.Vector3();
    camera.position.set(center.x + radius * 1.9, center.y + radius * 1.1, center.z + radius * 1.9);

    scene.add(new THREE.HemisphereLight(0xd1fae5, 0x0b0f0d, 1.0));
    const dir = new THREE.DirectionalLight(0xffffff, 1.8);
    dir.position.set(radius * 3, radius * 4, radius * 2);
    scene.add(dir);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(center);
    controls.enableDamping = true;
    controls.update();

    const timer = new THREE.Timer();
    timer.connect(document);

    renderer.setAnimationLoop(() => {
      timer.update();
      controls.update(Math.min(timer.getDelta(), 0.1));
      renderer.render(scene, camera);
    });

    return () => {
      renderer.setAnimationLoop(null);
      timer.dispose();
      controls.dispose();
      geom.dispose();
      mat.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      matRef.current = null;
    };
  }, [mesh]);

  const exportObj = () => {
    if (!mesh) return;
    const objText = buildWavefrontObj(mesh);
    downloadBlob(
      new Blob([objText], { type: "text/plain" }),
      `${sanitizeFilename(mesh.name)}-${item.pathIdStr}.obj`
    );
  };

  return (
    <ModalFrame
      title={`Mesh 3D Studio — ${item.name}`}
      subtitle={
        mesh
          ? `${mesh.vertexCount.toLocaleString()} vertices · ${Math.floor(mesh.indices.length / 3).toLocaleString()} tris · ${mesh.subMeshes.length} submesh(es)`
          : "Decoding VertexData & IndexBuffer…"
      }
      icon={<Box className="h-4 w-4" />}
      onClose={onClose}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div
          ref={containerRef}
          className="h-[340px] w-full overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)]"
        />
        {err && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setWireframe((v) => !v)}
            className="btn-surface rounded-xl px-4 py-2 text-xs"
          >
            {wireframe ? "Solid Shading" : "Wireframe Mode"}
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
              Close
            </button>
            <button
              type="button"
              disabled={!mesh}
              onClick={exportObj}
              className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Export .obj
            </button>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

/* ============================================================================
 *  6. SPRITE SLICER PLUGIN (ClassID 213)
 * ========================================================================== */
export function SpritePluginModal({
  item,
  files,
  bundleEntries,
  externalRes,
  tpk,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  bundleEntries?: BundleEntry[];
  externalRes?: Map<string, Uint8Array>;
  tpk: TpkDatabase | null;
  onClose: () => void;
}) {
  const [sprite, setSprite] = useState<ExtractedSprite | null>(null);
  const [err, setErr] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    try {
      const sp = extractSpriteFromAsset(
        files[item.fileIndex],
        files,
        item.pathId,
        tpk,
        bundleEntries,
        externalRes
      );
      if (!sp) {
        setErr("Could not resolve source Texture2D or decode sprite slice.");
        return;
      }
      setSprite(sp);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to extract Sprite.");
    }
  }, [item, files, tpk, bundleEntries, externalRes]);

  useEffect(() => {
    if (!sprite || !canvasRef.current) return;
    const c = canvasRef.current;
    c.width = sprite.width;
    c.height = sprite.height;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(sprite.width, sprite.height);
    img.data.set(sprite.rgba);
    ctx.putImageData(img, 0, 0);
  }, [sprite]);

  const exportPng = () => {
    if (!canvasRef.current || !sprite) return;
    canvasRef.current.toBlob((blob) => {
      if (blob) downloadBlob(blob, `${sanitizeFilename(sprite.name)}-${item.pathIdStr}.png`);
    }, "image/png");
  };

  return (
    <ModalFrame
      title={`Sprite Slicer — ${item.name}`}
      subtitle={
        sprite
          ? `${sprite.width}×${sprite.height} px · Source: ${sprite.sourceTextureName} (PathID ${sprite.sourcePathId})`
          : "Resolving sprite sheet region…"
      }
      icon={<ImageIcon className="h-4 w-4" />}
      onClose={onClose}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="checker-bg flex min-h-56 items-center justify-center overflow-auto rounded-xl border border-[var(--line)] p-4">
          <canvas ref={canvasRef} className="max-h-72 max-w-full rounded shadow" />
        </div>
        {err && <p className="text-xs text-amber-400">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
            Close
          </button>
          <button
            type="button"
            disabled={!sprite}
            onClick={exportPng}
            className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Export Sprite PNG
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

/* ============================================================================
 *  7. MATERIAL & SHADER INSPECTORS (ClassID 21 & 48)
 * ========================================================================== */
export function MaterialPluginModal({
  item,
  files,
  tpk,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  tpk: TpkDatabase | null;
  onClose: () => void;
}) {
  const [mat, setMat] = useState<MaterialInfo | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    try {
      const af = files[item.fileIndex];
      const info = af.metadata.assetInfos.find((a) => a.pathId === item.pathId);
      const tpl = info ? getTemplateForAsset(af, info, tpk) : null;
      if (!info || !tpl) throw new Error("Material TypeTree template unavailable.");
      const tree = readAssetValueTree(af, info, tpl);
      setMat(extractMaterialInfo(tree));
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to parse Material.");
    }
  }, [item, files, tpk]);

  return (
    <ModalFrame
      title={`Material Inspector — ${item.name}`}
      subtitle={mat ? `Shader PathID ${mat.shaderPathId} · RenderQueue ${mat.customRenderQueue}` : "Reading properties…"}
      icon={<Palette className="h-4 w-4" />}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      {err && <p className="text-xs text-amber-400">{err}</p>}
      {mat && (
        <div className="space-y-4 text-xs">
          {mat.colors.length > 0 && (
            <div>
              <div className="mb-2 font-semibold text-[var(--mut)]">Colors</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {mat.colors.map((c) => {
                  const css = `rgba(${Math.round(c.rgba[0] * 255)}, ${Math.round(c.rgba[1] * 255)}, ${Math.round(c.rgba[2] * 255)}, ${c.rgba[3].toFixed(2)})`;
                  return (
                    <div key={c.name} className="flex items-center gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5">
                      <span className="h-6 w-6 shrink-0 rounded-lg border border-white/20" style={{ backgroundColor: css }} />
                      <div>
                        <div className="font-mono-apple font-semibold">{c.name}</div>
                        <div className="text-[10px] text-[var(--mut)]">{css}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {mat.texEnvs.length > 0 && (
            <div>
              <div className="mb-2 font-semibold text-[var(--mut)]">Texture Slots</div>
              <div className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)]">
                {mat.texEnvs.map((t) => (
                  <div key={t.name} className="flex items-center justify-between px-3 py-2 font-mono-apple">
                    <span>{t.name}</span>
                    <span className="text-[var(--mut)]">
                      File {t.fileId} / PathID {t.pathId}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {mat.floats.length > 0 && (
            <div>
              <div className="mb-2 font-semibold text-[var(--mut)]">Float Parameters</div>
              <div className="grid gap-1.5 sm:grid-cols-3">
                {mat.floats.map((f) => (
                  <div key={f.name} className="flex justify-between rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono-apple">
                    <span className="truncate">{f.name}</span>
                    <span className="text-emerald-500">{Number(f.value.toFixed(4))}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="btn-primary rounded-xl px-4 py-2 text-xs">
              Close
            </button>
          </div>
        </div>
      )}
    </ModalFrame>
  );
}

export function ShaderPluginModal({
  item,
  files,
  tpk,
  onClose,
}: {
  item: AssetRowItem;
  files: AssetsFile[];
  tpk: TpkDatabase | null;
  onClose: () => void;
}) {
  const [shader, setShader] = useState<ShaderInfo | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    try {
      const af = files[item.fileIndex];
      const info = af.metadata.assetInfos.find((a) => a.pathId === item.pathId);
      const tpl = info ? getTemplateForAsset(af, info, tpk) : null;
      if (!info || !tpl) throw new Error("Shader TypeTree template unavailable.");
      const tree = readAssetValueTree(af, info, tpl);
      setShader(extractShaderInfo(tree));
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to inspect Shader.");
    }
  }, [item, files, tpk]);

  return (
    <ModalFrame
      title={`Shader Studio — ${shader?.name || item.name}`}
      subtitle={
        shader
          ? `${shader.properties.length} properties · ${shader.subShaderCount} SubShader(s)`
          : "Parsing ShaderLab definition…"
      }
      icon={<Sparkles className="h-4 w-4" />}
      onClose={onClose}
      maxWidth="max-w-4xl"
    >
      {err && <p className="text-xs text-amber-400">{err}</p>}
      {shader && (
        <div className="space-y-4">
          <pre className="font-mono-apple max-h-[380px] overflow-auto rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-4 text-[11px] leading-relaxed text-[var(--fg)]">
            {shader.scriptText}
          </pre>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-surface rounded-xl px-4 py-2 text-xs">
              Close
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBlob(
                  new Blob([shader.scriptText], { type: "text/plain" }),
                  `${sanitizeFilename(shader.name)}-${item.pathIdStr}.shader`
                )
              }
              className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Export .shader
            </button>
          </div>
        </div>
      )}
    </ModalFrame>
  );
}
