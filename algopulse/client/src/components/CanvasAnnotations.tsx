import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronUp, Eraser, Hand, Highlighter, MessageSquarePlus, MousePointer2, Pencil, Plus, Redo2, Sparkles, StickyNote, Trash2, Undo2, X } from 'lucide-react';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { ROOT_COMPONENT } from './canvasBoard';
import { BOARD_GEOMETRY_EVENT } from './boardMotion';
import { CanvasEditorContext, INKS, MARKUP_TOOL_STORAGE, TOOL_SIZES, canvasMarkupStorageKey, codeRange, inkPath, mapAnchors, readMarkups, readToolSettings,
  restoreAnchors, showAnnotationRanges, touchesStroke, type Brush, type EraserCut, type Ink, type Markups, type Note,
  type NoteAnchor, type Point, type SizedTool, type Stroke, type TextRange } from './canvasMarkups';
import './canvasAnnotations.css';

type Tool = 'cursor' | 'note' | SizedTool;
type History = { now: Markups; past: Markups[]; future: Markups[] };
type Gesture = { id: number; stroke: Stroke }
  | { id: number; erased: Set<string>; cut: EraserCut }
  | { id: number; start: number; end: number; owner: string; editor: EditorView };
const INK_LABELS = { clay: '陶红', sage: '松绿', violet: '烟紫' };
const SIZE_TITLES = { pen: '画笔粗细', highlighter: '荧光笔粗细', eraser: '橡皮擦大小' };
type NoteReply = { reply: string; mode: 'live_llm' | 'local_socratic' };
export type AskAnnotation = (fragment: string, question: string, signal: AbortSignal) => Promise<NoteReply>;

