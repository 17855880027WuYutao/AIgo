import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { CodeXml, GripVertical } from 'lucide-react';
import type { Connection, FrameGeometry } from './canvasBoard';
import { BOARD_GEOMETRY_EVENT, frameMotionLayer, previewBoardMove } from './boardMotion';

export function CanvasNameInput({ name, label, className, onSave, onClose }: {
  name: string; label: string; className: string; onSave: (name: string) => void; onClose: () => void;
}) {
  const canceled = useRef(false);
  return <input autoFocus defaultValue={name} className={className} aria-label={label} maxLength={42}
    onFocus={(event) => event.currentTarget.select()} onBlur={(event) => {
      const next = event.currentTarget.value.trim();
      if (!canceled.current && next && next !== name) onSave(next);
      onClose();
    }} onKeyDown={(event) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        canceled.current = event.key === 'Escape';
        event.currentTarget.blur();
      }
    }} />;
}

export function BoardFrame({ id, name, geometry, root = false, selected, resizable, portState, onSelect, onPreview,
  onGeometry, onRename, onOutput, onOutputDrag, onInput, controls, children }: {
  id: string; name: string; geometry: FrameGeometry; root?: boolean; selected: boolean; resizable: boolean;
  portState: { connecting: boolean; targeting: boolean; inbound: Connection[]; outbound: boolean };
  onSelect: () => void; onPreview: (geometry: FrameGeometry | null) => void;
  onGeometry: (geometry: FrameGeometry) => void; onRename?: (name: string) => void;
  onOutput: () => void; onOutputDrag: (target?: HTMLElement) => void; onInput: (anchor: HTMLElement) => void;
  controls?: ReactNode; children: ReactNode;
}) {
  const frame = useRef<HTMLElement>(null);
  const drag = useRef<{ resize: boolean; pointerId: number; x: number; y: number; width: number; height: number; scale: number; geometry: FrameGeometry;
    scene?: HTMLElement; layer?: HTMLElement;
    next?: FrameGeometry }>();
  const previewFrame = useRef<number>();
  const [rename, setRename] = useState(false);
  const [moving, setMoving] = useState(false);
  const wireDrag = useRef<{ x: number; y: number; active: boolean }>();
  const suppressOutputClick = useRef(false);
  useLayoutEffect(() => () => cancelAnimationFrame(previewFrame.current ?? 0), []);

  function begin(event: PointerEvent<HTMLElement>, resize: boolean) {
    if (event.button !== 0 || !frame.current) return;
    const width = frame.current.offsetWidth;
    const height = frame.current.offsetHeight;
    const scale = frame.current.getBoundingClientRect().width / width || 1;
    onSelect();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const layer = resize ? undefined : frameMotionLayer(frame.current);
    drag.current = { resize, pointerId: event.pointerId, x: event.clientX, y: event.clientY, width, height, scale, geometry, layer,
      scene: layer?.closest<HTMLElement>('.canvas-scene') ?? undefined };
  }
  function move(event: PointerEvent<HTMLElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const x = (event.clientX - start.x) / start.scale;
    const y = (event.clientY - start.y) / start.scale;
    if (!start.next && Math.hypot(x, y) * start.scale < 3) return;
    if (!start.next) setMoving(true);
    start.next = start.resize
      ? { ...start.geometry,
        width: Math.abs(x) < 3 ? start.geometry.width : Math.max(235, start.width + x),
        minHeight: Math.abs(y) < 3 ? start.geometry.minHeight : Math.max(100, start.height + y) }
      : { ...start.geometry, x: start.geometry.x + x, y: start.geometry.y + y };
    if (previewFrame.current === undefined) previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = undefined;
      if (drag.current !== start || !start.next) return;
      if (start.scene && start.layer) {
        previewBoardMove(start.scene, [start.layer], { x: start.next.x - start.geometry.x, y: start.next.y - start.geometry.y });
      } else if (start.resize) onPreview(start.next);
    });
  }
  function finish(pointerId: number, save: boolean) {
    const current = drag.current;
    if (!current || current.pointerId !== pointerId) return;
    drag.current = undefined;
    cancelAnimationFrame(previewFrame.current ?? 0);
    previewFrame.current = undefined;
    setMoving(false);
    if (save && current.next) onGeometry(current.next);
    if (current.next && current.scene && current.layer) previewBoardMove(current.scene, [current.layer]);
    else if (current.next && current.resize) onPreview(null);
  }
  const listeners = {
    onPointerMove: move,
    onPointerUp: (event: PointerEvent<HTMLElement>) => { move(event); finish(event.pointerId, true); },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => finish(event.pointerId, false),
    onLostPointerCapture: (event: PointerEvent<HTMLElement>) => finish(event.pointerId, false),
  };
  const style = { '--frame-width': geometry.width ? `${geometry.width}px` : undefined,
    '--frame-min-height': geometry.minHeight ? `${geometry.minHeight}px` : undefined,
    '--frame-x': `${geometry.x}px`, '--frame-y': `${geometry.y}px` } as CSSProperties;
  return <section ref={frame} className={root ? 'board-frame board-frame-root' : 'board-frame board-frame-extra'}
    data-selected={selected} data-component={id} aria-label={name} style={style}
    data-joined={portState.inbound.length > 0 || portState.outbound} data-moving={moving}
    onPointerDown={(event) => {
      onSelect();
      if (event.target === event.currentTarget) begin(event, false);
    }} onFocusCapture={onSelect} {...listeners}>
    <div className="board-frame-bar" data-board-control data-markup-control
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) begin(event, false);
      }}>
      {rename && onRename ? <CanvasNameInput name={name} label="构件名称" className="board-frame-name"
        onSave={onRename} onClose={() => setRename(false)} /> : <button type="button" className="board-frame-grab"
          title={onRename ? '拖动构件，双击改名' : '拖动构件'} onDoubleClick={() => { if (onRename) setRename(true); }}
          onPointerDown={(event) => begin(event, false)} onKeyDown={(event) => {
            if (event.key === 'F2' && onRename) { event.preventDefault(); setRename(true); return; }
            const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            const direction = directions[event.key];
            if (!direction) return;
            event.preventDefault();
            const unit = event.shiftKey ? 32 : 8;
            onGeometry({ ...geometry, x: geometry.x + direction[0] * unit, y: geometry.y + direction[1] * unit });
          }}><GripVertical className="board-grip" size={14} /><CodeXml size={14} /><span>{name}</span></button>}
      {controls}
    </div>
    {children}
    {portState.inbound.map(({ from, parameter }, index) => <span key={`${from}:${parameter ?? ''}`}
      className="board-target-dot" data-bind={JSON.stringify([id, parameter])}
      style={{ top: 43 + index * Math.min(19, 68 / Math.max(1, portState.inbound.length - 1)) }} />)}
    <button className="board-port board-port-in" type="button" data-board-control data-markup-control data-port="in" data-owner={id}
      data-wired={portState.inbound.length > 0} data-targeting={portState.targeting}
      title={portState.targeting ? '选择要接收返回值的参数' : '输入端口'}
      aria-label={`${name} 输入端口`} onClick={(event) => onInput(event.currentTarget)} />
    <button className="board-port board-port-out" type="button" data-board-control data-markup-control data-port="out" data-owner={id}
      data-wired={portState.outbound || portState.connecting} title="从这里连出返回值"
      aria-label={`${name} 输出端口`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        suppressOutputClick.current = false;
        wireDrag.current = { x: event.clientX, y: event.clientY, active: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={(event) => {
        const start = wireDrag.current;
        if (!start || start.active || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
        start.active = true;
        onOutputDrag();
      }} onPointerUp={(event) => {
        if (!wireDrag.current?.active) return;
        suppressOutputClick.current = true;
        onOutputDrag(document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-port="in"]') ?? undefined);
      }} onLostPointerCapture={() => { wireDrag.current = undefined; }}
      onClick={(event) => { if (event.detail === 0 || !suppressOutputClick.current) onOutput(); }} />
    {selected && resizable && <div className="board-frame-resize" data-board-control data-markup-control role="separator" aria-label={`调整 ${name} 构件大小`}
      tabIndex={0} onPointerDown={(event) => begin(event, true)} onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || !frame.current) return;
        event.preventDefault();
        const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
        const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -24 : 24;
        onGeometry(horizontal
          ? { ...geometry, width: Math.max(235, frame.current.offsetWidth + delta) }
          : { ...geometry, minHeight: Math.max(100, frame.current.offsetHeight + delta) });
      }} />}
  </section>;
}

