import { pythonLanguage } from '@codemirror/lang-python';
import type { Draft } from './InputSettings';
import type { Analysis, JsonInput } from '../types';
import { record, runOptions } from './runPresentation';

export const ROOT_COMPONENT = 'root';
export type FrameGeometry = { x: number; y: number; width?: number; minHeight?: number };
export type FunctionBlock = { id: string; name: string; geometry: FrameGeometry; draft: Draft };
export type FunctionGroup = { id: string; members: string[]; name?: string };
export type CanvasDocument = { id: string; name: string; openedAt?: number; folderId?: string };
export type CanvasFolder = { id: string; name: string };
export type CanvasLibraryPreferences = { starred: string[]; order: string[]; trash: string[] };
export type Connection = { from: string; to: string; parameter?: string };
export type FunctionBoard = { root: FrameGeometry; blocks: FunctionBlock[]; links: Connection[]; groups?: FunctionGroup[];
  title?: string; rootName?: string };
export const EMPTY_BOARD: FunctionBoard = { root: { x: 0, y: 0 }, blocks: [], links: [] };
export type PipelineStep = { id: string; name: string; value?: unknown; error?: string; skipped?: boolean; analysis?: Analysis };

export function targetParameters(code: string, entry = ''): string[] {
  const nodes = pythonLanguage.parser.parse(code).topNode;
  const functions = new Map<string, ReturnType<typeof nodes.getChild>>();
  for (let child = nodes.firstChild; child; child = child.nextSibling) {
    const fn = child.name === 'DecoratedStatement' ? child.getChild('FunctionDefinition') : child;
    if (fn?.name !== 'FunctionDefinition' || fn.getChild('async')) continue;
    const name = fn.getChild('VariableName');
    if (name) functions.set(code.slice(name.from, name.to).normalize('NFKC'), fn.getChild('ParamList'));
  }
  const params = functions.get(entry.trim().normalize('NFKC') || (functions.size === 1 ? functions.keys().next().value ?? '' : 'solve'));
  const names: string[] = [];
  let expecting = true;
  for (let node = params?.firstChild; node; node = node.nextSibling) {
    if (node.name === '(' || node.name === ',') expecting = true;
    else if (expecting && !node.name.endsWith('Comment')) {
      if (node.name === 'VariableName') names.push(code.slice(node.from, node.to).normalize('NFKC'));
      expecting = false;
    }
  }
  return names;
}

export function connectionParameter(link: Connection, draft: Draft, parameters: string[]): string | undefined {
  if (link.parameter) return link.parameter;
  try {
    const input = JSON.parse(draft.input);
    const configured = Object.keys(record(runOptions(input)?.args ?? input) ?? {})[0];
    if (parameters.includes(configured)) return configured;
  } catch { /* A legacy connection can still target the first declared parameter. */ }
  return parameters[0];
}

export function executionOrder(links: Connection[], selected: string): string[] {
  const group = new Set([selected]);
  for (const id of group) {
    for (const edge of links) {
      if (edge.from === id) group.add(edge.to);
      if (edge.to === id) group.add(edge.from);
    }
  }
  const order: string[] = [];
  const pending = new Set(group);
  while (pending.size) {
    const ready = [...pending].filter((id) => !links.some((edge) => edge.to === id && pending.has(edge.from)));
    if (!ready.length) return [];
    for (const id of ready) { order.push(id); pending.delete(id); }
  }
  return order;
}

export function closesCycle(links: Connection[], from: string, to: string) {
  const reachable = new Set([to]);
  for (const current of reachable) {
    if (current === from) return true;
    for (const edge of links) if (edge.from === current) reachable.add(edge.to);
  }
  return false;
}

export function withBindings(input: JsonInput, bindings: Record<string, unknown>, custom: boolean): JsonInput {
  if (!Object.keys(bindings).length) return input;
  if (!custom) return { ...input, ...bindings };
  const options = runOptions(input);
  return { $run: { ...options, args: options ? options.args ?? {} : input, bindings } };
}
