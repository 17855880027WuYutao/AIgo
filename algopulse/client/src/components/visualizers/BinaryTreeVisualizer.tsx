import React from 'react';
import type { BinaryTreeNodeData, TraceStep } from '../../types';

interface Props {
  step: TraceStep | null;
}

interface TreeLayoutItem {
  id: string;
  val: number | string;
  is_active: boolean;
  x: number;
  y: number;
  parentX?: number;
  parentY?: number;
}

export const BinaryTreeVisualizer: React.FC<Props> = ({ step }) => {
  const root = step?.binary_tree;

  if (!root) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-400">
        当前二叉树为空（None）
      </div>
    );
  }

  const items: TreeLayoutItem[] = [];

  function layout(
    node: BinaryTreeNodeData | null,
    x: number,
    y: number,
    spread: number,
    parentX?: number,
    parentY?: number
  ) {
    if (!node) return;
    items.push({
      id: node.id,
      val: node.val,
      is_active: node.is_active,
      x,
      y,
      parentX,
      parentY,
    });
    layout(node.left, x - spread, y + 66, Math.max(36, spread * 0.55), x, y);
    layout(node.right, x + spread, y + 66, Math.max(36, spread * 0.55), x, y);
  }

  layout(root, 240, 44, 105);
  const maxY = Math.max(220, ...items.map((i) => i.y + 45));

  return (
    <div className="flex h-full flex-col justify-between p-3">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>节点数: {items.length}</span>
        <span className="text-cyan-300">青色光环表示当前递归访问节点</span>
      </div>

      <div className="my-auto overflow-auto">
        <svg width={480} height={maxY} className="mx-auto">
          {items.map((item) =>
            item.parentX !== undefined && item.parentY !== undefined ? (
              <line
                key={`e-${item.id}`}
                x1={item.parentX}
                y1={item.parentY}
                x2={item.x}
                y2={item.y}
                stroke="#475569"
                strokeWidth={1.8}
              />
            ) : null
          )}

          {items.map((item) => (
            <g key={item.id}>
              {item.is_active && (
                <circle
                  cx={item.x}
                  cy={item.y}
                  r={25}
                  fill="rgba(34,211,238,0.14)"
                  stroke="#22D3EE"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                />
              )}
              <circle
                cx={item.x}
                cy={item.y}
                r={19}
                fill={item.is_active ? '#0E7490' : '#1E293B'}
                stroke={item.is_active ? '#22D3EE' : '#64748B'}
                strokeWidth={2}
              />
              <text
                x={item.x}
                y={item.y + 5}
                textAnchor="middle"
                fill="#F8FAFC"
                fontSize={13}
                fontWeight="bold"
              >
                {String(item.val)}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
};
