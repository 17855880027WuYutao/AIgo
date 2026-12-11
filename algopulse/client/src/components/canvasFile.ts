import { ROOT_COMPONENT, type FunctionBoard } from './canvasBoard';
import { INKS, type Ink, type Markups, type NoteAnchor, type Point, type Stroke } from './canvasMarkups';
import type { Draft } from './InputSettings';
import { record } from './runPresentation';

const FORMAT = 'algopulse-canvas';
const VERSION = 1;
const MAX_BYTES = 8 * 1024 * 1024;

export type CanvasFile = { name: string; draft: Draft; board: FunctionBoard; markups: Markups };

function portableDraft({ code, input, tests, entryPoint, referenceCode, sampleProblemId }: Draft): Draft {
  return { code, input, tests, entryPoint, referenceCode, sampleProblemId };
}

export function downloadCanvasFile({ name, draft, board, markups }: CanvasFile) {
  const data = { format: FORMAT, version: VERSION, name, draft: portableDraft(draft),
    board: { ...board, blocks: board.blocks.map((block) => ({ ...block, draft: portableDraft(block.draft) })) }, markups };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  if (blob.size > MAX_BYTES) throw new Error('画布超过 8 MB，请减少内容后再导出。');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filename = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || '画布';
  link.href = url;
  link.download = `${filename}.algopulse`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function invalid(): never {
  throw new Error('画布文件内容不完整，或包含无效数据。');
}

function object(value: unknown) {
  return record(value) ?? invalid();
}

function string(value: unknown) {
  return typeof value === 'string' ? value : invalid();
}

function label(value: unknown) {
  const name = string(value).trim();
  return name.length > 0 && name.length <= 128 ? name : invalid();
}

function optionalString(value: unknown) {
  return value === undefined ? undefined : string(value);
}

function list<T>(value: unknown, read: (item: unknown) => T, limit: number): T[] {
  return Array.isArray(value) && value.length <= limit ? value.map(read) : invalid();
}

function number(value: unknown, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : invalid();
}

function integer(value: unknown, min: number) {
  const next = number(value, min, Number.MAX_SAFE_INTEGER);
  return Number.isSafeInteger(next) ? next : invalid();
}

function point(value: unknown): Point {
  const { x, y } = object(value);
  return { x: number(x, -10_000_000, 10_000_000), y: number(y, -10_000_000, 10_000_000) };
}

function frame(value: unknown) {
  const { width, minHeight } = object(value);
  return { ...point(value), width: width === undefined ? undefined : number(width, 1, 10_000_000),
    minHeight: minHeight === undefined ? undefined : number(minHeight, 1, 10_000_000) };
}

function readDraft(value: unknown): Draft {
  const { code, input, tests, entryPoint, referenceCode, sampleProblemId } = object(value);
  return { code: string(code), input: string(input), tests: optionalString(tests), entryPoint: optionalString(entryPoint),
    referenceCode: optionalString(referenceCode), sampleProblemId: optionalString(sampleProblemId) };
}

function readAnchor(value: unknown): NoteAnchor {
  const anchor = object(value);
  if (anchor.kind === 'point') return { kind: 'point', point: point(anchor.point) };
  const excerpt = string(anchor.excerpt);
  if (anchor.kind === 'line') return { kind: 'line', line: anchor.line === null ? null : integer(anchor.line, 1), excerpt };
  if (anchor.kind !== 'range') return invalid();
  if (anchor.span === null) return { kind: 'range', span: null, excerpt };
  const span = object(anchor.span);
  const from = integer(span.from, 0), to = integer(span.to, from + 1);
  return { kind: 'range', span: { from, to }, excerpt };
}

function readStroke(value: unknown): Stroke {
  const raw = object(value);
  const ink = string(raw.ink);
  if (!INKS.some((preset) => preset === ink) && !/^#[\da-f]{6}$/i.test(ink)) return invalid();
  if (raw.tool !== undefined && raw.tool !== 'pen' && raw.tool !== 'highlighter') return invalid();
  const points = list(raw.points, point, 60_000);
  if (!points.length) return invalid();
  return { id: crypto.randomUUID(), ink: ink as Ink, tool: raw.tool, points, width: number(raw.width, .001, 10_000_000),
    smoothing: raw.smoothing === undefined ? undefined : number(raw.smoothing, 0, 64),
    cuts: raw.cuts === undefined ? undefined : list(raw.cuts, (cut) => {
      if (Array.isArray(cut)) return list(cut, point, 60_000);
      const rawCut = object(cut);
      return { points: list(rawCut.points, point, 60_000), size: number(rawCut.size, .001, 10_000_000) };
    }, 5000) };
}

function decodeCanvasFile(value: unknown): CanvasFile {
  const data = record(value);
  if (data?.format !== FORMAT) throw new Error('请选择 AlgoPulse 导出的 .algopulse 文件。');
  if (data.version !== VERSION) throw new Error('当前版本暂不支持这个画布文件版本。');
  const { root, blocks, links, groups, title, rootName } = object(data.board);
  const owners = new Map<string, string>([[ROOT_COMPONENT, ROOT_COMPONENT]]);
  // Reassign component identities so importing a copy also keeps its future practice history independent.
  const importedBlocks = list(blocks, (value) => {
    const raw = object(value);
    const oldId = label(raw.id);
    if (owners.has(oldId)) return invalid();
    const id = crypto.randomUUID();
    owners.set(oldId, id);
    return { id, name: label(raw.name), geometry: frame(raw.geometry), draft: readDraft(raw.draft) };
  }, 1000);
  const knownOwner = (value: unknown) => owners.get(label(value)) ?? invalid();
  const importedLinks = list(links, (value) => {
    const { from, to, parameter } = object(value);
    return { from: knownOwner(from), to: knownOwner(to), parameter: optionalString(parameter) };
  }, 5000);
  const importedGroups = groups === undefined ? undefined : list(groups, (value) => {
    const { name, members } = object(value);
    return { id: crypto.randomUUID(), name: optionalString(name), members: list(members, knownOwner, 1001) };
  }, 1000);
  const { notes, strokes } = object(data.markups);
  const importedNotes = list(notes, (value) => {
    const { anchor, text, owner } = object(value);
    const oldOwner = optionalString(owner);
    return { id: crypto.randomUUID(), anchor: readAnchor(anchor), text: string(text),
      owner: oldOwner === undefined ? undefined : owners.get(oldOwner) ?? crypto.randomUUID() };
  }, 5000);

  return { name: label(data.name), draft: readDraft(data.draft),
    board: { root: frame(root), blocks: importedBlocks, links: importedLinks, groups: importedGroups,
      title: optionalString(title), rootName: optionalString(rootName) },
    markups: { notes: importedNotes, strokes: list(strokes, readStroke, 5000) } };
}

export async function readCanvasFile(file: File): Promise<CanvasFile> {
  if (file.size > MAX_BYTES) throw new Error('画布文件超过 8 MB。');
  let value: unknown;
  try { value = JSON.parse(await file.text()); }
  catch { throw new Error('无法读取画布文件，请确认文件完整。'); }
  return decodeCanvasFile(value);
}
