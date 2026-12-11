import { createContext } from 'react';
import { StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, EditorView, type ViewUpdate } from '@codemirror/view';

export type Point = { x: number; y: number };
export type TextRange = { from: number; to: number };
export type NoteAnchor =
  | { kind: 'point'; point: Point }
  | { kind: 'line'; line: number | null; excerpt: string }
  | { kind: 'range'; span: TextRange | null; excerpt: string };
export type Note = { id: string; anchor: NoteAnchor; text: string; owner?: string };
export const INKS = ['clay', 'sage', 'violet'] as const;
export type Ink = typeof INKS[number] | `#${string}`;
export type Brush = 'pen' | 'highlighter';
export type SizedTool = Brush | 'eraser';
export type EraserCut = { points: Point[]; size: number };
export type Stroke = { id: string; ink: Ink; width: number; points: Point[]; tool?: Brush;
  cuts?: (Point[] | EraserCut)[]; smoothing?: number };
export type Markups = { notes: Note[]; strokes: Stroke[] };

export const MARKUP_TOOL_STORAGE = 'algopulse_markup_tools_v1';
export const canvasMarkupStorageKey = (scope: string) => 'algopulse_canvas_marks_v1:' + scope;
export const TOOL_SIZES: Record<SizedTool, readonly number[]> = {
  pen: [1.2, 2.2, 4.8, 8],
  eraser: [10, 18, 32, 52],
  highlighter: [8, 14, 22, 32],
};

type BrushSettings = { ink: Ink; custom: `#${string}`; size: number };
type ToolSettings = Record<Brush, BrushSettings> & { eraser: number };
const DEFAULT_TOOLS: ToolSettings = {
  pen: { ink: 'clay', custom: '#346d9d', size: 2.2 },
  eraser: 18,
  highlighter: { ink: '#edb52e', custom: '#edb52e', size: 14 },
};

export function readToolSettings(): ToolSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(MARKUP_TOOL_STORAGE) ?? 'null') as Partial<ToolSettings> | null;
    function readBrush(tool: Brush): BrushSettings {
      const value = saved?.[tool];
      const defaults = DEFAULT_TOOLS[tool];
      if (!value) return defaults;
      return {
        ink: INKS.some((preset) => preset === value.ink) || /^#[\da-f]{6}$/i.test(value.ink) ? value.ink : defaults.ink,
        custom: /^#[\da-f]{6}$/i.test(value.custom) ? value.custom : defaults.custom,
        size: TOOL_SIZES[tool].includes(value.size) ? value.size : defaults.size,
      };
    }
    return {
      pen: readBrush('pen'),
      eraser: typeof saved?.eraser === 'number' && TOOL_SIZES.eraser.includes(saved.eraser) ? saved.eraser : DEFAULT_TOOLS.eraser,
      highlighter: readBrush('highlighter'),
    };
  } catch { return DEFAULT_TOOLS; }
}

export const CanvasEditorContext = createContext<{
  onView: (view: EditorView, owner: string) => void;
  onEdit: (update: ViewUpdate, owner: string) => void;
} | null>(null);

