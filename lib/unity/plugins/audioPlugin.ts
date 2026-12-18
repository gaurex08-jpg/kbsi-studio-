import { BinaryReader, BinaryWriter } from "../binary";
import { AssetValueNode, getChildField } from "../assetsFile";
import { BundleEntry } from "../bundle";

export interface AudioClipInfo {
  name: string;
  compressionFormat: number;
  formatLabel: string;
  channels: number;
  frequency: number;
  lengthSec: number;
  sourcePath: string;
  offset: number;
  size: number;
  rawBytes: Uint8Array | null;
}

const COMPRESSION_FORMAT_LABELS: Record<number, { label: string; ext: string }> = {
  0: { label: "PCM", ext: "wav" },
  1: { label: "Vorbis", ext: "ogg" },
  2: { label: "ADPCM", ext: "wav" },
  3: { label: "MP3", ext: "mp3" },
  4: { label: "VAG", ext: "dat" },
  5: { label: "HEVAG", ext: "dat" },
  6: { label: "XMA", ext: "dat" },
  7: { label: "AAC", ext: "aac" },
  8: { label: "GCADPCM", ext: "wav" },
  9: { label: "ATRAC9", ext: "dat" },
};

export function extractAudioClipInfo(
  node: AssetValueNode,
  bundleEntries?: BundleEntry[],
  externalRes?: Map<string, Uint8Array>
): AudioClipInfo {
  const name = String(getChildField(node, "m_Name")?.value ?? "AudioClip");
  const compressionFormat = Number(getChildField(node, "m_CompressionFormat")?.value ?? 0);
  const channels = Number(getChildField(node, "m_Channels")?.value ?? 2);
  const frequency = Number(getChildField(node, "m_Frequency")?.value ?? 44100);
  const lengthSec = Number(getChildField(node, "m_Length")?.value ?? 0);

  const res = getChildField(node, "m_Resource");
  const sourcePath = String(getChildField(res, "m_Source")?.value ?? "");
  const offset = Number(getChildField(res, "m_Offset")?.value ?? 0);
  const size = Number(getChildField(res, "m_Size")?.value ?? 0);

  let rawBytes: Uint8Array | null = null;
  const embedded = getChildField(node, "m_AudioData");
  if (embedded?.bytes && embedded.bytes.length > 0) {
    rawBytes = embedded.bytes;
  } else if (size > 0 && sourcePath) {
    const cleanName = sourcePath.replace(/^archive:\/\//i, "").split("/").pop() || sourcePath;
    if (bundleEntries) {
      const found = bundleEntries.find(
        (e) => e.name === cleanName || e.name.endsWith("/" + cleanName)
      );
      if (found) rawBytes = found.data.slice(offset, offset + size);
    }
    if (!rawBytes && externalRes) {
      const ext = externalRes.get(cleanName);
      if (ext) rawBytes = ext.slice(offset, offset + size);
    }
  }

  return {
    name,
    compressionFormat,
    formatLabel: COMPRESSION_FORMAT_LABELS[compressionFormat]?.label ?? "Unknown",
    channels,
    frequency,
    lengthSec,
    sourcePath,
    offset,
    size,
    rawBytes,
  };
}

// Rebuilds PCM / WAV / MP3 / OGG out of Unity's FSB5 audio container when possible
export function extractPlayableAudio(info: AudioClipInfo): {
  bytes: Uint8Array;
  ext: string;
  mime: string;
} | null {
  const raw = info.rawBytes;
  if (!raw || raw.length < 4) return null;

  const sig = new TextDecoder("ascii").decode(raw.subarray(0, 4));
  if (sig === "RIFF") {
    return { bytes: raw, ext: "wav", mime: "audio/wav" };
  }
  if (sig === "OggS") {
    return { bytes: raw, ext: "ogg", mime: "audio/ogg" };
  }
  if (sig === "ID3" || (raw[0] === 0xff && (raw[1] & 0xe0) === 0xe0)) {
    return { bytes: raw, ext: "mp3", mime: "audio/mpeg" };
  }

  if (sig === "FSB5") {
    const r = new BinaryReader(raw, false);
    r.seek(4);
    const version = r.readInt32();
    const numSamples = r.readInt32();
    const sampleHeaderSize = r.readInt32();
    const nameTableSize = r.readInt32();
    const dataSize = r.readInt32();
    const mode = r.readInt32(); // 1=PCM8, 2=PCM16, 3=PCM24, 4=PCM32, 5=PCMFLOAT, 11=MPEG, 15=VORBIS

    const baseHeaderSize = version === 0 ? 64 : 60;
    const dataStart = baseHeaderSize + sampleHeaderSize + nameTableSize;

    // Parse first sample header for frequency & channels
    let freq = info.frequency || 44100;
    let chans = info.channels || 2;
    if (numSamples > 0 && sampleHeaderSize >= 8) {
      r.seek(baseHeaderSize);
      const packed = r.readUInt64();
      const freqIdx = Number((packed >> 1n) & 0xfn);
      const chIdx = Number((packed >> 5n) & 0x1n);
      const FSB_FREQS = [4000, 8000, 11000, 11025, 16000, 22050, 24000, 32000, 44100, 48000];
      if (freqIdx < FSB_FREQS.length) freq = FSB_FREQS[freqIdx];
      chans = chIdx === 1 ? 2 : 1;
    }

    const payload = raw.subarray(dataStart, Math.min(raw.length, dataStart + dataSize));
    if (mode >= 1 && mode <= 5) {
      const bitsPerSample = mode === 1 ? 8 : mode === 2 ? 16 : mode === 3 ? 24 : 32;
      const audioFormat = mode === 5 ? 3 : 1;
      const w = new BinaryWriter(44 + payload.length, false);
      w.writeFixedString("RIFF");
      w.writeUInt32(36 + payload.length);
      w.writeFixedString("WAVE");
      w.writeFixedString("fmt ");
      w.writeUInt32(16);
      w.writeUInt16(audioFormat);
      w.writeUInt16(chans);
      w.writeUInt32(freq);
      w.writeUInt32((freq * chans * bitsPerSample) / 8);
      w.writeUInt16((chans * bitsPerSample) / 8);
      w.writeUInt16(bitsPerSample);
      w.writeFixedString("data");
      w.writeUInt32(payload.length);
      w.writeBytes(payload);
      return { bytes: w.toUint8Array(), ext: "wav", mime: "audio/wav" };
    }
    if (mode === 11) {
      return { bytes: payload, ext: "mp3", mime: "audio/mpeg" };
    }
    return { bytes: raw, ext: "fsb5", mime: "application/octet-stream" };
  }

  const fallbackExt = COMPRESSION_FORMAT_LABELS[info.compressionFormat]?.ext ?? "dat";
  return { bytes: raw, ext: fallbackExt, mime: "application/octet-stream" };
}
