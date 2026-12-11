import React from 'react';
import type { RecursionNodeData, TraceStep } from '../../types';

interface Props {
  step: TraceStep | null;
}

interface PositionedNode {
  node: RecursionNodeData;
  x: number;
  y: number;
}

export const RecursionTreeVisualizer: React.FC<Props> = ({ step }) => {
  const nodes = step?.recursion_tree || [];

  if (nodes.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-400">
        点击「运行并追踪」查看实时递归调用树展开过程
      </div>
    );
  }

  // Cap display at 31 nodes for crisp layout
  const visibleNodes = nodes.slice(0, 31);
  const childrenMap: Record<string, RecursionNodeData[]> = {};
  let root: RecursionNodeData | null = null;

  for (const n of visibleNodes) {
    if (!n.parent_id) {
      root = n;
    } else {
      if (!childrenMap[n.parent_id]) childrenMap[n.parent_id] = [];
      childrenMap[n.parent_id].push(n);
    }
  }

  const positions: Record<string, PositionedNode> = {};
  let leafCounter = 0;

  function assignLayout(node: RecursionNodeData, depth: number): number {
    const children = childrenMap[node.id] || [];
    const y = 42 + depth * 64;
    if (children.length === 0) {
      const x = 60 + leafCounter * 92;
      leafCounter += 1;
      positions[node.id] = { node, x, y };
      return x;
    }
    const childXs = children.map((c) => assignLayout(c, depth + 1));
    const avgX = childXs.reduce((a, b) => a + b, 0) / childXs.length;
    positions[node.id] = { node, x: avgX, y };
    return avgX;
  }

  if (root) {
    assignLayout(root, 0);
  }

  const allPos = Object.values(positions);
  const maxX = Math.max(460, ...allPos.map((p) => p.x + 70));
  const maxY = Math.max(240, ...allPos.map((p) => p.y + 50));

  return (
    <div className="flex h-full flex-col justify-between p-3">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>已展开调用节点: {nodes.length}{nodes.length > 31 ? ' (仅展示前 31 个)' : ''}</span>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-cyan-400" /> 执行中
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" /> 已返回
          </span>
        </div>
      </div>

      <div className="my-auto overflow-auto">
        <svg width={maxX} height={maxY} className="mx-auto">
          {/* Edges */}
          {allPos.map(({ node, x, y }) => {
            if (!node.parent_id || !positions[node.parent_id]) return null;
            const parent = positions[node.parent_id];
            return (
              <line
                key={`${parent.node.id}-${node.id}`}
                x1={parent.x}
                y1={parent.y + 18}
                x2={x}
                y2={y - 18}
                stroke="#475569"
                strokeWidth={1.6}
              />
            );
          })}

          {/* Nodes */}
          {allPos.map(({ node, x, y }) => {
            const isDone = node.status === 'done';
            return (
              <g key={node.id}>
                <rect
                  x={x - 38}
                  y={y - 18}
                  width={76}
                  height={36}
                  rx={8}
                  fill={isDone ? 'rgba(16,185,129,0.16)' : 'rgba(34,211,238,0.18)'}
                  stroke={isDone ? '#34D399' : '#22D3EE'}
                  strokeWidth={1.6}
                />
                <text
                  x={x}
                  y={y - 1}
                  textAnchor="middle"
                  fill="#F1F5F9"
                  fontSize={11}
                  fontFamily="monospace"
                >
                  {node.args}
                </text>
                <text
                  x={x}
                  y={y + 12}
                  textAnchor="middle"
                  fill={isDone ? '#6EE7B7' : '#67E8F9'}
                  fontSize={10}
                  fontFamily="monospace"
                >
                  {isDone ? `=> ${String(node.ret)}` : 'running'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
