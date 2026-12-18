import { BinaryWriter } from "./binary";
import { AssetValueNode, AssetsFile, AssetFileInfo, getTemplateForAsset } from "./assetsFile";
import { AssetValueType, TemplateField, TpkDatabase } from "./tpk";

function escapeDumpString(str: string): string {
  return str
    .replace(/\\/g, "\\\\")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function unescapeDumpString(str: string): string {
  let out = "";
  let esc = false;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (!esc && c === "\\") {
      esc = true;
      continue;
    }
    if (esc) {
      if (c === "\\") out += "\\";
      else if (c === "r") out += "\r";
      else if (c === "n") out += "\n";
      else out += c;
      esc = false;
    } else {
      out += c;
    }
  }
  return out;
}

export function dumpTextAsset(root: AssetValueNode): string {
  const lines: string[] = [];

  const recurse = (node: AssetValueNode, depth: number) => {
    const pad = " ".repeat(depth);
    const pad1 = " ".repeat(depth + 1);
    const pad2 = " ".repeat(depth + 2);
    const align =
      node.valueType === AssetValueType.String
        ? "1"
        : node.isAligned
          ? "1"
          : "0";

    if (node.isArray) {
      if (node.valueType === AssetValueType.ByteArray) {
        const bytes = node.bytes ?? new Uint8Array(0);
        lines.push(`${pad}${align} ${node.typeName} ${node.fieldName} (${bytes.length} items)`);
        lines.push(`${pad1}0 int size = ${bytes.length}`);
        for (let i = 0; i < bytes.length; i++) {
          lines.push(`${pad1}[${i}]`);
          lines.push(`${pad2}0 UInt8 data = ${bytes[i]}`);
        }
      } else {
        lines.push(`${pad}${align} ${node.typeName} ${node.fieldName} (${node.children.length} items)`);
        lines.push(`${pad1}0 int size = ${node.children.length}`);
        for (let i = 0; i < node.children.length; i++) {
          lines.push(`${pad1}[${i}]`);
          recurse(node.children[i], depth + 2);
        }
      }
      return;
    }

    if (node.valueType === AssetValueType.String) {
      lines.push(
        `${pad}1 ${node.typeName} ${node.fieldName} = "${escapeDumpString(String(node.value ?? ""))}"`
      );
      return;
    }

    if (node.valueType === AssetValueType.ManagedReferencesRegistry && node.managedRefs) {
      lines.push(`${pad}${align} ${node.typeName} ${node.fieldName}`);
      lines.push(`${pad1}0 int version = ${node.managedRefs.version}`);
      for (const ref of node.managedRefs.references) {
        lines.push(`${pad1}0 ReferencedObject data`);
        lines.push(`${pad2}0 SInt64 rid = ${ref.rid.toString()}`);
        lines.push(`${pad2}0 ReferencedManagedType type`);
        lines.push(`${pad2} 1 string class = "${escapeDumpString(ref.type.className)}"`);
        lines.push(`${pad2} 1 string ns = "${escapeDumpString(ref.type.namespace)}"`);
        lines.push(`${pad2} 1 string asm = "${escapeDumpString(ref.type.asmName)}"`);
        lines.push(`${pad2}0 ReferencedObjectData data`);
        for (const child of ref.data) recurse(child, depth + 3);
      }
      return;
    }

    if (node.valueType !== AssetValueType.None) {
      lines.push(`${pad}${align} ${node.typeName} ${node.fieldName} = ${String(node.value ?? 0)}`);
      return;
    }

    lines.push(`${pad}${align} ${node.typeName} ${node.fieldName}`);
    for (const child of node.children) {
      recurse(child, depth + 1);
    }
  };

  recurse(root, 0);
  return lines.join("\n");
}