function curve(x1: number, y1: number, x2: number, y2: number) {
  const span = Math.min(160, Math.max(35, Math.abs(x2 - x1) * .46, Math.abs(y2 - y1) * .21));
  return `M ${x1} ${y1} C ${x1 + span} ${y1} ${x2 - span} ${y2} ${x2} ${y2}`;
}

type FrameBounds = { id?: string; left: number; right: number; top: number; bottom: number };

function wireRoute(x1: number, y1: number, x2: number, y2: number, from: string, to: string,
  frames: FrameBounds[], index: number) {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  const across = frames.filter((frame) => frame.id !== from && frame.id !== to && frame.left < right
    && frame.right > left && frame.top < bottom + 18 && frame.bottom > top - 18);
  if (x2 >= x1 && !across.length) return curve(x1, y1, x2, y2);

  const edgeFrames = frames.filter((frame) => frame.id === from || frame.id === to);
  const lane = Math.min(top, ...[...across, ...edgeFrames].map((frame) => frame.top)) - 32 - (index % 5) * 12;
  const shoulder = x2 > x1 ? Math.max(10, Math.min(25, (x2 - x1) / 8)) : 27;
  const depart = x1 + shoulder;
  const approach = x2 - shoulder;
  const direction = depart <= approach ? 1 : -1;
  const radius = Math.min(14, Math.abs(approach - depart) / 3);
  return `M ${x1} ${y1} Q ${depart} ${y1} ${depart} ${y1 - 20}
    L ${depart} ${lane + radius} Q ${depart} ${lane} ${depart + radius * direction} ${lane}
    L ${approach - radius * direction} ${lane} Q ${approach} ${lane} ${approach} ${lane + radius}
    L ${approach} ${y2 - 20} Q ${approach} ${y2} ${x2} ${y2}`;
}