export const showAnnotationRanges = StateEffect.define<{ ranges: TextRange[]; active?: TextRange }>();
const regularMark = Decoration.mark({ class: 'cm-note-range' });
const activeMark = Decoration.mark({ class: 'cm-note-range cm-note-range-active' });
export const annotationRanges = StateField.define({
  create: () => Decoration.none,
  update(previous, transaction) {
    const effect = transaction.effects.find((candidate) => candidate.is(showAnnotationRanges));
    if (!effect?.is(showAnnotationRanges)) return previous.map(transaction.changes);
    const { ranges, active } = effect.value;
    return Decoration.set([
      ...ranges.map((range) => ({ ...range, mark: regularMark })),
      ...(active ? [{ ...active, mark: activeMark }] : []),
    ].filter(({ from, to }) => from >= 0 && from < to && to <= transaction.newDoc.length)
      .map(({ from, to, mark }) => mark.range(from, to)), true);
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function readMarkups(key: string): Markups {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(saved?.notes) && Array.isArray(saved?.strokes)) return saved;
  } catch { /* Browsers may deny local storage. */ }
  return { notes: [], strokes: [] };
}

export function codeRange(view: EditorView, a: number, b: number): Extract<NoteAnchor, { kind: 'range' }> {
  return rangeIn(view.state.doc, Math.min(a, b), Math.max(a, b));
}

function rangeIn(doc: Text, from: number, to: number): Extract<NoteAnchor, { kind: 'range' }> {
  return { kind: 'range', span: { from, to }, excerpt: doc.sliceString(from, to) };
}

export function restoreAnchors(markups: Markups, doc: Text): Markups {
  if (!markups.notes.some((note) => note.anchor.kind !== 'point')) return markups;
  const text = doc.toString();
  const lines = text.split('\n').map((line) => line.trim());
  return { ...markups, notes: markups.notes.map((note) => {
    const anchor = note.anchor;
    if (anchor.kind === 'point') return note;
    const { excerpt } = anchor;
    if (anchor.kind === 'range') {
      if (anchor.span && anchor.span.to <= text.length && text.slice(anchor.span.from, anchor.span.to) === excerpt) return note;
      const at = excerpt.trim() ? text.indexOf(excerpt) : -1;
      const unique = at >= 0 && text.indexOf(excerpt, at + 1) < 0;
      return { ...note, anchor: { ...anchor, span: unique ? { from: at, to: at + excerpt.length } : null } };
    }
    const { line } = anchor;
    if (!line || !excerpt) return note;
    let located = line <= doc.lines && lines[line - 1] === excerpt ? line : 0;
    if (!located && lines.indexOf(excerpt) === lines.lastIndexOf(excerpt)) located = lines.indexOf(excerpt) + 1;
    if (!located) return { ...note, anchor: { ...anchor, line: null } };
    const row = doc.line(located);
    const from = row.from + row.text.indexOf(excerpt);
    return { ...note, anchor: rangeIn(doc, from, from + excerpt.length) };
  }) };
}

export function mapAnchors(markups: Markups, update: ViewUpdate): Markups {
  if (update.changes.empty || !markups.notes.some((note) => note.anchor.kind !== 'point')) return markups;
  const changes: { from: number; to: number; newFrom: number; newTo: number }[] = [];
  let replacedDocument = false;
  update.changes.iterChangedRanges((from, to, newFrom, newTo) => {
    changes.push({ from, to, newFrom, newTo });
    if (from === 0 && to === update.startState.doc.length && update.startState.doc.lines > 1) replacedDocument = true;
  });
  const doc = update.state.doc;
  if (replacedDocument) return restoreAnchors(markups, doc);
  const remapped = { ...markups, notes: markups.notes.map((note) => {
    const anchor = note.anchor;
    if (anchor.kind !== 'range' || !anchor.span) return note;
    const { from, to } = anchor.span;
    const replacement = changes.find((change) => change.from <= from && change.to >= to);
    if (replacement && (replacement.from < from || replacement.to > to)) {
      const text = doc.sliceString(replacement.newFrom, replacement.newTo);
      const offset = text.indexOf(anchor.excerpt);
      const unique = offset >= 0 && text.indexOf(anchor.excerpt, offset + 1) < 0;
      const start = replacement.newFrom + offset;
      return { ...note, anchor: unique ? rangeIn(doc, start, start + anchor.excerpt.length) : { ...anchor, span: null } };
    }
    const start = replacement?.newFrom ?? update.changes.mapPos(from, 1);
    const end = replacement?.newTo ?? update.changes.mapPos(to, -1);
    return { ...note, anchor: start < end ? rangeIn(doc, start, end) : { ...anchor, span: null } };
  }) };
  return update.transactions.some((transaction) => transaction.isUserEvent('undo')) ? restoreAnchors(remapped, doc) : remapped;
}

function smoothInk(points: Point[], spacing: number): Point[] {
  if (!spacing || points.length < 3) return points;
  const length = points.reduce((total, end, index) => {
    const start = points[index - 1];
    return start ? total + Math.hypot(end.x - start.x, end.y - start.y) : total;
  }, 0);
  spacing = Math.max(spacing, length / Math.max(4096, points.length));
  const regular = [points[0]];
  let gap = spacing;
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1];
    const to = points[index];
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    for (; gap <= length; gap += spacing) {
      regular.push({ x: from.x + dx * gap / length, y: from.y + dy * gap / length });
    }
    gap -= length;
  }
  regular.push(points[points.length - 1]);
  return regular.map((point, index) => {
    if (!index || index === regular.length - 1) return point;
    const before = regular[index - 1];
    const after = regular[index + 1];
    return { x: (before.x + 2 * point.x + after.x) / 4, y: (before.y + 2 * point.y + after.y) / 4 };
  });
}

export function inkPath(samples: Point[], spacing = 0): string {
  const points = smoothInk(samples, spacing);
  const first = points[0];
  if (!first) return '';
  if (points.length === 1) return `M ${first.x} ${first.y} h .01`;
  let path = `M ${first.x} ${first.y}`;
  for (let index = 0; index < points.length - 1; index++) {
    const a = points[index - 1] ?? points[index];
    const b = points[index];
    const c = points[index + 1];
    const d = points[index + 2] ?? c;
    const length = Math.hypot(c.x - b.x, c.y - b.y);
    const first = Math.min(1 / 6, length / (3 * Math.hypot(c.x - a.x, c.y - a.y) || 1));
    const second = Math.min(1 / 6, length / (3 * Math.hypot(d.x - b.x, d.y - b.y) || 1));
    path += ` C ${b.x + (c.x - a.x) * first} ${b.y + (c.y - a.y) * first} ${c.x - (d.x - b.x) * second} ${c.y - (d.y - b.y) * second} ${c.x} ${c.y}`;
  }
  return path;
}

const hitSamples = new WeakMap<Stroke, Point[]>();

export function touchesStroke(stroke: Stroke, point: Point, radius: number): boolean {
  const threshold = (radius + stroke.width / 2) ** 2;
  let points = hitSamples.get(stroke);
  if (!points) {
    points = smoothInk(stroke.points, stroke.smoothing ?? 2.8);
    hitSamples.set(stroke, points);
  }
  return points.some((end, index) => {
    const start = points[index - 1] ?? end;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = dx * dx + dy * dy;
    const along = length ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length)) : 0;
    return (point.x - (start.x + dx * along)) ** 2 + (point.y - (start.y + dy * along)) ** 2 <= threshold;
  });
}