export function dumpJsonAsset(root: AssetValueNode): string {
  const recurse = (node: AssetValueNode): unknown => {
    if (node.isArray) {
      if (node.valueType === AssetValueType.ByteArray) {
        return Array.from(node.bytes ?? []);
      }
      return node.children.map((c) => recurse(c));
    }
    if (node.valueType === AssetValueType.ManagedReferencesRegistry && node.managedRefs) {
      return {
        version: node.managedRefs.version,
        RefIds: node.managedRefs.references.map((ref) => {
          const dataObj: Record<string, unknown> = {};
          for (const c of ref.data) dataObj[c.fieldName] = recurse(c);
          return {
            rid: ref.rid.toString(),
            type: {
              class: ref.type.className,
              ns: ref.type.namespace,
              asm: ref.type.asmName,
            },
            data: dataObj,
          };
        }),
      };
    }
    if (node.valueType !== AssetValueType.None) {
      if (typeof node.value === "bigint") {
        // Keep exact integer precision safely
        const n = Number(node.value);
        return Number.isSafeInteger(n) ? n : node.value.toString();
      }
      return node.value;
    }
    const obj: Record<string, unknown> = {};
    for (const child of node.children) {
      obj[child.fieldName] = recurse(child);
    }
    return obj;
  };

  return JSON.stringify(recurse(root), null, 2);
}

export function importTextDump(text: string, bigEndian = false): Uint8Array {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const w = new BinaryWriter(2048, bigEndian);
  const alignStack: boolean[] = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line.trim()) continue;

    let depth = 0;
    while (depth < line.length && line[depth] === " ") depth++;

    if (line[depth] === "[") continue;

    while (depth < alignStack.length) {
      if (alignStack.pop()) w.align(4);
    }

    const align = line[depth] === "1";
    const rest = line.slice(depth + 2);
    const eqIdx = rest.indexOf("=");

    if (eqIdx !== -1) {
      const check = rest.slice(0, eqIdx);
      const valueStr = rest.slice(eqIdx + 1).trim();

      if (check.startsWith("int ") || check.startsWith("SInt32 ")) {
        w.writeInt32(parseInt(valueStr, 10) || 0);
      } else if (check.startsWith("float ")) {
        w.writeFloat32(parseFloat(valueStr) || 0);
      } else if (check.startsWith("bool ")) {
        w.writeBool(valueStr.toLowerCase() === "true" || valueStr === "1");
      } else if (check.startsWith("SInt64 ") || check.startsWith("long ")) {
        w.writeInt64(BigInt(valueStr || "0"));
      } else if (check.startsWith("string ")) {
        const firstQ = valueStr.indexOf('"');
        const lastQ = valueStr.lastIndexOf('"');
        if (firstQ === -1 || lastQ <= firstQ) {
          throw new Error(`Line ${lineIdx + 1}: invalid string literal`);
        }
        const raw = valueStr.slice(firstQ + 1, lastQ);
        w.writeCountStringInt32(unescapeDumpString(raw), true);
      } else if (check.startsWith("UInt8 ") || check.startsWith("unsigned char ")) {
        w.writeUInt8(parseInt(valueStr, 10) || 0);
      } else if (check.startsWith("unsigned int ") || check.startsWith("UInt32 ")) {
        w.writeUInt32(parseInt(valueStr, 10) >>> 0);
      } else if (check.startsWith("UInt16 ") || check.startsWith("unsigned short ")) {
        w.writeUInt16(parseInt(valueStr, 10) || 0);
      } else if (check.startsWith("SInt8 ") || check.startsWith("char ")) {
        w.writeInt8(parseInt(valueStr, 10) || 0);
      } else if (check.startsWith("SInt16 ") || check.startsWith("short ")) {
        w.writeInt16(parseInt(valueStr, 10) || 0);
      } else if (
        check.startsWith("UInt64 ") ||
        check.startsWith("FileSize ") ||
        check.startsWith("unsigned long long ")
      ) {
        w.writeUInt64(BigInt(valueStr || "0"));
      } else if (check.startsWith("double ")) {
        w.writeFloat64(parseFloat(valueStr) || 0);
      } else {
        throw new Error(`Line ${lineIdx + 1}: unknown primitive type "${check}"`);
      }

      if (align) w.align(4);
    } else {
      alignStack.push(align);
    }
  }

  while (alignStack.length > 0) {
    if (alignStack.pop()) w.align(4);
  }

  return w.toUint8Array();
}