function InkPath({ stroke, preview }: { stroke: Stroke; preview?: EraserCut }) {
  const cuts = [...(stroke.cuts ?? []), ...(preview?.points.length ? [preview] : [])];
  let bounds: { x: number; y: number; width: number; height: number } | undefined;
  if (cuts.length) {
    const [first] = stroke.points;
    let left = first.x, right = first.x, top = first.y, bottom = first.y;
    for (const { x, y } of stroke.points) {
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const pad = stroke.width / 2 + 1;
    bounds = { x: left - pad, y: top - pad, width: right - left + 2 * pad, height: bottom - top + 2 * pad };
  }
  const mask = `ink-cuts-${stroke.id}`;
  return <>
    {bounds && <defs><mask id={mask} maskUnits="userSpaceOnUse" {...bounds}>
      <rect {...bounds} fill="white" />
      {cuts.map((cut, index) => <path key={index} data-cut="true"
        d={inkPath(Array.isArray(cut) ? cut : cut.points)} strokeWidth={Array.isArray(cut) ? 18 : cut.size} />)}
    </mask></defs>}
    <path d={inkPath(stroke.points, stroke.smoothing ?? 2.8)} data-ink={stroke.ink} strokeWidth={stroke.width}
      data-brush={stroke.tool ?? 'pen'}
      style={stroke.ink.startsWith('#') ? { stroke: stroke.ink } : undefined}
      mask={bounds ? `url(#${mask})` : undefined} />
  </>;
}

export function CanvasAnnotations({ scope, ephemeral = false, viewport, scene, hand, panning, selected, layoutKey, onToggleHand, onExitHand, onAsk, children }: {
  scope: string; viewport: RefObject<HTMLElement>; scene: RefObject<HTMLDivElement>; hand: boolean; panning: boolean;
  ephemeral?: boolean;
  selected: string; layoutKey: string; onToggleHand: () => void; onExitHand: () => void; onAsk: AskAnnotation; children: ReactNode;
}) {
  const storage = canvasMarkupStorageKey(scope);
  const [history, setHistory] = useState<History>(() => ({
    now: ephemeral ? { notes: [], strokes: [] } : readMarkups(storage), past: [], future: [],
  }));
  const [views, setViews] = useState<Record<string, EditorView>>({});
  const view = views[selected];
  const [readyScene, setReadyScene] = useState<HTMLDivElement | null>(null);
  const [linePins, setLinePins] = useState<Record<string, Point>>({});
  const [open, setOpen] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [tool, setTool] = useState<Tool>('cursor');
  const [toolSettings, setToolSettings] = useState(readToolSettings);
  const [paletteBrush, setPaletteBrush] = useState<Brush>('pen');
  const [sizeMenu, setSizeMenu] = useState<{ tool: SizedTool; anchor: HTMLButtonElement; left: number }>();
  const dock = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<{ note: Note; at: Point }>();
  const [selecting, setSelecting] = useState<{ range: TextRange; owner: string }>();
  const [reply, setReply] = useState<NoteReply>();
  const [asking, setAsking] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const [storageError, setStorageError] = useState(false);
  const [erasing, setErasing] = useState<{ ids: Set<string>; cut: EraserCut }>();
  const replyRequest = useRef<AbortController>();
  const live = useRef<Gesture>();
  const preview = useRef<SVGPathElement>(null);
  const eraserCursor = useRef<SVGSVGElement>(null);
  const previewFrame = useRef(0);
  const popover = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const previousSave = useRef(JSON.stringify(history.now));
  const activeTool = panning ? 'cursor' : tool;
  const { ink, custom: customInk } = toolSettings[paletteBrush];
  const editedRange = editing?.note.anchor.kind === 'range' ? editing.note.anchor.span ?? undefined : undefined;
  const fragment = editing && editing.note.anchor.kind !== 'point' ? editing.note.anchor.excerpt : '';

  useLayoutEffect(() => { setReadyScene(scene.current); }, [scene]);
  useEffect(() => {
    if (hand) setTool('cursor');
  }, [hand]);
  useEffect(() => () => replyRequest.current?.abort(), []);
  useEffect(() => () => cancelAnimationFrame(previewFrame.current), []);
  useEffect(() => {
    try { localStorage.setItem(MARKUP_TOOL_STORAGE, JSON.stringify(toolSettings)); }
    catch { /* Drawing remains available if local storage is unavailable. */ }
  }, [toolSettings]);
  useEffect(() => {
    if (!sizeMenu) return;
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    function dismiss(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setSizeMenu(undefined);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [sizeMenu]);
  useEffect(() => {
    const surface = viewport.current;
    if (surface) surface.dataset.markupTool = activeTool;
    return () => { if (surface) delete surface.dataset.markupTool; };
  }, [viewport, activeTool]);
  useEffect(() => {
    const surface = viewport.current;
    const ring = eraserCursor.current;
    if (!surface || !ring || activeTool !== 'eraser') return;

    const hide = () => ring.style.setProperty('visibility', 'hidden');
    const track = (event: globalThis.PointerEvent) => {
      const box = surface.getBoundingClientRect();
      const x = event.clientX - box.left, y = event.clientY - box.top;
      const target = event.type === 'pointerup' ? document.elementFromPoint(event.clientX, event.clientY) : event.target;
      if (!event.isPrimary || event.pointerType === 'touch' || x < 0 || y < 0 || x >= box.width || y >= box.height
        || (target instanceof Element && (!surface.contains(target) || target.closest('[data-markup-control]')))) {
        hide();
        return;
      }
      ring.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      ring.style.visibility = 'visible';
    };
    surface.addEventListener('pointermove', track);
    surface.addEventListener('pointerup', track);
    surface.addEventListener('pointerleave', hide);
    surface.addEventListener('pointercancel', hide);
    window.addEventListener('blur', hide);
    return () => {
      surface.removeEventListener('pointermove', track);
      surface.removeEventListener('pointerup', track);
      surface.removeEventListener('pointerleave', hide);
      surface.removeEventListener('pointercancel', hide);
      window.removeEventListener('blur', hide);
    };
  }, [viewport, readyScene, activeTool]);
  useEffect(() => {
    if (ephemeral) return;
    const value = JSON.stringify(history.now);
    if (previousSave.current === value) return;
    try {
      localStorage.setItem(storage, value);
      previousSave.current = value;
      setStorageError(false);
    } catch { setStorageError(true); }
  }, [ephemeral, storage, history.now]);
  useEffect(() => { if (editing) popover.current?.focus({ preventScroll: true }); }, [Boolean(editing)]);
  function scopedMarks(marks: Markups, owner: string, update: (scoped: Markups) => Markups): Markups {
    const notes = marks.notes.filter((note) => note.anchor.kind !== 'point' && (note.owner ?? ROOT_COMPONENT) === owner);
    if (!notes.length) return marks;
    const changed = new Map(update({ ...marks, notes }).notes.map((note) => [note.id, note]));
    return { ...marks, notes: marks.notes.map((note) => changed.get(note.id) ?? note) };
  }

  const onView = useCallback((editor: EditorView, owner: string) => {
    setViews((previous) => ({ ...previous, [owner]: editor }));
    const doc = editor.state.doc;
    setHistory((prior) => ({ ...prior, now: scopedMarks(prior.now, owner, (marks) => restoreAnchors(marks, doc)) }));
  }, []);

  useLayoutEffect(() => {
    for (const [owner, editor] of Object.entries(views)) {
      const ranges = history.now.notes.flatMap((note) => (note.owner ?? ROOT_COMPONENT) === owner
        && note.anchor.kind === 'range' && note.anchor.span ? [note.anchor.span] : []);
      const active = selecting?.owner === owner ? selecting.range
        : (editing?.note.owner ?? ROOT_COMPONENT) === owner ? editedRange : undefined;
      editor.dispatch({ effects: showAnnotationRanges.of({ ranges, active }) });
    }
  }, [views, history.now.notes, selecting, editedRange, editing?.note.owner]);

  const onEdit = useCallback((update: ViewUpdate, owner: string) => {
    const remap = (marks: Markups) => scopedMarks(marks, owner, (part) => mapAnchors(part, update));
    setHistory((prior) => ({ now: remap(prior.now), past: prior.past.map(remap), future: prior.future.map(remap) }));
    setEditing((prior) => prior && { ...prior, note: remap({ notes: [prior.note], strokes: [] }).notes[0] });
  }, []);

  useLayoutEffect(() => {
    if (!readyScene) return;
    const plane = readyScene;
    let frame = 0;
    function measure() {
      const sceneBox = plane.getBoundingClientRect();
      const scale = sceneBox.width / plane.clientWidth || 1;
      const pins: Record<string, Point> = {};
      const slots = new Map<string, number>();
      for (const note of history.now.notes) {
        const owner = note.owner ?? ROOT_COMPONENT;
        const editor = views[owner];
        if (!editor || !editor.dom.isConnected) continue;
        const editorBox = editor.scrollDOM.getBoundingClientRect();
        const anchor = note.anchor;
        const doc = editor.state.doc;
        const line = anchor.kind === 'range' && anchor.span && anchor.span.to <= doc.length
          ? doc.lineAt(anchor.span.to - 1)
          : anchor.kind === 'line' && anchor.line && anchor.line <= doc.lines ? doc.line(anchor.line) : null;
        if (!line) continue;
        const coords = editor.coordsAtPos(line.to, -1);
        if (coords && coords.bottom > editorBox.top && coords.top < editorBox.bottom) {
          const slotKey = `${owner}:${line.number}`;
          const slot = slots.get(slotKey) ?? 0;
          slots.set(slotKey, slot + 1);
          const right = Math.min(coords.right + (13 + slot * 26) * scale, editorBox.right - 24 * scale);
          pins[note.id] = { x: (right - sceneBox.left) / scale,
            y: ((coords.top + coords.bottom) / 2 - sceneBox.top) / scale };
        }
      }
      setLinePins(pins);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(plane);
    plane.addEventListener(BOARD_GEOMETRY_EVENT, schedule);
    for (const editor of Object.values(views)) {
      editor.scrollDOM.addEventListener('scroll', schedule, { passive: true });
      observer.observe(editor.scrollDOM);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      plane.removeEventListener(BOARD_GEOMETRY_EVENT, schedule);
      for (const editor of Object.values(views)) editor.scrollDOM.removeEventListener('scroll', schedule);
    };
  }, [history.now.notes, views, readyScene, layoutKey]);

  function commit(change: (marks: Markups) => Markups) {
    setHistory(({ now, past }) => ({ now: change(now), past: [...past.slice(-39), now], future: [] }));
  }
  function undo(redo = false) {
    setHistory((prior) => {
      const { now, past, future } = prior;
      if (redo) return future.length ? { now: future[0], past: [...past, now], future: future.slice(1) } : prior;
      return past.length ? { now: past[past.length - 1], past: past.slice(0, -1), future: [now, ...future] } : prior;
    });
  }
  function select(next: Tool) {
    onExitHand();
    setTool(next);
    setSizeMenu(undefined);
    if (next === 'pen' || next === 'highlighter') setPaletteBrush(next);
    if (next !== 'cursor') setOpen(true);
  }
  function chooseColor(color: Ink) {
    setToolSettings((settings) => ({ ...settings, [paletteBrush]: {
      ...settings[paletteBrush], ink: color, custom: color.startsWith('#') ? color as `#${string}` : settings[paletteBrush].custom,
    } }));
    select(paletteBrush);
  }
  function openSizeMenu(next: SizedTool, anchor: HTMLButtonElement) {
    const box = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - 164, box.left + box.width / 2 - 78));
    setShowNotes(false);
    setSizeMenu({ tool: next, anchor, left: left - (dock.current?.getBoundingClientRect().left ?? 0) });
  }
  function chooseSize(next: SizedTool, size: number) {
    setToolSettings((settings) => next === 'eraser' ? { ...settings, eraser: size } : {
      ...settings, [next]: { ...settings[next], size },
    });
    sizeMenu?.anchor.focus();
    select(next);
  }
  function closeEditor() {
    replyRequest.current?.abort();
    setAsking(false);
    setReply(undefined);
    setEditing(undefined);
  }
  function editNote(note: Note, at: Point) {
    replyRequest.current?.abort();
    setAsking(false);
    setReply(undefined);
    setShowNotes(false);
    setTool('cursor');
    setEditing({ note, at });
  }
  function makeNote(anchor: NoteAnchor, at: Point, owner = ROOT_COMPONENT) {
    const span = anchor.kind === 'range' ? anchor.span : null;
    const existing = span && history.now.notes.find((note) => (note.owner ?? ROOT_COMPONENT) === owner && note.anchor.kind === 'range'
      && note.anchor.span?.from === span.from && note.anchor.span.to === span.to);
    editNote(existing || { id: crypto.randomUUID(), anchor, text: '', owner }, at);
  }
  function annotateRange(range: TextRange, editor: EditorView, owner: string) {
    if (range.from === range.to) return;
    const row = editor.state.doc.lineAt(range.to - 1);
    const end = editor.coordsAtPos(row.to, -1);
    makeNote(codeRange(editor, range.from, range.to), { x: (end?.right ?? 220) + 16, y: end?.top ?? 120 }, owner);
  }
  async function askFromNote() {
    const question = editing?.note.text.trim();
    if (!fragment || !question || asking) return;
    replyRequest.current?.abort();
    const controller = new AbortController();
    replyRequest.current = controller;
    setReply(undefined);
    setAsking(true);
    try {
      const result = await onAsk(fragment, question, controller.signal);
      if (!controller.signal.aborted) setReply(result);
    } catch {
      if (!controller.signal.aborted) setReply({ reply: '暂时无法获得回答，请稍后重试。', mode: 'local_socratic' });
    } finally {
      if (!controller.signal.aborted) setAsking(false);
    }
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' && sizeMenu) {
        event.preventDefault();
        event.stopPropagation();
        sizeMenu.anchor.focus();
        setSizeMenu(undefined);
        return;
      }
      if (event.key === 'Escape' && (editing || showNotes || activeTool !== 'cursor')) {
        event.preventDefault();
        event.stopPropagation();
        closeEditor();
        if (live.current && 'start' in live.current) live.current = undefined;
        setSelecting(undefined);
        setShowNotes(false);
        setTool('cursor');
      } else if (event.altKey && !event.ctrlKey && event.key.toLowerCase() === 'n' && view && !editing) {
        event.preventDefault();
        event.stopPropagation();
        const selection = view.state.selection.main;
        if (!selection.empty) annotateRange(selection, view, selected);
        else select('note');
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !editing
        && (activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser')) {
        event.preventDefault();
        event.stopPropagation();
        undo(event.shiftKey);
      }
    }
    document.addEventListener('keydown', shortcut, true);
    return () => document.removeEventListener('keydown', shortcut, true);
  });

  function inScene(x: number, y: number): Point {
    const plane = scene.current;
    if (!plane) return { x, y };
    const box = plane.getBoundingClientRect();
    const scale = box.width / plane.clientWidth || 1;
    return { x: Math.round((x - box.left) * 1000 / scale) / 1000, y: Math.round((y - box.top) * 1000 / scale) / 1000 };
  }
  function eraseAt(gesture: Extract<Gesture, { erased: Set<string> }>, point: Point) {
    const { points, size } = gesture.cut;
    const last = points[points.length - 1] ?? point;
    const radius = size / 2;
    const steps = Math.max(1, Math.ceil(Math.hypot(point.x - last.x, point.y - last.y) / Math.min(7, radius)));
    for (const stroke of history.now.strokes) {
      if (gesture.erased.has(stroke.id)) continue;
      for (let i = 1; i <= steps; i++) {
        const fraction = i / steps;
        if (touchesStroke(stroke, { x: last.x + (point.x - last.x) * fraction, y: last.y + (point.y - last.y) * fraction }, radius)) {
          gesture.erased.add(stroke.id);
          break;
        }
      }
    }
    if (!points.length || point.x !== last.x || point.y !== last.y) points.push(point);
    if (gesture.erased.size) setErasing({ ids: gesture.erased, cut: { size, points: points.slice() } });
  }
  function begin(event: PointerEvent<HTMLDivElement>) {
    if (activeTool === 'cursor' || event.button !== 0 || live.current || !event.isPrimary
      || (event.target instanceof Element && event.target.closest('[data-markup-control]'))) return;
    event.preventDefault();
    event.stopPropagation();
    const point = inScene(event.clientX, event.clientY);
    if (activeTool === 'note') {
      const owner = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-component]')?.dataset.component ?? ROOT_COMPONENT : ROOT_COMPONENT;
      const editor = views[owner];
      const position = editor?.posAtCoords({ x: event.clientX, y: event.clientY });
      const end = editor && position != null ? editor.coordsAtPos(editor.state.doc.lineAt(position).to, -1) : null;
      const isLine = end && event.target instanceof Element
        && event.target.closest('.cm-line, .cm-gutterElement') && event.clientX < end.right + 24
        && event.clientY >= end.top - 4 && event.clientY <= end.bottom + 4;
      if (isLine && editor && position != null) {
        closeEditor();
        live.current = { id: event.pointerId, start: position, end: position, editor, owner };
        viewport.current?.setPointerCapture(event.pointerId);
      } else makeNote({ kind: 'point', point }, { x: event.clientX, y: event.clientY });
      return;
    }
    viewport.current?.setPointerCapture(event.pointerId);
    if (activeTool === 'pen' || activeTool === 'highlighter') {
      const plane = scene.current;
      const scale = plane ? plane.getBoundingClientRect().width / plane.clientWidth || 1 : 1;
      const preferences = toolSettings[activeTool];
      const stroke: Stroke = { id: crypto.randomUUID(), points: [point], tool: activeTool, ink: preferences.ink, width: preferences.size,
        smoothing: Math.max(.18, Math.min(64, 3.1 / scale)) };
      live.current = { id: event.pointerId, stroke };
      const path = preview.current;
      if (path) {
        path.dataset.brush = activeTool;
        path.dataset.ink = stroke.ink;
        path.style.stroke = stroke.ink.startsWith('#') ? stroke.ink : '';
        path.setAttribute('stroke-width', String(stroke.width));
        path.setAttribute('d', inkPath(stroke.points));
      }
    } else {
      const gesture = { id: event.pointerId, erased: new Set<string>(), cut: { size: toolSettings.eraser, points: [] } };
      live.current = gesture;
      eraseAt(gesture, point);
    }
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const gesture = live.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    if ('erased' in gesture) {
      eraseAt(gesture, inScene(event.clientX, event.clientY));
      return;
    }
    if ('start' in gesture) {
      const editor = gesture.editor;
      const box = editor.scrollDOM.getBoundingClientRect();
      const y = Math.max(box.top + 2, Math.min(box.bottom - 2, event.clientY));
      if (event.clientY < box.top + 18) editor.scrollDOM.scrollTop -= 16;
      else if (event.clientY > box.bottom - 18) editor.scrollDOM.scrollTop += 16;
      const end = editor.posAtCoords({ x: event.clientX, y }, false);
      if (end !== gesture.end) {
        gesture.end = end;
        setSelecting({ range: { from: Math.min(gesture.start, end), to: Math.max(gesture.start, end) }, owner: gesture.owner });
      }
      return;
    }
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length ? samples : [event.nativeEvent]) {
      const point = inScene(sample.clientX, sample.clientY);
      const last = gesture.stroke.points[gesture.stroke.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) > (gesture.stroke.smoothing ?? 3) / 9) gesture.stroke.points.push(point);
    }
    if (!previewFrame.current) previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = 0;
      preview.current?.setAttribute('d', inkPath(gesture.stroke.points, gesture.stroke.smoothing));
    });
  }
  function end(event: PointerEvent<HTMLDivElement>, save: boolean) {
    const gesture = live.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    live.current = undefined;
    if ('start' in gesture) {
      setSelecting(undefined);
      if (save) annotateRange({ from: Math.min(gesture.start, gesture.end), to: Math.max(gesture.start, gesture.end) }, gesture.editor, gesture.owner);
      return;
    }
    preview.current?.setAttribute('d', '');
    cancelAnimationFrame(previewFrame.current);
    previewFrame.current = 0;
    if (save && 'erased' in gesture) eraseAt(gesture, inScene(event.clientX, event.clientY));
    setErasing(undefined);
    if (!save) return;
    if ('stroke' in gesture) {
      const last = inScene(event.clientX, event.clientY);
      const points = gesture.stroke.points;
      const previous = points[points.length - 1];
      if (last.x !== previous.x || last.y !== previous.y) points.push(last);
      commit((marks) => ({ ...marks, strokes: [...marks.strokes, gesture.stroke] }));
    }
    else if (gesture.erased.size) commit((marks) => ({ ...marks, strokes: marks.strokes.map((stroke) =>
      gesture.erased.has(stroke.id) ? { ...stroke, cuts: [...(stroke.cuts ?? []), gesture.cut] } : stroke) }));
  }
  function saveNote() {
    if (!editing?.note.text.trim()) return;
    const note = { ...editing.note, text: editing.note.text.trim() };
    commit((marks) => ({ ...marks, notes: [...marks.notes.filter((item) => item.id !== note.id), note] }));
    setFresh(note.id);
    closeEditor();
  }
  function anchorLabel(note: Note) {
    const anchor = note.anchor;
    if (anchor.kind === 'point') return '画布批注';
    if (anchor.kind === 'line') return anchor.line ? `第 ${anchor.line} 行批注` : '原代码行已移除';
    if (!anchor.span) return '原代码选区已移除';
    const view = views[note.owner ?? ROOT_COMPONENT];
    if (!view || anchor.span.to > view.state.doc.length) return '代码选区批注';
    const first = view.state.doc.lineAt(anchor.span.from).number;
    const last = view.state.doc.lineAt(anchor.span.to - 1).number;
    return first === last ? `第 ${first} 行选区批注` : `第 ${first}–${last} 行选区批注`;
  }
  const tools = [
    { id: 'note', Icon: MessageSquarePlus, label: '添加批注' },
    { id: 'pen', Icon: Pencil, label: '画笔' }, { id: 'eraser', Icon: Eraser, label: '橡皮擦' },
    { id: 'highlighter', Icon: Highlighter, label: '荧光笔' },
  ] as const;
  const selectedSize = sizeMenu && (sizeMenu.tool === 'eraser' ? toolSettings.eraser : toolSettings[sizeMenu.tool].size);

  return (
    <>
      <CanvasEditorContext.Provider value={{ onView, onEdit }}>
        <div className="markup-event-stage" onPointerDownCapture={begin} onPointerMove={move}
          onPointerUp={(event) => end(event, true)} onPointerCancel={(event) => end(event, false)}
          onLostPointerCapture={(event) => end(event, false)}>
          {children}
          {readyScene && createPortal(<>
            <svg className="markup-ink-layer" aria-hidden="true">
              {history.now.strokes.map((stroke) => <InkPath key={stroke.id} stroke={stroke}
                preview={erasing?.ids.has(stroke.id) ? erasing.cut : undefined} />)}
              <path ref={preview} className="markup-ink-preview" />
            </svg>
            {history.now.notes.map((note) => {
              const position = note.anchor.kind === 'point' ? note.anchor.point : linePins[note.id];
              if (!position) return null;
              return <button className="markup-pin" key={note.id} type="button" data-markup-control
                data-fresh={note.id === fresh} data-line={note.anchor.kind !== 'point'} aria-label={anchorLabel(note)}
                title={note.text} style={{ left: position.x, top: position.y }}
                onAnimationEnd={() => { if (note.id === fresh) setFresh(undefined); }}
                onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); editNote(note, { x: box.right + 8, y: box.top }); }}>
                <StickyNote size={12} />
              </button>;
            })}
          </>, readyScene)}
          {activeTool === 'eraser' && readyScene?.parentElement && createPortal(
            <svg ref={eraserCursor} className="markup-eraser-cursor" aria-hidden="true"
              style={{ '--eraser-diameter': `${erasing?.cut.size ?? toolSettings.eraser}px` } as CSSProperties}>
              <circle cx="50%" cy="50%" r="50%" />
            </svg>, readyScene.parentElement)}
        </div>
      </CanvasEditorContext.Provider>
      <div ref={dock} className="markup-dock" data-open={open} aria-label="批注工具">
        {sizeMenu && <div ref={menu} id="markup-size-menu" className="markup-size-menu canvas-surface"
          role="menu" aria-label={SIZE_TITLES[sizeMenu.tool]} style={{ left: sizeMenu.left }}
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setSizeMenu(undefined);
          }}
          onKeyDown={(event) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
              (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}>
          <strong>{SIZE_TITLES[sizeMenu.tool]}</strong>
          {TOOL_SIZES[sizeMenu.tool].map((size) => <button key={size} type="button"
            role="menuitemradio" tabIndex={-1} aria-checked={size === selectedSize}
            onClick={() => chooseSize(sizeMenu.tool, size)}>
            <span className="markup-size-sample" data-tool={sizeMenu.tool} aria-hidden="true">
              <i style={{ width: sizeMenu.tool === 'eraser' ? size * .44 : undefined,
                height: size * (sizeMenu.tool === 'eraser' ? .44 : sizeMenu.tool === 'highlighter' ? .54 : 1) }} />
            </span>
            <span>{size} px</span>
            {size === selectedSize && <Check size={13} aria-hidden="true" />}
          </button>)}
        </div>}
        {showNotes && <div className="markup-note-list canvas-surface" role="region" aria-label="全部批注">
          {history.now.notes.map((note) => <button type="button" key={note.id} onClick={() => {
            const view = views[note.owner ?? ROOT_COMPONENT];
            if (view && note.anchor.kind === 'range' && note.anchor.span && note.anchor.span.from <= view.state.doc.length) {
              view.dispatch({ effects: EditorView.scrollIntoView(note.anchor.span.from, { y: 'center' }) });
            }
            editNote(note, { x: window.innerWidth / 2 - 145, y: window.innerHeight - 290 });
          }}><small>{anchorLabel(note)}</small><span>{note.text}</span></button>)}
        </div>}
        <div className="markup-dock-tray" id="markup-dock-tray" aria-hidden={!open}
          ref={(node) => { if (node) node.inert = !open; }}>
          <div className="markup-tray-clip">
            <div className="markup-tray canvas-surface">
              <div className="markup-tool-group">
                <button className="canvas-icon" type="button" title={hand ? '切回选择' : '平移画布'}
                  aria-label={hand ? '切回选择' : '从批注栏平移画布'} data-panning={panning} aria-pressed={hand} onClick={onToggleHand}>
                  {panning ? <Hand size={16} /> : <MousePointer2 size={16} />}
                </button>
                {tools.map(({ id, Icon, label }) => {
                  const sized = id !== 'note';
                  return <button key={id} className="canvas-icon" type="button" aria-label={label}
                    title={sized ? `${label}（右键调整${id === 'eraser' ? '大小' : '粗细'}）`
                      : id === 'note' ? '拖选代码或点击空白处添加批注' : label}
                    aria-pressed={activeTool === id} aria-haspopup={sized ? 'menu' : undefined}
                    aria-expanded={sized ? sizeMenu?.tool === id : undefined}
                    onClick={() => select(id)} onContextMenu={sized ? (event) => {
                      event.preventDefault();
                      openSizeMenu(id, event.currentTarget);
                    } : undefined} onKeyDown={sized ? (event) => {
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                        event.preventDefault();
                        openSizeMenu(id, event.currentTarget);
                      }
                    } : undefined}><Icon size={16} /></button>;
                })}
              </div>
              <div className="markup-tool-group" role="group" aria-label={paletteBrush === 'highlighter' ? '荧光笔颜色' : '画笔颜色'}>
                {INKS.map((color) => <button key={color} className="markup-swatch" data-ink={color}
                  type="button" aria-label={INK_LABELS[color]} aria-pressed={ink === color}
                  onClick={() => chooseColor(color)} />)}
                <label className="markup-custom-color" title="自定义颜色" data-selected={ink.startsWith('#')}>
                  <Plus size={13} aria-hidden="true" />
                  <input type="color" value={customInk} aria-label="自定义颜色" onClick={() => chooseColor(customInk)}
                    onChange={(event) => chooseColor(event.target.value as `#${string}`)} />
                </label>
              </div>
              <div className="markup-tool-group">
                <button className="canvas-icon" type="button" title="撤销批注操作" aria-label="撤销批注操作"
                  disabled={!history.past.length} onClick={() => undo()}><Undo2 size={16} /></button>
                <button className="canvas-icon" type="button" title="重做批注操作" aria-label="重做批注操作"
                  disabled={!history.future.length} onClick={() => undo(true)}><Redo2 size={16} /></button>
                {history.now.notes.length > 0 && <button className="canvas-icon" type="button" title="全部批注"
                  aria-label="全部批注" aria-expanded={showNotes} onClick={() => setShowNotes(!showNotes)}><StickyNote size={16} /></button>}
              </div>
            </div>
          </div>
        </div>
        <button className="markup-dock-trigger canvas-surface" ref={trigger} type="button"
          aria-expanded={open} aria-controls="markup-dock-tray" onClick={() => {
            if (open) { setTool('cursor'); setShowNotes(false); setSizeMenu(undefined); }
            setOpen(!open);
          }}><Pencil size={13} /> 批注 <ChevronUp size={13} /></button>
        {storageError && <small className="markup-storage-error" role="status">无法保存此浏览器中的批注</small>}
      </div>
      {editing && <form className="markup-note-editor canvas-surface" aria-label="编辑批注"
        style={{ left: Math.max(12, Math.min(editing.at.x, window.innerWidth - 302)),
          top: Math.max(62, Math.min(editing.at.y + 6, window.innerHeight - (reply ? 417 : fragment ? 288 : 224))) }}
        onSubmit={(event) => { event.preventDefault(); saveNote(); }}>
        <header><strong>{anchorLabel(editing.note)}</strong><button type="button" className="canvas-icon" aria-label="关闭批注"
          onClick={() => { closeEditor(); trigger.current?.focus(); }}><X size={15} /></button></header>
        {fragment && <pre className="markup-fragment" aria-label="批注所选代码">{fragment}</pre>}
        <textarea ref={popover} rows={3} aria-label="批注内容" maxLength={600} value={editing.note.text}
          readOnly={asking} placeholder="写下想记住的内容"
          onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault(); event.stopPropagation(); saveNote();
          } }}
          onChange={(event) => { setReply(undefined); setEditing({ ...editing, note: { ...editing.note, text: event.target.value } }); }} />
        {reply && <div className="markup-ai-reply" role="status">
          <strong>{reply.mode === 'live_llm' ? '助教回答' : '助教状态'}</strong><p>{reply.reply}</p>
        </div>}
        <footer>
          {history.now.notes.some((note) => note.id === editing.note.id) && <button type="button" className="canvas-icon"
            aria-label="删除批注" title="删除批注" onClick={() => {
              commit((marks) => ({ ...marks, notes: marks.notes.filter((note) => note.id !== editing.note.id) }));
              closeEditor();
            }}><Trash2 size={15} /></button>}
          {fragment && <button type="button" className="quiet-button markup-ask" title="发送所选代码和这条批注"
            onClick={() => void askFromNote()} disabled={asking || !editing.note.text.trim()}>
            <Sparkles size={14} />{asking ? '正在询问…' : '问 AI'}
          </button>}
          <button type="submit" className="quiet-button" disabled={!editing.note.text.trim()}>保存批注</button>
        </footer>
      </form>}
    </>
  );
}