export function BoardWires({ links, revision, runningNode, source, target }: {
  links: Connection[]; revision: string; runningNode?: string; source?: string; target?: string;
}) {
  const layer = useRef<SVGSVGElement>(null);
  const pending = useRef<SVGPathElement>(null);
  const [paths, setPaths] = useState<{ id: string; d: string; from: string; to: string; parameter?: string }[]>([]);
  const arrow = useId();
  useLayoutEffect(() => {
    const node = layer.current?.parentElement;
    if (!node || !links.length) { setPaths([]); return; }
    function measure() {
      if (!node) return;
      const origin = node.getBoundingClientRect();
      const scale = origin.width / node.clientWidth || 1;
      const ports = new Map([...node.querySelectorAll<HTMLElement>('[data-port]')].map((element) => [
        `${element.dataset.owner}:${element.dataset.port}`, element,
      ]));
      const destinations = new Map([...node.querySelectorAll<HTMLElement>('[data-bind]')].map((element) => [element.dataset.bind, element]));
      const frames = [...node.querySelectorAll<HTMLElement>('.board-frame')].map((frame) => {
        const box = frame.getBoundingClientRect();
        return { id: frame.dataset.component, left: (box.left - origin.left) / scale, right: (box.right - origin.left) / scale,
          top: (box.top - origin.top) / scale, bottom: (box.bottom - origin.top) / scale };
      });
      setPaths(links.flatMap(({ from, to, parameter }, index) => {
        const output = ports.get(`${from}:out`)?.getBoundingClientRect();
        const input = (destinations.get(JSON.stringify([to, parameter])) ?? ports.get(`${to}:in`))?.getBoundingClientRect();
        if (!output || !input) return [];
        const x1 = (output.left + output.width / 2 - origin.left) / scale;
        const x2 = (input.left + input.width / 2 - origin.left) / scale;
        const y1 = (output.top + output.height / 2 - origin.top) / scale;
        const y2 = (input.top + input.height / 2 - origin.top) / scale;
        return [{ id: JSON.stringify([from, to, parameter]), d: wireRoute(x1, y1, x2, y2, from, to, frames, index), from, to, parameter }];
      }));
    }
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    node.querySelectorAll('[data-component]').forEach((frame) => resize.observe(frame));
    node.addEventListener(BOARD_GEOMETRY_EVENT, measure);
    return () => {
      resize.disconnect();
      node.removeEventListener(BOARD_GEOMETRY_EVENT, measure);
    };
  }, [links, revision]);
  useLayoutEffect(() => {
    const layerNode = layer.current?.parentElement;
    const path = pending.current;
    if (!source || !layerNode || !path) return;
    const ports = Array.from(layerNode.querySelectorAll<HTMLElement>('[data-port]'));
    const original = ports.find((port) => port.dataset.owner === source && port.dataset.port === 'out');
    const picked = ports.find((port) => port.dataset.owner === target && port.dataset.port === 'in');
    const origin = layerNode;
    function paint(clientX: number, clientY: number) {
      if (!original || !path) return;
      const scene = origin.getBoundingClientRect();
      const scale = scene.width / origin.clientWidth || 1;
      const out = original.getBoundingClientRect();
      const hit = document.elementFromPoint(clientX, clientY)?.closest('[data-port="in"]');
      const inside = (picked ?? hit)?.getBoundingClientRect();
      const endX = inside ? inside.left + inside.width / 2 : clientX;
      const endY = inside ? inside.top + inside.height / 2 : clientY;
      path.setAttribute('d', curve((out.left + out.width / 2 - scene.left) / scale,
        (out.top + out.height / 2 - scene.top) / scale, (endX - scene.left) / scale, (endY - scene.top) / scale));
      path.dataset.snapped = String(Boolean(inside));
    }
    const box = (picked ?? original)?.getBoundingClientRect();
    if (box) paint(box.left + box.width + (picked ? 0 : 18), box.top + box.height / 2);
    const move = (event: globalThis.PointerEvent) => paint(event.clientX, event.clientY);
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, [source, target, revision]);
  return <svg ref={layer} className="board-wires" aria-hidden="true">
    <defs><marker id={arrow} viewBox="0 0 7 7" markerWidth="5.4" markerHeight="5.4" refX="6" refY="3.5" orient="auto">
      <path className="board-wire-arrow" d="M 0 0 L 7 3.5 L 0 7 Z" />
    </marker></defs>
    {paths.map(({ id, d, from, to, parameter }) => <path key={id} className="board-wire" d={d} data-from={from} data-to={to} data-flowing={runningNode === to}
      markerEnd={`url(#${arrow})`}>{parameter && <title>{parameter}</title>}</path>)}
    {source && <path className="board-wire-preview" ref={pending} />}
  </svg>;
}
