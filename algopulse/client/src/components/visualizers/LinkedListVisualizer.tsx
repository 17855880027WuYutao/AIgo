import React from 'react';
import type { TraceStep } from '../../types';

interface Props {
  step: TraceStep | null;
}

const PTR_BADGE_COLORS: Record<string, string> = {
  head: '#94A3B8',
  prev: '#818CF8',
  curr: '#22D3EE',
  nxt: '#34D399',
  next_node: '#34D399',
};

export const LinkedListVisualizer: React.FC<Props> = ({ step }) => {
  const graph = step?.linked_list;
  const nodes = graph?.nodes || [];
  const pointers = graph?.pointers || {};

  if (nodes.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-400">
        当前链表为空（None）
      </div>
    );
  }

  const nodeSpacing = 124;
  const startX = 70;
  const centerY = 120;
  const svgWidth = Math.max(460, startX + nodes.length * nodeSpacing + 40);

  const posById: Record<string, { x: number; y: number; idx: number }> = {};
  nodes.forEach((n, idx) => {
    posById[n.id] = { x: startX + idx * nodeSpacing, y: centerY, idx };
  });

  // Group pointers by target node id
  const ptrsByNode: Record<string, string[]> = {};
  const nullPtrs: string[] = [];
  for (const [pname, nid] of Object.entries(pointers)) {
    if (nid && posById[nid]) {
      if (!ptrsByNode[nid]) ptrsByNode[nid] = [];
      ptrsByNode[nid].push(pname);
    } else if (nid === null) {
      nullPtrs.push(pname);
    }
  }

  // Detect severed head/tail disconnection: if curr exists and has no next while there are unvisited nodes
  const currId = pointers.curr;
  const currNode = nodes.find((n) => n.id === currId);
  const hasBackwardOrSelfLink = nodes.some((n) => {
    if (!n.next_id || !posById[n.next_id]) return false;
    return posById[n.next_id].idx <= posById[n.id].idx;
  });

  return (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>节点数: {nodes.length}</span>
        <div className="flex flex-wrap gap-2">
          {nullPtrs.map((p) => (
            <span
              key={p}
              className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] text-slate-400"
            >
              {p} = None
            </span>
          ))}
        </div>
      </div>

      <div className="my-auto overflow-x-auto py-4">
        <svg width={svgWidth} height={220} className="mx-auto">
          <defs>
            <marker id="arrow-cyan" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 Z" fill="#22D3EE" />
            </marker>
            <marker id="arrow-indigo" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 Z" fill="#818CF8" />
            </marker>
          </defs>

          {/* Edges */}
          {nodes.map((n) => {
            if (!n.next_id || !posById[n.next_id]) return null;
            const from = posById[n.id];
            const to = posById[n.next_id];
            const isBackward = to.idx < from.idx;
            const isAdjacentForward = to.idx === from.idx + 1;

            if (isAdjacentForward) {
              return (
                <line
                  key={`${n.id}->${n.next_id}`}
                  x1={from.x + 32}
                  y1={from.y}
                  x2={to.x - 36}
                  y2={to.y}
                  stroke="#22D3EE"
                  strokeWidth={2}
                  markerEnd="url(#arrow-cyan)"
                />
              );
            }

            const curveY = isBackward ? from.y + 58 : from.y - 58;
            return (
              <path
                key={`${n.id}->${n.next_id}`}
                d={`M ${from.x} ${from.y + (isBackward ? 22 : -22)} Q ${(from.x + to.x) / 2} ${curveY} ${to.x} ${to.y + (isBackward ? 24 : -24)}`}
                fill="none"
                stroke="#818CF8"
                strokeWidth={2}
                markerEnd="url(#arrow-indigo)"
              />
            );
          })}

          {/* Nodes */}
          {nodes.map((n) => {
            const pos = posById[n.id];
            const ptrs = ptrsByNode[n.id] || [];
            const isCurr = ptrs.includes('curr');
            return (
              <g key={n.id}>
                {/* Pointer tags above node */}
                {ptrs.map((p, pidx) => (
                  <g key={p} transform={`translate(${pos.x}, ${pos.y - 42 - pidx * 22})`}>
                    <rect
                      x={-26}
                      y={-12}
                      width={52}
                      height={18}
                      rx={5}
                      fill="rgba(15,23,42,0.9)"
                      stroke={PTR_BADGE_COLORS[p] || '#64748B'}
                      strokeWidth={1.2}
                    />
                    <text
                      x={0}
                      y={1}
                      textAnchor="middle"
                      fill={PTR_BADGE_COLORS[p] || '#CBD5E1'}
                      fontSize={11}
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {p}
                    </text>
                  </g>
                ))}

                {/* Node box */}
                <rect
                  x={pos.x - 30}
                  y={pos.y - 22}
                  width={60}
                  height={44}
                  rx={10}
                  fill={isCurr ? 'rgba(34,211,238,0.18)' : 'rgba(30,41,59,0.9)'}
                  stroke={isCurr ? '#22D3EE' : '#475569'}
                  strokeWidth={isCurr ? 2 : 1.5}
                />
                <text
                  x={pos.x}
                  y={pos.y + 5}
                  textAnchor="middle"
                  fill="#F8FAFC"
                  fontSize={15}
                  fontWeight="bold"
                >
                  {String(n.val)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="text-center text-xs text-slate-400">
        {hasBackwardOrSelfLink && currNode && !pointers.nxt && (
          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-300">
            提示：观察指针指向变化，确保后继节点引用未丢失
          </span>
        )}
      </div>
    </div>
  );
};
