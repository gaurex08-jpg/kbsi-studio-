"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, ArrowUpRight } from "lucide-react";
import { AssetValueNode, getChildField } from "@/lib/unity/assetsFile";
import { AssetValueType } from "@/lib/unity/tpk";

function isPPtrNode(node: AssetValueNode): boolean {
  return (
    node.typeName.startsWith("PPtr<") &&
    node.children.length >= 2 &&
    Boolean(getChildField(node, "m_FileID")) &&
    Boolean(getChildField(node, "m_PathID"))
  );
}

function TreeBranch({
  node,
  depth,
  defaultOpen,
  onVisitPPtr,
}: {
  node: AssetValueNode;
  depth: number;
  defaultOpen: boolean;
  onVisitPPtr?: (fileId: number, pathId: bigint) => void;
}) {
  const [open, setOpen] = useState(defaultOpen || depth < 1);
  const hasChildren =
    node.children.length > 0 ||
    (node.valueType === AssetValueType.ManagedReferencesRegistry &&
      (node.managedRefs?.references.length ?? 0) > 0);
  const pptr = isPPtrNode(node);

  const renderValue = () => {
    if (node.valueType === AssetValueType.ByteArray) {
      const len = node.bytes?.length ?? 0;
      const preview = Array.from(node.bytes?.subarray(0, 16) ?? [])
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");
      return (
        <span className="font-mono-apple text-[11px] text-[var(--mut)]">
          [{len} bytes{len > 0 ? `: ${preview}${len > 16 ? " …" : ""}` : ""}]
        </span>
      );
    }
    if (node.valueType === AssetValueType.Array) {
      return (
        <span className="font-mono-apple text-[11px] text-[var(--mut)]">
          ({node.children.length} items)
        </span>
      );
    }
    if (node.valueType === AssetValueType.String) {
      return (
        <span className="font-mono-apple text-xs text-[var(--tree-string)]">
          &quot;{String(node.value ?? "")}&quot;
        </span>
      );
    }
    if (node.valueType !== AssetValueType.None && node.valueType !== AssetValueType.ManagedReferencesRegistry) {
      return (
        <span className="font-mono-apple text-xs font-medium text-[var(--tree-value)]">
          {String(node.value ?? "")}
        </span>
      );
    }
    return null;
  };

  return (
    <div className="select-text">
      <div
        onClick={() => hasChildren && setOpen(!open)}
        className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs hover:bg-[var(--card-hover)] ${
          hasChildren ? "cursor-pointer" : ""
        }`}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
      >
        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--mut)]">
          {hasChildren ? (
            open ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )
          ) : (
            <span className="h-1 w-1 rounded-full bg-[var(--line-strong)]" />
          )}
        </span>

        <span className="font-mono-apple text-[11px] font-medium text-[var(--tree-type)]">
          {node.typeName}
        </span>
        <span className="font-mono-apple text-xs font-semibold text-[var(--tree-field)]">
          {node.fieldName}
        </span>

        {node.valueType !== AssetValueType.None &&
          node.valueType !== AssetValueType.Array &&
          node.valueType !== AssetValueType.ByteArray && (
            <span className="text-[var(--mut)]">=</span>
          )}

        {renderValue()}

        {pptr && onVisitPPtr && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const fid = Number(getChildField(node, "m_FileID")?.value ?? 0);
              const pid = BigInt(
                (getChildField(node, "m_PathID")?.value as string | number | bigint) ?? 0
              );
              if (pid !== 0n) onVisitPPtr(fid, pid);
            }}
            className="ml-2 inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400"
          >
            Visit Asset
            <ArrowUpRight className="h-3 w-3" />
          </button>
        )}
      </div>

      {open && hasChildren && (
        <div>
          {node.children.map((child, idx) => (
            <TreeBranch
              key={`${child.fieldName}-${idx}`}
              node={child}
              depth={depth + 1}
              defaultOpen={defaultOpen}
              onVisitPPtr={onVisitPPtr}
            />
          ))}
          {node.managedRefs?.references.map((ref, idx) => (
            <div key={`ref-${idx}`} style={{ paddingLeft: `${(depth + 1) * 14 + 6}px` }}>
              <div className="py-0.5 font-mono-apple text-[11px] text-emerald-500">
                [{idx}] rid={ref.rid.toString()} · {ref.type.namespace ? `${ref.type.namespace}.` : ""}
                {ref.type.className} ({ref.type.asmName})
              </div>
              {ref.data.map((d, di) => (
                <TreeBranch
                  key={`refd-${di}`}
                  node={d}
                  depth={depth + 2}
                  defaultOpen={defaultOpen}
                  onVisitPPtr={onVisitPPtr}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AssetDataTree({
  root,
  onVisitPPtr,
}: {
  root: AssetValueNode | null;
  onVisitPPtr?: (fileId: number, pathId: bigint) => void;
}) {
  const [expandGen, setExpandGen] = useState(0);
  const [expandAll, setExpandAll] = useState(false);

  if (!root) {
    return (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-6 text-center text-xs text-[var(--mut)]">
        Asset could not be deserialized with the current TypeTree or TPK ClassDatabase.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setExpandAll(true);
            setExpandGen((g) => g + 1);
          }}
          className="btn-surface rounded-lg px-2.5 py-1 text-[11px]"
        >
          Expand All
        </button>
        <button
          type="button"
          onClick={() => {
            setExpandAll(false);
            setExpandGen((g) => g + 1);
          }}
          className="btn-surface rounded-lg px-2.5 py-1 text-[11px]"
        >
          Collapse All
        </button>
      </div>
      <div
        key={expandGen}
        className="max-h-[60vh] overflow-auto rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3"
      >
        <TreeBranch
          node={root}
          depth={0}
          defaultOpen={expandAll}
          onVisitPPtr={onVisitPPtr}
        />
      </div>
    </div>
  );
}
