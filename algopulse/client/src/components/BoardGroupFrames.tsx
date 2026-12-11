import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Group } from 'lucide-react';
import type { FunctionGroup } from './canvasBoard';
import { BOARD_GEOMETRY_EVENT, frameMotionLayer, previewBoardMove } from './boardMotion';

type Offset = { x: number; y: number };
type Bounds = Offset & { width: number; height: number };
type Drag = { group: FunctionGroup; pointerId: number; start: Offset; scale: number; extend: boolean;
  scene: HTMLElement; layers: HTMLElement[]; next?: Offset };

export function BoardGroupFrames({ groups, selection, revision, onSelect, onMove, onRename }: {
  groups: FunctionGroup[]; selection: string[]; revision: string;
  onSelect: (group: FunctionGroup, extend: boolean) => void;
  onMove: (group: FunctionGroup, offset: Offset) => void;
  onRename: (group: FunctionGroup, name: string) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>();
  const frame = useRef<number>();
  const [rectangles, setRectangles] = useState<Record<string, Bounds>>({});
  const [renaming, setRenaming] = useState<string>();
  const cancelRename = useRef(false);

  useLayoutEffect(() => {
    const scene = layer.current?.parentElement;
    if (!scene || !groups.length) return;
    const members = [...scene.querySelectorAll<HTMLElement>('.board-frame[data-component]')];
    const wireLayer = scene.querySelector('.board-wires');
    let wireFrame = 0;
    const measure = () => {
      const origin = scene.getBoundingClientRect();
      const scale = origin.width / scene.clientWidth || 1;
      const boxes = new Map(members.map((element) => {
        const box = element.getBoundingClientRect();
        return [element.dataset.component, { x: (box.left - origin.left) / scale, y: (box.top - origin.top) / scale,
          width: box.width / scale, height: box.height / scale }];
      }));
      const wires = [...(wireLayer?.querySelectorAll<SVGPathElement>('.board-wire[data-from][data-to]') ?? [])];
      setRectangles(Object.fromEntries(groups.flatMap(({ id, members }) => {
        const contained = members.flatMap((member) => boxes.get(member) ?? []);
        if (contained.length < 2) return [];
        const ids = new Set(members);
        for (const wire of wires) {
          if (ids.has(wire.dataset.from ?? '') && ids.has(wire.dataset.to ?? '')) contained.push(wire.getBBox());
        }
        const x = Math.min(...contained.map((box) => box.x));
        const y = Math.min(...contained.map((box) => box.y));
        const right = Math.max(...contained.map((box) => box.x + box.width));
        const bottom = Math.max(...contained.map((box) => box.y + box.height));
        return [[id, { x, y, width: right - x, height: bottom - y }]];
      })));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scene);
    members.forEach((member) => observer.observe(member));
    const wireObserver = new MutationObserver(() => {
      cancelAnimationFrame(wireFrame);
      wireFrame = requestAnimationFrame(measure);
    });
    if (wireLayer) wireObserver.observe(wireLayer, { childList: true, subtree: true, attributeFilter: ['d'] });
    scene.addEventListener(BOARD_GEOMETRY_EVENT, measure);
    return () => {
      cancelAnimationFrame(wireFrame);
      observer.disconnect();
      wireObserver.disconnect();
      scene.removeEventListener(BOARD_GEOMETRY_EVENT, measure);
    };
  }, [groups, revision]);
  useLayoutEffect(() => () => cancelAnimationFrame(frame.current ?? 0), []);

  function begin(event: PointerEvent<HTMLButtonElement>, group: FunctionGroup) {
    const scene = layer.current?.parentElement;
    if (event.button !== 0 || drag.current || !scene) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    if (!event.shiftKey) onSelect(group, false);
    const scale = scene.getBoundingClientRect().width / scene.clientWidth || 1;
    const layers = [...scene.querySelectorAll<HTMLElement>('.board-frame[data-component]')]
      .filter((member) => group.members.includes(member.dataset.component ?? '')).map(frameMotionLayer);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { group, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, scale,
      extend: event.shiftKey, scene, layers };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const x = (event.clientX - current.start.x) / current.scale;
    const y = (event.clientY - current.start.y) / current.scale;
    if (!current.next && Math.hypot(x, y) * current.scale < 3) return;
    if (!current.next && current.extend) onSelect(current.group, false);
    current.next = { x, y };
    if (frame.current === undefined) frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      if (drag.current === current) previewBoardMove(current.scene, current.layers, current.next);
    });
  }

  function finish(pointerId: number, save: boolean) {
    const current = drag.current;
    if (!current || current.pointerId !== pointerId) return;
    drag.current = undefined;
    cancelAnimationFrame(frame.current ?? 0);
    frame.current = undefined;
    if (current.next) {
      if (save) onMove(current.group, current.next);
      previewBoardMove(current.scene, current.layers);
    } else if (save && current.extend) onSelect(current.group, true);
  }

  function startRename(group: FunctionGroup) {
    cancelRename.current = false;
    setRenaming(group.id);
  }

  return <div ref={layer} className="board-group-layer">
    {groups.map((group, index) => {
      const bounds = rectangles[group.id];
      if (!bounds) return null;
      const name = group.name ?? `组合 ${index + 1}`;
      const selected = group.members.every((member) => selection.includes(member));
      return <div key={group.id} className="board-group" data-group={group.id} data-selected={selected} role="group" aria-label={name}
        style={{ '--group-x': `${bounds.x}px`, '--group-y': `${bounds.y}px`,
          '--group-width': `${bounds.width}px`, '--group-height': `${bounds.height}px` } as CSSProperties}>
        {renaming === group.id ? <input className="board-group-handle board-group-name" aria-label="组合名称"
          data-board-control data-markup-control autoFocus defaultValue={name} maxLength={50}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => {
            const next = event.currentTarget.value.trim();
            if (!cancelRename.current && next && next !== name) onRename(group, next);
            setRenaming(undefined);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape') cancelRename.current = true;
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.blur();
            }
          }} /> : <button className="board-group-handle" type="button" data-board-control data-markup-control
          aria-label={`选择或移动${name}`} aria-pressed={selected} title="拖动整个组合，双击改名"
          onPointerDown={(event) => begin(event, group)}
          onPointerMove={move}
          onPointerUp={(event) => { move(event); finish(event.pointerId, true); }}
          onLostPointerCapture={(event) => finish(event.pointerId, false)}
          onClick={(event) => { if (event.detail === 0) onSelect(group, event.shiftKey); }}
          onDoubleClick={() => startRename(group)}
          onKeyDown={(event) => {
            if (event.key === 'F2') { event.preventDefault(); startRename(group); return; }
            const distance = event.shiftKey ? 32 : 8;
            const directions: Record<string, Offset> = { ArrowLeft: { x: -distance, y: 0 }, ArrowRight: { x: distance, y: 0 },
              ArrowUp: { x: 0, y: -distance }, ArrowDown: { x: 0, y: distance } };
            const offset = directions[event.key];
            if (!offset) return;
            event.preventDefault();
            onSelect(group, false);
            onMove(group, offset);
          }}><Group size={13} />{name}</button>}
      </div>;
    })}
  </div>;
}