export function importJsonDump(
  jsonText: string,
  template: TemplateField,
  bigEndian = false
): Uint8Array {
  const parsed = JSON.parse(jsonText);
  const w = new BinaryWriter(2048, bigEndian);

  const writeTpl = (tpl: TemplateField, val: unknown) => {
    let align = tpl.isAligned;

    if (tpl.isArray) {
      if (tpl.valueType === AssetValueType.ByteArray) {
        if (!Array.isArray(val)) {
          throw new Error(`Expected byte array for ${tpl.fieldName}`);
        }
        w.writeInt32(val.length);
        const bytes = new Uint8Array(val.length);
        for (let i = 0; i < val.length; i++) bytes[i] = Number(val[i]) & 0xff;
        w.writeBytes(bytes);
        if (align || tpl.children[1]?.isAligned) w.align(4);
        return;
      }
      if (!Array.isArray(val)) {
        throw new Error(`Expected array for ${tpl.fieldName}`);
      }
      const elemTpl = tpl.children[1];
      w.writeInt32(val.length);
      for (const item of val) writeTpl(elemTpl, item);
      if (align) w.align(4);
      return;
    }

    if (tpl.valueType === AssetValueType.String) {
      w.writeCountStringInt32(String(val ?? ""), true);
      return;
    }

    if (tpl.valueType === AssetValueType.ManagedReferencesRegistry) {
      throw new Error("SerializeReference JSON import is not supported; use Text Dump edit.");
    }

    if (tpl.valueType !== AssetValueType.None) {
      switch (tpl.valueType) {
        case AssetValueType.Bool:
          w.writeBool(Boolean(val));
          break;
        case AssetValueType.Int8:
          w.writeInt8(Number(val ?? 0));
          break;
        case AssetValueType.UInt8:
          w.writeUInt8(Number(val ?? 0));
          break;
        case AssetValueType.Int16:
          w.writeInt16(Number(val ?? 0));
          break;
        case AssetValueType.UInt16:
          w.writeUInt16(Number(val ?? 0));
          break;
        case AssetValueType.Int32:
          w.writeInt32(Number(val ?? 0));
          break;
        case AssetValueType.UInt32:
          w.writeUInt32(Number(val ?? 0));
          break;
        case AssetValueType.Int64:
          w.writeInt64(BigInt((val as string | number) ?? 0));
          break;
        case AssetValueType.UInt64:
          w.writeUInt64(BigInt((val as string | number) ?? 0));
          break;
        case AssetValueType.Float:
          w.writeFloat32(Number(val ?? 0));
          break;
        case AssetValueType.Double:
          w.writeFloat64(Number(val ?? 0));
          break;
      }
      if (align) w.align(4);
      return;
    }

    if (typeof val !== "object" || val === null) {
      throw new Error(`Expected object for ${tpl.fieldName}`);
    }
    const rec = val as Record<string, unknown>;
    for (const child of tpl.children) {
      if (!(child.fieldName in rec)) {
        throw new Error(`Missing field "${child.fieldName}" in ${tpl.typeName} ${tpl.fieldName}`);
      }
      writeTpl(child, rec[child.fieldName]);
    }
    if (align) w.align(4);
  };

  writeTpl(template, parsed);
  return w.toUint8Array();
}

export function getRawAssetBytes(af: AssetsFile, info: AssetFileInfo): Uint8Array {
  const start = Number(info.absoluteByteStart);
  return af.bytes.slice(start, start + info.byteSize);
}

export function getAssetTemplateSafe(
  af: AssetsFile,
  info: AssetFileInfo,
  tpk?: TpkDatabase | null
): TemplateField | null {
  return getTemplateForAsset(af, info, tpk, false);
}
