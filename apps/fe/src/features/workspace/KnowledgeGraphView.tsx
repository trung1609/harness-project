'use client';

import { Network, RefreshCw, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
} from '../notes/notes-api';

interface KnowledgeGraphViewProps {
  open: boolean;
  loading: boolean;
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  onClose: () => void;
  onRefresh: () => void;
  onOpenNote: (noteId: string) => void;
  onOpenTaskId: (taskId: string) => void;
}

interface PositionedNode extends KnowledgeGraphNode {
  x: number;
  y: number;
  radius: number;
}

/**
 * Deterministic radial-ring layout by node kind (tags inner, notes middle, tasks outer)
 * so the SVG graph renders smoothly without external force-physics dependencies.
 */
function layoutNodes(nodes: KnowledgeGraphNode[]): Map<string, PositionedNode> {
  const width = 920;
  const height = 560;
  const cx = width / 2;
  const cy = height / 2;

  const tags = nodes.filter((n) => n.kind === 'tag');
  const notes = nodes.filter((n) => n.kind === 'note');
  const tasks = nodes.filter((n) => n.kind === 'task');

  const placed = new Map<string, PositionedNode>();

  const placeRing = (
    list: KnowledgeGraphNode[],
    rx: number,
    ry: number,
    radius: number,
    phaseOffset: number,
  ) => {
    const count = Math.max(1, list.length);
    list.forEach((node, idx) => {
      const angle = phaseOffset + (idx / count) * Math.PI * 2;
      placed.set(node.id, {
        ...node,
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        radius,
      });
    });
  };

  placeRing(tags, 115, 78, 13, -Math.PI / 2);
  placeRing(notes, 250, 165, 11, -Math.PI / 3);
  placeRing(tasks, 390, 235, 9, 0);

  return placed;
}

export function KnowledgeGraphView({
  open,
  loading,
  nodes,
  edges,
  onClose,
  onRefresh,
  onOpenNote,
  onOpenTaskId,
}: KnowledgeGraphViewProps) {
  const [showTasks, setShowTasks] = useState(true);
  const [showTags, setShowTags] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const visibleNodes = useMemo(
    () =>
      nodes.filter(
        (n) =>
          n.kind === 'note' ||
          (n.kind === 'task' && showTasks) ||
          (n.kind === 'tag' && showTags),
      ),
    [nodes, showTasks, showTags],
  );

  const visibleIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes],
  );

  const visibleEdges = useMemo(
    () => edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target)),
    [edges, visibleIds],
  );

  const positioned = useMemo(() => layoutNodes(visibleNodes), [visibleNodes]);

  if (!open) return null;

  const connectedToHovered = new Set<string>();
  if (hoveredId) {
    connectedToHovered.add(hoveredId);
    for (const e of visibleEdges) {
      if (e.source === hoveredId) connectedToHovered.add(e.target);
      if (e.target === hoveredId) connectedToHovered.add(e.source);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bản đồ tri thức cá nhân"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-[var(--surface-card)] shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              <Network className="h-4.5 w-4.5" strokeWidth={2} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Bản đồ Tri thức cá nhân
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {visibleNodes.length} mục · {visibleEdges.length} liên kết (nhấn vào node để mở)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={showTasks}
                onChange={(e) => setShowTasks(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-blue-600"
              />
              Công việc
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={showTags}
                onChange={(e) => setShowTags(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-blue-600"
              />
              Thẻ
            </label>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={2} />
              Làm mới
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng bản đồ tri thức"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </header>

        <div className="relative flex-1 overflow-auto bg-slate-50/70 p-3 dark:bg-slate-950/70">
          {visibleNodes.length === 0 ? (
            <div className="flex h-80 items-center justify-center text-sm text-slate-400">
              {loading
                ? 'Đang xây dựng bản đồ tri thức...'
                : 'Chưa có đủ ghi chú, công việc hoặc thẻ để hiển thị đồ thị.'}
            </div>
          ) : (
            <svg
              viewBox="0 0 920 560"
              className="mx-auto h-auto max-h-[68vh] w-full select-none"
            >
              {/* Edges */}
              {visibleEdges.map((edge, idx) => {
                const src = positioned.get(edge.source);
                const dst = positioned.get(edge.target);
                if (!src || !dst) return null;
                const dimmed =
                  hoveredId !== null &&
                  edge.source !== hoveredId &&
                  edge.target !== hoveredId;
                const stroke =
                  edge.kind === 'semantic'
                    ? '#2563eb'
                    : edge.kind === 'task_note'
                      ? '#10b981'
                      : '#94a3b8';
                return (
                  <line
                    key={`${edge.source}-${edge.target}-${idx}`}
                    x1={src.x}
                    y1={src.y}
                    x2={dst.x}
                    y2={dst.y}
                    stroke={stroke}
                    strokeWidth={edge.kind === 'semantic' ? 2 : 1.3}
                    strokeDasharray={edge.kind === 'semantic' ? '4 3' : undefined}
                    opacity={dimmed ? 0.14 : edge.kind === 'semantic' ? 0.85 : 0.45}
                  />
                );
              })}

              {/* Nodes */}
              {Array.from(positioned.values()).map((node) => {
                const dimmed =
                  hoveredId !== null && !connectedToHovered.has(node.id);
                const fill =
                  node.kind === 'note'
                    ? '#2563eb'
                    : node.kind === 'task'
                      ? '#10b981'
                      : '#f59e0b';
                const rawId = node.id.split(':')[1] ?? '';

                return (
                  <g
                    key={node.id}
                    opacity={dimmed ? 0.22 : 1}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => {
                      if (node.kind === 'note') {
                        onClose();
                        onOpenNote(rawId);
                      } else if (node.kind === 'task') {
                        onClose();
                        onOpenTaskId(rawId);
                      }
                    }}
                  >
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={node.radius}
                      fill={fill}
                      stroke="#ffffff"
                      strokeWidth={2}
                    />
                    <text
                      x={node.x}
                      y={node.y + node.radius + 13}
                      textAnchor="middle"
                      className="fill-slate-700 text-[10px] font-medium dark:fill-slate-200"
                    >
                      {node.label.length > 22
                        ? `${node.label.slice(0, 20)}…`
                        : node.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Ghi chú
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Công việc
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Thẻ
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed border-blue-600" />
              Liên kết ngữ nghĩa AI
            </span>
          </div>
          <span>Nhấp vào node Ghi chú hoặc Công việc để mở trực tiếp</span>
        </footer>
      </div>
    </div>
  );
}
