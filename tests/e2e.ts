import assert from "node:assert/strict";
import fs from "fs";
import zlib from "zlib";
import { parseUnityBundle, buildUnityBundle } from "../lib/unity/bundle";
import { parseAssetsFile, writeAssetsFile, readAssetValueTree, getTemplateForAsset } from "../lib/unity/assetsFile";
import { TpkDatabase } from "../lib/unity/tpk";
import { createSampleUnityBundle } from "../lib/unity/sampleBundle";
import { decodeTextureToRGBA, encodeRGBAToTextureFormat } from "../lib/unity/plugins/textureCodec";
import { encodePng } from "../lib/unity/png";

const ok = (c: boolean, m: string) => {
  console.log((c ? "PASS " : "FAIL ") + m);
  if (!c) process.exitCode = 1;
};

(async () => {
  const tpk = TpkDatabase.parse(new Uint8Array(fs.readFileSync("public/classdata.tpk")));
  const b = parseUnityBundle(createSampleUnityBundle(), "s.unity3d");
  ok(b.entries.length > 0, "bundle parsed " + b.entries.map((e) => e.name).join(","));

  const ent = b.entries.find((e) => e.isSerialized)!;
  const af = parseAssetsFile(ent.data, ent.name, tpk);
  ok(af.metadata.assetInfos.length === 4, "assets parsed " + af.metadata.assetInfos.length);
  ok(
    af.metadata.assetInfos.map((a) => `${a.pathId}:${a.classId}`).join(",") === "1:1,2:4,3:49,4:28",
    "sample v15 object-info pathId & classId exact"
  );

  for (const i of af.metadata.assetInfos) {
    try {
      const t = getTemplateForAsset(af, i, tpk);
      if (t) readAssetValueTree(af, i, t, tpk);
    } catch (e: unknown) {
      ok(false, "read " + i.pathId + " " + (e instanceof Error ? e.message : String(e)));
    }
  }

  const rebuilt = writeAssetsFile(af, [], tpk);
  const af2 = parseAssetsFile(rebuilt, ent.name, tpk);
  ok(af2.metadata.assetInfos.length === af.metadata.assetInfos.length, "assets write/reparse");

  const rebuiltBundle = buildUnityBundle(b, b.compressionType);
  const b2 = parseUnityBundle(rebuiltBundle, "s.unity3d");
  ok(b2.entries.length === b.entries.length, "bundle write/reparse");

  for (const [fmt, tol] of [
    [4, 0],
    [3, 0],
    [5, 0],
    [7, 12],
    [13, 20],
    [10, 48],
    [12, 48],
  ] as [number, number][]) {
    const w = 16,
      h = 16,
      px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        px[i] = x * 16;
        px[i + 1] = y * 16;
        px[i + 2] = 64 + x * 8;
        px[i + 3] = 255;
      }
    }
    try {
      const enc = encodeRGBAToTextureFormat(px, w, h, fmt);
      const dec = decodeTextureToRGBA(enc!, w, h, fmt);
      let diff = 0;
      if (dec) for (let i = 0; i < px.length; i++) diff = Math.max(diff, Math.abs(dec[i] - px[i]));
      ok(!!dec && diff <= tol, `tex fmt ${fmt} roundtrip maxdiff=${diff}`);
    } catch (e: unknown) {
      ok(false, `tex fmt ${fmt} ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Verify lossless PNG signature + zlib IDAT roundtrip back to exact RGBA
  const px = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < px.length; i++) px[i] = (i * 53) & 255;
  const png = await encodePng(px, 4, 4);
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8;
  let idat = new Uint8Array(0);
  while (pos + 8 <= png.length) {
    const len = dv.getUint32(pos);
    const type = String.fromCharCode(...png.subarray(pos + 4, pos + 8));
    if (type === "IDAT") idat = png.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
  }
  const inflated = new Uint8Array(zlib.inflateSync(idat));
  assert.equal(inflated.length, (4 * 4 + 1) * 4);
  for (let y = 0; y < 4; y++) {
    assert.deepEqual(
      Array.from(inflated.subarray(y * 17 + 1, y * 17 + 17)),
      Array.from(px.subarray(y * 16, y * 16 + 16))
    );
  }
  ok(true, "lossless PNG IDAT exact RGBA roundtrip");
})().catch((e) => {
  console.error("FAIL", e);
  process.exitCode = 1;
});
