import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownRight, BookOpen, ChevronDown, CircleHelp, CodeXml, Command, Focus, Group, Hand, History,
  Maximize, Minus, Moon, MousePointer2, PanelRight, PanelRightClose, Play, Plus, Radar, Search, SlidersHorizontal, Workflow,
  Sparkles, Sun, Ungroup, X, type LucideIcon,
} from 'lucide-react';
import type { Problem } from '../types';
import { CanvasAnnotations, type AskAnnotation } from './CanvasAnnotations';
import { BoardFrame, BoardWires, CanvasNameInput } from './BoardFrame';
import { BoardGroupFrames } from './BoardGroupFrames';
import { CanvasTutorialGuide } from './CanvasTutorialGuide';
import { isTutorialGroup, TUTORIAL_COUNT, TUTORIAL_SQUARE, TUTORIAL_SUMMARY, type TutorialSession } from './canvasTutorial';
import { ROOT_COMPONENT, closesCycle, executionOrder, type CanvasDocument, type Connection, type FrameGeometry, type FunctionBlock,
  type FunctionBoard, type FunctionGroup } from './canvasBoard';
import './canvasWorkspace.css';

export type CanvasPanel = 'library' | 'results' | 'history' | 'insights' | 'tutor';
type Theme = 'light' | 'dark';
type Camera = { x: number; y: number; zoom: number };
type Position = Pick<Camera, 'x' | 'y'>;
type PaletteCategory = 'commands' | 'examples';
type PaletteItem = { label: string; Icon: LucideIcon; keys?: string; action: () => void; disabled?: boolean };
type SelectionBox = Position & { width: number; height: number };
type CanvasGesture = { kind: 'pan' | 'move' | 'resize' | 'select'; pointerId: number; startX: number; startY: number;
  x: number; y: number; nextPan?: Position; selectionBox?: SelectionBox; append?: boolean };
const HOME_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };
const MIN_ZOOM = .005;
const MAX_ZOOM = 32;
const NO_GROUPS: FunctionGroup[] = [];
const PANEL_TITLE = { library: '算法题库', results: '运行检查器', history: '练习过程', insights: '编码分析', tutor: '读代码助教' };
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function isSpace(event: KeyboardEvent) {
  return event.code === 'Space' || event.key === ' ';
}

function isEditing(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable
    || Boolean(target.closest('input, textarea, select, .cm-editor, [role="textbox"], [role="combobox"], [role="menu"]')));
}

function reservesSpace(target: EventTarget | null, pointerControl: Element | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (isEditing(target)) return true;
  const button = target.closest('button, [role="button"]');
  return Boolean(button && button !== pointerControl);
}

interface Props {
  tutorial?: TutorialSession;
  onExitTutorial: () => void;
  onHelp: () => void;
  onTutorialPan: () => void;
  onTutorialGroupMove: () => void;
  onTutorialContinue: () => void;
  documents: CanvasDocument[];
  documentId: string | null;
  onSelectDocument: (id: string | null) => void;
  onNewCanvas: () => void;
  onCanvasHome: () => void;
  title?: string;
  onRenameTitle?: (name: string) => void;
  description?: string;
  rootName: string;
  problems: Problem[];
  activeId?: string;
  mode: 'demo' | 'practice' | 'custom';
  theme: Theme;
  running: boolean;
  runningNode?: string;
  loadError: boolean;
  runStatus?: string;
  hasTrace: boolean;
  canRun: boolean;
  panel: CanvasPanel | null;
  editor: ReactNode;
  results: ReactNode;
  history: ReactNode;
  insights: ReactNode;
  tutor: ReactNode;
  onPanel: (panel: CanvasPanel | null) => void;
  onSelect: (id: string) => void;
  onCustom: () => void;
  onMode: (mode: 'demo' | 'practice') => void;
  onExample: (reference: boolean) => void;
  onToggleTheme: (anchor?: HTMLElement | null) => void;
  onRun: () => void;
  onTrace: () => void;
  onInputs: () => void;
  onSettings: () => void;
  onRetry: () => void;
  onAskAnnotation: AskAnnotation;
  board: FunctionBoard;
  connections: Connection[];
  parameters: Record<string, string[]>;
  selectedComponent: string;
  onSelectComponent: (id: string) => void;
  onBoardChange: (update: (current: FunctionBoard) => FunctionBoard) => void;
  onRunChain: () => void;
  renderBlock: (block: FunctionBlock) => ReactNode;
}

export function CanvasWorkspace({
  tutorial, onExitTutorial, onHelp, onTutorialPan, onTutorialGroupMove, onTutorialContinue,
  documents, documentId, onSelectDocument, onNewCanvas, onCanvasHome,
  title, onRenameTitle, description, rootName, problems, activeId, mode, theme, running, runningNode, loadError, runStatus, hasTrace, canRun,
  panel, editor, results, history, insights, tutor, onPanel, onSelect, onCustom, onMode, onExample, onToggleTheme,
  onRun, onTrace, onInputs, onSettings, onRetry, onAskAnnotation,
  board, connections, parameters, selectedComponent, onSelectComponent, onBoardChange, onRunChain, renderBlock,
}: Props) {
  const [camera, setCamera] = useState(HOME_CAMERA);
  const [hand, setHand] = useState(false);
  const cameraBeforeTutorial = useRef<{ camera: Camera; hand: boolean }>();
  const previousDocument = useRef(documentId);
  const documentCameras = useRef(new Map<string | null, Camera>());
  const [spaceHeld, setSpaceHeld] = useState(false);
  const spaceDown = useRef(false);
  const pointerControl = useRef<Element | null>(null);
  const panning = hand || spaceHeld;
  const toggleHand = () => setHand((previous) => !previous);
  const [docked, setDocked] = useState(false);
  const [width, setWidth] = useState(445);
  const [panelOffset, setPanelOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<PaletteCategory[]>([]);
  const [activeCommand, setActiveCommand] = useState(0);
  const [framePreview, setFramePreview] = useState<{ id: string; geometry: FrameGeometry }>();
  const [selectedFrames, setSelectedFrames] = useState<string[]>();
  const [selectionBox, setSelectionBox] = useState<SelectionBox>();
  const [linkSource, setLinkSource] = useState<string>();
  const [linkStatus, setLinkStatus] = useState('');
  const [picker, setPicker] = useState<{ id: string; x: number; y: number }>();
  const pickerMenu = useRef<HTMLDivElement>(null);
  const [zoomInput, setZoomInput] = useState<string>();
  const [lastPanel, setLastPanel] = useState<CanvasPanel>('results');
  const dialog = useRef<HTMLDialogElement>(null);
  const documentMenu = useRef<HTMLDivElement>(null);
  const documentTrigger = useRef<HTMLButtonElement>(null);
  const [documentMenuOpen, setDocumentMenuOpen] = useState(false);
  const [renamingTitle, setRenamingTitle] = useState<string>();
  const themeButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const paletteList = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const gesture = useRef<CanvasGesture | null>(null);
  const panFrame = useRef<number>();
  const visiblePanel = panel ?? lastPanel;
  const isInspector = visiblePanel !== 'library';
  const rootFrame = frameGeometry(ROOT_COMPONENT, board.root);
  const runGroup = executionOrder(connections, selectedComponent);
  const boardGroups = board.groups ?? NO_GROUPS;
  const selection = selectedFrames ?? [selectedComponent];
  const selectedGroups = boardGroups.filter(({ members }) => members.every((member) => selection.includes(member)));
  const groupMembers = new Set(selection);
  for (const { members } of boardGroups) {
    if (members.some((member) => groupMembers.has(member))) members.forEach((member) => groupMembers.add(member));
  }
  const canGroup = selection.length > 1 && !boardGroups.some(({ members }) =>
    members.length === groupMembers.size && members.every((member) => groupMembers.has(member)));
  const windowWidth = () => workspace.current?.clientWidth ?? window.innerWidth;

  useEffect(() => () => cancelAnimationFrame(panFrame.current ?? 0), []);
  useEffect(() => {
    if (tutorial) {
      cameraBeforeTutorial.current ??= { camera, hand };
      setHand(false);
      const frame = requestAnimationFrame(() => {
        viewport.current?.focus({ preventScroll: true });
        fit();
      });
      return () => cancelAnimationFrame(frame);
    }
    if (previousDocument.current !== documentId) {
      documentCameras.current.set(previousDocument.current, cameraBeforeTutorial.current?.camera ?? camera);
      previousDocument.current = documentId;
      cameraBeforeTutorial.current = undefined;
      setCamera(documentCameras.current.get(documentId) ?? HOME_CAMERA);
      setHand(false);
    } else if (cameraBeforeTutorial.current) {
      setCamera(cameraBeforeTutorial.current.camera);
      setHand(cameraBeforeTutorial.current.hand);
      cameraBeforeTutorial.current = undefined;
    }
  }, [tutorial?.id, documentId]);
  useEffect(() => {
    if (!documentMenuOpen) return;
    function dismiss(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !documentMenu.current?.contains(event.target) && !documentTrigger.current?.contains(event.target)) {
        setDocumentMenuOpen(false);
      }
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [documentMenuOpen]);
  useEffect(() => {
    if (tutorial?.step === 'group') setSelectedFrames([]);
  }, [tutorial?.step]);
  useEffect(() => {
    if (panel) setLastPanel(panel);
  }, [panel]);
  useEffect(() => {
    setLinkSource(undefined); setLinkStatus(''); setPicker(undefined); setFramePreview(undefined);
    setSelectedFrames(undefined);
  }, [activeId, mode]);
  useEffect(() => {
    setSelectedFrames((previous) => previous?.includes(selectedComponent) ? previous : undefined);
  }, [selectedComponent]);
  useEffect(() => {
    if (!picker) return;
    pickerMenu.current?.querySelector<HTMLButtonElement>('.board-param-choice')?.focus({ preventScroll: true });
    function dismiss(event: globalThis.PointerEvent) {
      if (event.target instanceof Element && !event.target.closest('.board-connector-menu, [data-port]')) setPicker(undefined);
    }
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [picker]);

  useEffect(() => {
    const surface = viewport.current;
    if (!surface) return;
    let settle = 0;
    function zoomWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey && surface?.dataset.hand !== 'true') return;
      event.preventDefault();
      if (!surface || !event.deltaY || gesture.current?.kind === 'pan') return;
      const bounds = surface.getBoundingClientRect();
      const x = event.clientX - bounds.left - bounds.width * .18;
      const y = event.clientY - bounds.top - bounds.height * .24;
      surface.dataset.zooming = 'true';
      window.clearTimeout(settle);
      settle = window.setTimeout(() => { delete surface.dataset.zooming; }, 100);
      setCamera((previous) => {
        const amount = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
        const zoom = clamp(previous.zoom * Math.exp(-clamp(amount, -160, 160) * .0024), MIN_ZOOM, MAX_ZOOM);
        const change = 1 - zoom / previous.zoom;
        return { x: previous.x + (x - previous.x) * change, y: previous.y + (y - previous.y) * change, zoom };
      });
    }
    surface.addEventListener('wheel', zoomWheel, { passive: false });
    return () => {
      window.clearTimeout(settle);
      surface.removeEventListener('wheel', zoomWheel);
    };
  }, [activeId, mode]);

  function openPanel(next: CanvasPanel) {
    onPanel(panel === next ? null : next);
  }

  function hidePanel(restoreFocus: boolean) {
    onPanel(null);
    if (restoreFocus) anchor.current?.focus();
  }

  function showPalette(fromKeyboard = false) {
    if (dialog.current?.open) return;
    setQuery(tutorial?.step === 'assistant' ? '伴学设置' : '');
    setExpandedCategories([]);
    setActiveCommand(0);
    if (dialog.current) {
      dialog.current.dataset.keyboard = String(fromKeyboard);
      dialog.current.showModal();
    }
    searchInput.current?.focus();
  }

  function showNewCanvas() {
    setDocumentMenuOpen(false);
    onNewCanvas();
  }

  function changeTheme() {
    onToggleTheme(themeButton.current);
  }

  function centerCanvas() {
    setCamera(HOME_CAMERA);
    setHand(false);
  }

  function bounds(nodes?: Element[]): { x: number; y: number; width: number; height: number }[] {
    const plane = scene.current;
    if (!plane) return [];
    const origin = plane.getBoundingClientRect();
    const scale = origin.width / plane.clientWidth || 1;
    return (nodes ?? Array.from(plane.querySelectorAll('.canvas-document, .board-frame-extra, .board-group, .markup-pin, .markup-ink-layer > path[d]:not([d=""])')))
      .map((node) => node.getBoundingClientRect()).filter((box) => box.width || box.height).map((box) => ({
        x: (box.left - origin.left) / scale, y: (box.top - origin.top) / scale, width: box.width / scale, height: box.height / scale,
      }));
  }

  function fit(rectangles = bounds()) {
    const area = viewport.current;
    if (!area || !rectangles.length) return;
    const viewportWidth = area.clientWidth, viewportHeight = area.clientHeight;
    const left = Math.min(...rectangles.map((item) => item.x));
    const top = Math.min(...rectangles.map((item) => item.y));
    const right = Math.max(...rectangles.map((item) => item.x + item.width));
    const bottom = Math.max(...rectangles.map((item) => item.y + item.height));
    const zoom = clamp(Math.min((viewportWidth - 100) / Math.max(1, right - left),
      (viewportHeight - 140) / Math.max(1, bottom - top)), MIN_ZOOM, 1);
    setCamera({
      x: viewportWidth * .5 - (left + right) / 2 * zoom - viewportWidth * .18 * (1 - zoom),
      y: viewportHeight * .47 - (top + bottom) / 2 * zoom - viewportHeight * .24 * (1 - zoom),
      zoom,
    });
  }

  function createComponent() {
    const occupied = bounds();
    const id = crypto.randomUUID();
    const position = { x: Math.max(95, ...occupied.map((item) => item.x + item.width)) + 112,
      y: occupied.length ? occupied[0].y : 80, width: 420, minHeight: 192 };
    onBoardChange((current) => ({ ...current, blocks: [...current.blocks, {
      id, name: `自定义函数 ${current.blocks.length + 1}`, geometry: position,
      draft: { code: 'def transform(value=0):\n    return value\n', input: '{}' },
    }] }));
    setHand(false);
    onSelectComponent(id);
    onPanel(null);
    fit([...occupied, { ...position, height: position.minHeight }]);
  }

  function chooseInput(id: string, anchor: HTMLElement, from = linkSource) {
    if (running) return;
    if (from && closesCycle(connections, from, id)) {
      setLinkStatus('这条连线会形成环。递归调用写在 Python 函数里即可。');
      return;
    }
    const box = anchor.getBoundingClientRect();
    setPicker({ id, x: box.left, y: box.bottom + 8 });
    setLinkStatus('');
  }

  function bindInput(parameter: string) {
    if (running || !picker || !linkSource) return;
    const target = picker.id;
    onBoardChange((current) => ({ ...current, links: [
      ...connections.filter((edge) => edge.to !== target || edge.parameter !== parameter),
      { from: linkSource, to: target, parameter },
    ] }));
    setLinkSource(undefined);
    setPicker(undefined);
    setLinkStatus('');
  }

  function disconnect(edge: Connection) {
    if (running) return;
    onBoardChange((current) => ({ ...current, links: connections.filter((link) => link !== edge) }));
    setPicker(undefined);
    setLinkStatus('');
  }

  function selectFrames(next: string[], primary = next[next.length - 1]) {
    setSelectedFrames(next);
    if (primary) onSelectComponent(primary);
  }

  function toggleFrames(members: string[]) {
    const allSelected = members.every((member) => selection.includes(member));
    const next = allSelected ? selection.filter((member) => !members.includes(member)) : [...new Set([...selection, ...members])];
    selectFrames(next, allSelected && next.includes(selectedComponent) ? selectedComponent : next[next.length - 1]);
  }

  function groupFrames() {
    if (!canGroup) return;
    const members = [...groupMembers];
    const group = { id: crypto.randomUUID(), members };
    onBoardChange((current) => ({ ...current, groups: [
      ...(current.groups ?? []).filter((group) => !group.members.some((member) => groupMembers.has(member))),
      group,
    ] }));
    selectFrames(members, selectedComponent);
  }

  function ungroupFrames() {
    if (!selectedGroups.length) return;
    const ids = new Set(selectedGroups.map(({ id }) => id));
    onBoardChange((current) => ({ ...current, groups: (current.groups ?? []).filter((group) => !ids.has(group.id)) }));
  }

  function translated(geometry: FrameGeometry, offset: Position): FrameGeometry {
    return { ...geometry, x: geometry.x + offset.x, y: geometry.y + offset.y };
  }

  function frameGeometry(id: string, geometry: FrameGeometry) {
    return framePreview?.id === id ? framePreview.geometry : geometry;
  }

  function moveGroup(group: FunctionGroup, offset: Position) {
    onBoardChange((current) => ({
      ...current, root: group.members.includes(ROOT_COMPONENT) ? translated(current.root, offset) : current.root,
      blocks: current.blocks.map((block) => group.members.includes(block.id)
        ? { ...block, geometry: translated(block.geometry, offset) } : block),
    }));
    if (isTutorialGroup(group)) onTutorialGroupMove();
  }

  function locateTutorial() {
    if (!tutorial || !scene.current) return;
    const ids = tutorial.step === 'connect' ? [TUTORIAL_COUNT, TUTORIAL_SUMMARY]
      : tutorial.step === 'group' ? [TUTORIAL_SQUARE, TUTORIAL_COUNT] : [TUTORIAL_SQUARE];
    const targets = [...scene.current.querySelectorAll<HTMLElement>('.board-frame[data-component]')]
      .filter((frame) => ids.includes(frame.dataset.component ?? ''));
    if (!targets.length) return;
    onPanel(null);
    fit(bounds(targets));
    if (ids.length === 1) onSelectComponent(ids[0]);
  }

  function frameControls(id: string) {
    const inbound = connections.filter((link) => link.to === id);
    return {
      portState: { connecting: linkSource === id, targeting: Boolean(linkSource) && linkSource !== id,
        inbound, outbound: connections.some((link) => link.from === id) },
      resizable: selection.length === 1,
      onSelect: () => { setSelectedFrames(undefined); onSelectComponent(id); },
      onPreview: (geometry: FrameGeometry | null) => setFramePreview(geometry ? { id, geometry } : undefined),
      onGeometry: (geometry: FrameGeometry) => onBoardChange((current) => id === ROOT_COMPONENT
        ? { ...current, root: geometry }
        : { ...current, blocks: current.blocks.map((block) => block.id === id ? { ...block, geometry } : block) }),
      onOutput: () => {
        if (running) return;
        setPicker(undefined);
        setLinkSource(linkSource === id ? undefined : id);
        setLinkStatus(linkSource === id ? '' : '点选或拖到另一个构件的输入端口。');
      },
      onOutputDrag: (target?: HTMLElement) => {
        if (running) return;
        setLinkSource(id);
        if (target?.dataset.owner) chooseInput(target.dataset.owner, target, id);
        else setLinkStatus('点选或拖到另一个构件的输入端口。');
      },
      onInput: (anchor: HTMLElement) => chooseInput(id, anchor),
    };
  }

  const commands: PaletteItem[] = [
    { label: '新建画布', Icon: Plus, action: showNewCanvas },
    { label: '运行代码', Icon: Play, keys: 'Ctrl ↵', action: onRun, disabled: !canRun || running },
    { label: '打开算法题库', Icon: BookOpen, keys: 'Alt 1', action: () => openPanel('library') },
    { label: '打开运行检查器', Icon: PanelRight, keys: 'Alt 2', action: () => openPanel('results') },
    { label: '打开练习过程', Icon: History, keys: 'Alt 3', action: () => openPanel('history') },
    { label: '打开编码分析', Icon: Radar, action: () => openPanel('insights') },
    { label: '读代码助教', Icon: Sparkles, action: () => openPanel('tutor'), disabled: !canRun },
    { label: '多函数新手教程', Icon: CircleHelp, action: onHelp },
    { label: '播放执行轨迹', Icon: Activity, action: onTrace, disabled: !hasTrace },
    { label: '编辑输入与用例', Icon: SlidersHorizontal, action: onInputs, disabled: !canRun },
    { label: '打开自定义函数', Icon: CodeXml, action: onCustom },
    { label: '新建自定义函数', Icon: Plus, action: createComponent },
    { label: '缩放到全部构件', Icon: Maximize, action: () => fit() },
    { label: '组合构件', Icon: Group, keys: 'Ctrl G', action: groupFrames, disabled: !canGroup },
    { label: '取消组合', Icon: Ungroup, keys: 'Ctrl Shift G', action: ungroupFrames, disabled: !selectedGroups.length },
    { label: '运行当前连线', Icon: Workflow, action: onRunChain, disabled: runGroup.length < 2 || running },
    { label: '回到画布原位', Icon: Focus, keys: 'Alt 0', action: centerCanvas },
    { label: theme === 'dark' ? '使用浅色主题' : '使用深色主题', Icon: theme === 'dark' ? Sun : Moon, action: changeTheme },
    { label: '伴学设置', Icon: SlidersHorizontal, action: onSettings },
    { label: '返回经典工作台', Icon: ArrowDownRight, action: () => window.location.assign(window.location.pathname) },
  ];
  const search = query.trim().toLowerCase();
  const categories: { id: PaletteCategory; title: string; items: PaletteItem[] }[] = [
    { id: 'commands', title: '命令', items: commands },
    { id: 'examples', title: '算法案例', items: problems.map((problem) => ({
      label: problem.title, Icon: BookOpen, action: () => onSelect(problem.id),
    })) },
  ];
  const sections = categories.map((category) => ({
    ...category, items: category.items.filter((item) => !item.disabled && item.label.toLowerCase().includes(search)),
    expanded: Boolean(search) || expandedCategories.includes(category.id),
  }));
  const matches = sections.flatMap(({ expanded, items }) => expanded ? items : []);

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (isSpace(event)) {
        if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey
          || reservesSpace(event.target, pointerControl.current) || document.querySelector('dialog[open]')) return;
        if (event.repeat && !spaceDown.current) return;
        event.preventDefault();
        if (!spaceDown.current) {
          spaceDown.current = true;
          setSpaceHeld(true);
        }
        return;
      }
      if (event.isComposing || event.repeat) return;
      const command = event.metaKey || event.ctrlKey;
      if (command && event.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]:not(.canvas-command-dialog)')) return;
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else showPalette(true);
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (command && !event.altKey && event.key.toLowerCase() === 'g' && !isEditing(event.target)) {
        if (event.shiftKey ? selectedGroups.length > 0 : canGroup) {
          event.preventDefault();
          if (event.shiftKey) ungroupFrames();
          else groupFrames();
        }
      } else if (command && event.key === 'Enter' && canRun && !running) {
        event.preventDefault();
        onRun();
      } else if (event.altKey && ['0', '1', '2', '3'].includes(event.key)) {
        event.preventDefault();
        if (event.key === '0') centerCanvas();
        else openPanel(event.key === '1' ? 'library' : event.key === '2' ? 'results' : 'history');
      } else if (event.key === 'Escape') {
        if (documentMenuOpen) { setDocumentMenuOpen(false); documentTrigger.current?.focus(); return; }
        if (spaceDown.current) { releaseSpace(); return; }
        if (picker || linkSource) { setPicker(undefined); setLinkSource(undefined); setLinkStatus(''); return; }
        if (panel) hidePanel(true);
        else if (hand) setHand(false);
        else if (selection.length > 1) setSelectedFrames(undefined);
      }
    }
    function releaseSpace() {
      if (!spaceDown.current) return;
      spaceDown.current = false;
      setSpaceHeld(false);
      const current = gesture.current;
      const surface = viewport.current;
      if (!hand && current?.kind === 'pan') {
        finishGesture(current.pointerId);
        if (surface?.hasPointerCapture(current.pointerId)) surface.releasePointerCapture(current.pointerId);
      }
    }
    function keyup(event: KeyboardEvent) {
      if (!isSpace(event) || !spaceDown.current) return;
      event.preventDefault();
      releaseSpace();
    }
    function focusin(event: FocusEvent) {
      if (event.target !== pointerControl.current) pointerControl.current = null;
      if (reservesSpace(event.target, pointerControl.current) || document.querySelector('dialog[open]')) releaseSpace();
    }
    function pointerdown(event: globalThis.PointerEvent) {
      const button = event.target instanceof Element ? event.target.closest('button, [role="button"]') : null;
      if (button) pointerControl.current = button;
    }
    function visibility() { if (document.hidden) releaseSpace(); }
    document.addEventListener('keydown', shortcuts);
    document.addEventListener('keyup', keyup);
    document.addEventListener('focusin', focusin);
    document.addEventListener('pointerdown', pointerdown, true);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', releaseSpace);
    return () => {
      document.removeEventListener('keydown', shortcuts);
      document.removeEventListener('keyup', keyup);
      document.removeEventListener('focusin', focusin);
      document.removeEventListener('pointerdown', pointerdown, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', releaseSpace);
    };
  });

  function paintPan(position: Position) {
    const style = viewport.current?.style;
    style?.setProperty('--camera-x', `${position.x}px`);
    style?.setProperty('--camera-y', `${position.y}px`);
  }

  function startGesture(event: PointerEvent<HTMLElement>, kind: 'pan' | 'move' | 'resize') {
    if (event.button !== 0 || gesture.current) return;
    if (kind === 'pan' && !panning) return;
    if (kind === 'pan' && !spaceHeld && event.target instanceof Element && event.target.closest('[data-board-control]')) return;
    if (kind === 'move' && (docked || windowWidth() < 880)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    let position: Position = kind === 'move' ? panelOffset : { x: width, y: 0 };
    if (kind === 'pan') {
      const displayed = getComputedStyle(event.currentTarget);
      const current = { x: parseFloat(displayed.getPropertyValue('--camera-x')),
        y: parseFloat(displayed.getPropertyValue('--camera-y')), zoom: parseFloat(displayed.getPropertyValue('--camera-zoom')) };
      position = current;
      if (current.x !== camera.x || current.y !== camera.y || current.zoom !== camera.zoom) setCamera(current);
    }
    gesture.current = { kind, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: position.x, y: position.y };
    if (kind === 'pan') event.stopPropagation();
    setDragging(true);
  }

  function beginCanvasGesture(event: PointerEvent<HTMLElement>) {
    if (panning) { startGesture(event, 'pan'); return; }
    if (event.button !== 0 || gesture.current || !(event.target instanceof Element)) return;
    const target = event.target;
    const component = target.closest<HTMLElement>('[data-component]');
    const id = component?.dataset.component;
    if (id && event.shiftKey && !(target.closest('.cm-editor') && component?.contains(document.activeElement))) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.focus({ preventScroll: true });
      toggleFrames([id]);
      return;
    }
    if (id || target.closest('[data-markup-control], .canvas-document-head')) return;
    const viewportRect = event.currentTarget.getBoundingClientRect();
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { kind: 'select', pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      x: viewportRect.left, y: viewportRect.top, append: event.shiftKey };
  }

  function updateGesture(event: PointerEvent<HTMLElement>) {
    const start = gesture.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - start.startX;
    const deltaY = event.clientY - start.startY;
    if (start.kind === 'pan') {
      start.nextPan = { x: start.x + deltaX, y: start.y + deltaY };
      if (panFrame.current === undefined) panFrame.current = requestAnimationFrame(() => {
        panFrame.current = undefined;
        if (gesture.current === start && start.nextPan) paintPan(start.nextPan);
      });
    } else if (start.kind === 'select') {
      if (!start.selectionBox && Math.hypot(deltaX, deltaY) < 4) return;
      start.selectionBox = { x: Math.min(start.startX, event.clientX) - start.x, y: Math.min(start.startY, event.clientY) - start.y,
        width: Math.abs(deltaX), height: Math.abs(deltaY) };
      if (panFrame.current === undefined) panFrame.current = requestAnimationFrame(() => {
        panFrame.current = undefined;
        if (gesture.current === start) setSelectionBox(start.selectionBox);
      });
    } else if (start.kind === 'move') {
      setPanelOffset({ x: clamp(start.x + deltaX, Math.min(0, width + 92 - windowWidth()), 0),
        y: clamp(start.y + deltaY, 0, Math.max(0, window.innerHeight - 360)) });
    } else {
      setWidth(clamp(start.x - deltaX, 320, Math.min(660, windowWidth() * .56)));
    }
  }

  function finishGesture(pointerId: number, commitSelection = false) {
    const current = gesture.current;
    if (!current || current.pointerId !== pointerId) return;
    gesture.current = null;
    cancelAnimationFrame(panFrame.current ?? 0);
    panFrame.current = undefined;
    if (current.nextPan) {
      const position = current.nextPan;
      paintPan(position);
      setCamera((previous) => ({ ...previous, ...position }));
      if (tutorial?.step === 'pan' && Math.hypot(position.x - current.x, position.y - current.y) >= 8) {
        setHand(false);
        onTutorialPan();
      }
    }
    if (current.kind === 'select') {
      setSelectionBox(undefined);
      const box = current.selectionBox;
      if (commitSelection && box && scene.current) {
        const left = current.x + box.x;
        const top = current.y + box.y;
        const hit = [...scene.current.querySelectorAll<HTMLElement>('.board-frame[data-component]')].flatMap((element) => {
          const bounds = element.getBoundingClientRect();
          const id = element.dataset.component;
          return id && bounds.left < left + box.width && bounds.right > left && bounds.top < top + box.height && bounds.bottom > top
            ? [id] : [];
        });
        selectFrames(current.append ? [...new Set([...selection, ...hit])] : hit);
      } else if (commitSelection && !current.append) setSelectedFrames([]);
    }
    setDragging(false);
  }

  const gestureHandlers = {
    onPointerMove: updateGesture,
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (gesture.current?.kind === 'pan' || gesture.current?.kind === 'select') updateGesture(event);
      finishGesture(event.pointerId, true);
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => finishGesture(event.pointerId),
    onLostPointerCapture: (event: PointerEvent<HTMLElement>) => finishGesture(event.pointerId),
  };
  const changeZoom = (scale: (current: number) => number) => setCamera((previous) => {
    const zoom = clamp(scale(previous.zoom), MIN_ZOOM, MAX_ZOOM);
    const viewportWidth = viewport.current?.clientWidth ?? 0;
    const viewportHeight = viewport.current?.clientHeight ?? 0;
    const factor = 1 - zoom / previous.zoom;
    return { zoom, x: previous.x + (viewportWidth * .32 - previous.x) * factor,
      y: previous.y + (viewportHeight * .26 - previous.y) * factor };
  });
  const invoke = (action: () => void) => { dialog.current?.close(); action(); };
  const choose = (next: number) => {
    setActiveCommand(next);
    paletteList.current?.querySelectorAll('.canvas-palette-item')[next]?.scrollIntoView({ block: 'nearest' });
  };
  const canDock = isInspector && docked && panel !== null;
  const layoutKey = JSON.stringify([title, renamingTitle, rootFrame,
    board.blocks.map((block) => [block.id, frameGeometry(block.id, block.geometry)])]);
  useEffect(() => {
    if (tutorial?.step !== 'performance' || panel !== 'results' || running) return;
    const frame = requestAnimationFrame(() => {
      workspace.current?.querySelector('.performance-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [tutorial?.step, panel, running]);

  const tutorialActions = tutorial?.step === 'assistant' ? [
    { label: '伴学设置', onClick: onSettings },
    { label: '读代码助教', onClick: () => onPanel('tutor') },
  ] : tutorial?.step === 'performance' ? [
    { label: '定位平方函数', onClick: locateTutorial },
    { label: '打开运行检查器', onClick: () => onPanel('results') },
  ] : tutorial?.step === 'originality' ? [
    { label: '打开编码分析', onClick: () => onPanel('insights') },
  ] : [];

  const runName = board.blocks.find((block) => block.id === selectedComponent)?.name ?? board.rootName ?? title;

  return (
    <div className="canvas-workspace" ref={workspace} data-docked={canDock} data-dragging={dragging}
      data-connecting={Boolean(linkSource)} data-board-overview={camera.zoom < .24}
      data-tutorial-step={tutorial?.step} data-tutorial-port={tutorial?.step === 'connect' && (linkSource === TUTORIAL_COUNT ? 'input' : 'output')}
      style={{ '--inspector-width': `${width}px`, '--panel-x': `${panelOffset.x}px`, '--panel-y': `${panelOffset.y}px` } as CSSProperties}>
      <header className="canvas-top">
        <button className="canvas-brand canvas-home-trigger" type="button" aria-label="画布主页" title="画布主页" onClick={onCanvasHome}>
          <span className="canvas-brand-icon"><Activity size={17} strokeWidth={2.3} /></span><strong>AlgoPulse</strong>
        </button>
        <button ref={documentTrigger} className="canvas-location" type="button" aria-label="切换画布"
          title="切换或新建画布" aria-expanded={documentMenuOpen} onClick={() => setDocumentMenuOpen(!documentMenuOpen)}>
          {title ?? '画布'}<ChevronDown size={13} />
        </button>
        <div className="canvas-top-actions">
          {(canGroup || selectedGroups.length > 0) && <div className="canvas-group-actions" aria-label="组合操作">
            {canGroup && <button type="button" aria-label="组合构件" title="组合构件（Ctrl / ⌘ + G）"
              className="canvas-file-action" onClick={groupFrames}><Group size={15} /><span>组合</span></button>}
            {selectedGroups.length > 0 && <button type="button" aria-label="取消组合" title="取消组合（Ctrl / ⌘ + Shift + G）"
              className="canvas-file-action" onClick={ungroupFrames}><Ungroup size={15} /><span>取消组合</span></button>}
          </div>}
          <button className="canvas-command-trigger" title="搜索命令 (Ctrl / ⌘ + K)" onClick={() => showPalette()}>
            <Search size={14} /><span>搜索命令</span><kbd>Ctrl K</kbd>
          </button>
          <button className="canvas-help canvas-command-trigger" type="button" aria-label="帮助" title="帮助与新手教程" onClick={onHelp}>
            <CircleHelp size={16} /><span>帮助</span>
          </button>
          <button ref={themeButton} className="canvas-icon" type="button"
            aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'} onClick={changeTheme}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>
      {documentMenuOpen && <div ref={documentMenu} className="canvas-document-menu canvas-surface" role="group" aria-label="画布列表">
        <button className="canvas-problem board-new" type="button" onClick={showNewCanvas}><Plus size={15} />新建画布</button>
        <button className="canvas-problem" type="button" aria-current={!documentId && !tutorial ? 'page' : undefined}
          onClick={() => { onSelectDocument(null); setDocumentMenuOpen(false); }}>原有画布</button>
        {documents.map(({ id, name }) => <button key={id} className="canvas-problem" type="button"
          aria-current={id === documentId && !tutorial ? 'page' : undefined}
          onClick={() => { onSelectDocument(id); setDocumentMenuOpen(false); }}>{name}</button>)}
      </div>}

      <CanvasAnnotations key={tutorial?.id ?? `${activeId ?? 'loading'}:${mode}`} scope={`${activeId ?? 'loading'}:${mode}`} ephemeral={Boolean(tutorial)}
        viewport={viewport} scene={scene} hand={hand} panning={panning} selected={selectedComponent} layoutKey={layoutKey}
        onToggleHand={toggleHand} onExitHand={() => setHand(false)} onAsk={onAskAnnotation}>
      <main className="canvas-viewport" ref={viewport} data-hand={panning} tabIndex={-1}
        style={{ '--camera-x': `${camera.x}px`, '--camera-y': `${camera.y}px`, '--camera-zoom': camera.zoom } as CSSProperties}
        onPointerDownCapture={beginCanvasGesture} {...gestureHandlers}>
        <div className="canvas-ruler" aria-hidden="true" />
        <div className="canvas-scene" ref={scene}>
          <div className="canvas-document" style={{ translate: `${rootFrame.x}px ${rootFrame.y}px`,
            '--manual-root-width': rootFrame.width ? `${rootFrame.width}px` : undefined } as CSSProperties}>
            <header className="canvas-document-head" key={activeId}>
              <h1>{title && activeId && onRenameTitle
                ? renamingTitle === activeId
                  ? <CanvasNameInput name={title} label="画布名称" className="canvas-document-name-input"
                    onSave={onRenameTitle} onClose={() => setRenamingTitle(undefined)} />
                  : <button className="canvas-document-name" type="button" title="双击修改画布名称"
                    aria-label={`编辑画布名称 ${title}`} onDoubleClick={() => setRenamingTitle(activeId)}
                    onClick={(event) => { if (event.detail === 0) setRenamingTitle(activeId); }}
                    onKeyDown={(event) => {
                      if (event.key === 'F2') { event.preventDefault(); setRenamingTitle(activeId); }
                    }}>{title}</button>
                : title ?? (loadError ? '题库暂时不可用' : '正在加载题库…')}</h1>
              {description && <p>{description}</p>}
              {loadError && !canRun && <button className="canvas-file-action" onClick={onCustom}>打开自定义函数</button>}
            </header>
            {editor && <BoardFrame key={activeId} id={ROOT_COMPONENT} root name={rootName} geometry={rootFrame}
              selected={selection.includes(ROOT_COMPONENT)} {...frameControls(ROOT_COMPONENT)}
              onRename={mode === 'custom' && !tutorial
                ? (name) => onBoardChange((current) => ({ ...current, rootName: name })) : undefined}
              controls={mode !== 'custom' && <button className="canvas-file-action" type="button" data-markup-control
                onClick={() => onMode(mode === 'demo' ? 'practice' : 'demo')}>{mode === 'demo' ? '切到练习' : '切到演示'}</button>}>
              {editor}
            </BoardFrame>}
          </div>
          {board.blocks.map((block) => <BoardFrame key={block.id} id={block.id} name={block.name}
            selected={selection.includes(block.id)} geometry={frameGeometry(block.id, block.geometry)}
            {...frameControls(block.id)} onRename={(name) => onBoardChange((current) => ({ ...current,
              blocks: current.blocks.map((item) => item.id === block.id ? { ...item, name } : item) }))}>
            {renderBlock(block)}
          </BoardFrame>)}
          <BoardWires links={connections} groups={boardGroups} revision={layoutKey} runningNode={runningNode}
            source={linkSource} target={picker?.id} />
          <BoardGroupFrames groups={boardGroups} selection={selection} revision={layoutKey}
            onSelect={(group, extend) => extend ? toggleFrames(group.members)
              : selectFrames(group.members, group.members.includes(selectedComponent) ? selectedComponent : undefined)}
            onMove={moveGroup} onRename={(group, name) => onBoardChange((current) => ({
              ...current, groups: (current.groups ?? []).map((item) => item.id === group.id ? { ...item, name } : item),
            }))} />
        </div>
        {selectionBox && <div className="board-selection-box" aria-hidden="true"
          style={{ left: selectionBox.x, top: selectionBox.y, width: selectionBox.width, height: selectionBox.height }} />}
      </main>
      </CanvasAnnotations>
      {tutorial && <CanvasTutorialGuide step={tutorial.step} onExit={onExitTutorial} onContinue={onTutorialContinue} actions={tutorialActions}
        groupReady={boardGroups.some(isTutorialGroup)}
        onLocate={['group', 'connect', 'inspect', 'fix'].includes(tutorial.step) ? locateTutorial : undefined} />}

      <nav className="canvas-tools canvas-surface" aria-label="画布工具">
        <button className="canvas-icon" type="button" aria-label="算法题库" title="算法题库 (Alt + 1)" aria-pressed={panel === 'library'}
          onClick={(event) => { anchor.current = event.currentTarget; openPanel('library'); }}><BookOpen size={18} /></button>
        <button className="canvas-icon" type="button" aria-label="输入与用例" title="输入与用例"
          disabled={!canRun} onClick={onInputs}><SlidersHorizontal size={18} /></button>
        <span className="canvas-tool-rule" />
        <button className="canvas-icon" type="button" aria-label="平移画布" title="平移画布（按住空格临时启用）"
          data-panning={panning} aria-pressed={hand} onClick={toggleHand}>
          {panning ? <Hand size={18} /> : <MousePointer2 size={18} />}
        </button>
        <button className="canvas-icon canvas-tools-search" type="button" aria-label="全部命令" title="全部命令" onClick={() => showPalette()}><Command size={17} /></button>
      </nav>

      <div className="canvas-run canvas-surface" aria-label="运行控制">
        <button className="canvas-play" title={runName ? `运行 ${runName}` : '运行代码'} onClick={(event) => {
          anchor.current = event.currentTarget;
          onRun();
        }} disabled={!canRun || running}><Play size={15} fill="currentColor" />{running ? '运行中…' : '运行代码'}</button>
        {runGroup.length > 1 && <button className="canvas-icon" type="button" onClick={onRunChain} disabled={running}
          aria-label="运行连线" title="按依赖顺序运行整组"><Workflow size={17} /></button>}
        <button className="canvas-icon" type="button" aria-label="运行检查器" title="运行检查器 (Alt + 2)"
          aria-pressed={panel === 'results'} onClick={(event) => { anchor.current = event.currentTarget; openPanel('results'); }}><PanelRight size={17} /></button>
        <button className="canvas-icon" type="button" aria-label="练习过程" title="练习过程 (Alt + 3)"
          aria-pressed={panel === 'history'} onClick={(event) => { anchor.current = event.currentTarget; openPanel('history'); }}><History size={17} /></button>
        {runStatus && <output className="canvas-run-status">{runStatus}</output>}
      </div>
      {linkStatus && <output className="board-link-status canvas-surface">{linkStatus}</output>}
      {picker && <div ref={pickerMenu} className="board-connector-menu canvas-surface" data-markup-control
        role="group" aria-label={linkSource ? '连接到参数' : '输入连线'}
        style={{ left: clamp(picker.x - 12, 10, window.innerWidth - 252),
          top: clamp(picker.y, 56, Math.max(56, window.innerHeight - 275)) }}>
        <header><strong>{linkSource ? '连接到参数' : '输入连线'}</strong>
          <button type="button" className="canvas-icon" aria-label="关闭参数选择" onClick={() => setPicker(undefined)}><X size={14} /></button>
        </header>
        {linkSource && (parameters[picker.id] ?? []).map((parameter) => {
          const existing = connections.find((edge) => edge.to === picker.id && edge.parameter === parameter);
          return <button key={parameter} className="board-param-choice" type="button"
            data-tutorial-target={tutorial?.step === 'connect' && linkSource === TUTORIAL_COUNT && picker.id === TUTORIAL_SUMMARY && parameter === 'count'}
            onClick={() => bindInput(parameter)}>
            <code>{parameter}</code>{existing && <small>替换连线</small>}
          </button>;
        })}
        {connections.filter((edge) => edge.to === picker.id).map((edge) => <button key={`${edge.from}:${edge.parameter ?? ''}`}
          className="board-param-choice board-param-remove" type="button" onClick={() => disconnect(edge)}>
          <code>{edge.parameter ?? '旧连线'}</code>
          <small>{edge.parameter && !parameters[picker.id]?.includes(edge.parameter) ? '参数已失效 · 断开' : '断开'}</small>
        </button>)}
        {!(linkSource ? parameters[picker.id]?.length : connections.some((edge) => edge.to === picker.id)) &&
          <p>{linkSource ? '当前入口没有可连接的参数。请检查函数定义或入口名称。' : '先从其他构件的输出端口发起连线。'}</p>}
      </div>}

      <div className="canvas-zoom canvas-surface" aria-label="画布缩放">
        <button className="canvas-icon" type="button" title="缩小" aria-label="缩小" disabled={camera.zoom <= MIN_ZOOM} onClick={() => changeZoom((value) => value / 1.25)}><Minus size={16} /></button>
        <input className="board-zoom-value" aria-label="缩放比例" inputMode="decimal"
          value={zoomInput ?? `${Math.round(camera.zoom * 1000) / 10}%`}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setZoomInput(event.target.value)}
          onBlur={(event) => {
            const value = Number(event.currentTarget.value.replace('%', ''));
            if (value > 0 && Number.isFinite(value)) changeZoom(() => value / 100);
            setZoomInput(undefined);
          }}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        <button className="canvas-icon" type="button" title="放大" aria-label="放大" disabled={camera.zoom >= MAX_ZOOM} onClick={() => changeZoom((value) => value * 1.25)}><Plus size={16} /></button>
        <button className="canvas-icon canvas-reset" type="button" title="缩放到全部构件" aria-label="缩放到全部构件" onClick={() => fit()}><Maximize size={15} /></button>
      </div>

      <aside className="canvas-panel canvas-surface" data-open={Boolean(panel)}
        data-side={isInspector ? 'right' : 'left'} data-fixed={docked} aria-label={PANEL_TITLE[visiblePanel]} aria-hidden={!panel}
        ref={(node) => { if (node) node.inert = !panel; }}>
        <header className="canvas-panel-head">
          <h2 className="canvas-panel-title" onPointerDown={(event) => isInspector && startGesture(event, 'move')} {...gestureHandlers}>
            {PANEL_TITLE[visiblePanel]}
          </h2>
          {isInspector && <button className="canvas-icon canvas-dock" type="button" aria-label={docked ? '解除停靠' : '停靠检查器'}
            title={docked ? '解除停靠' : '停靠检查器'} aria-pressed={docked} onClick={() => {
              setPanelOffset({ x: 0, y: 0 });
              setDocked(!docked);
            }}>{docked ? <PanelRightClose size={17} /> : <PanelRight size={17} />}</button>}
          <button className="canvas-icon" type="button" aria-label="关闭面板" title="关闭面板 (Esc)" onClick={() => hidePanel(true)}><X size={17} /></button>
        </header>
        {isInspector && <div className="canvas-resize" role="separator" aria-label="调整检查器宽度"
          aria-orientation="vertical" aria-valuemin={320} aria-valuemax={660} aria-valuenow={width} tabIndex={panel ? 0 : -1}
          onPointerDown={(event) => startGesture(event, 'resize')} {...gestureHandlers}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            setWidth(clamp(width + (event.key === 'ArrowLeft' ? 24 : -24), 320, Math.min(660, windowWidth() * .56)));
          }} />}
        <div className="canvas-panel-content">
          {visiblePanel === 'library' && <div className="canvas-library">
            <button type="button" className="canvas-problem" aria-current={mode === 'custom' ? 'page' : undefined} onClick={onCustom}>
              <CodeXml size={15} /> 自定义函数
            </button>
            <button type="button" className="canvas-problem board-new" onClick={createComponent}>
              <Plus size={15} /> 新建自定义函数
            </button>
            {problems.map((problem) => <button key={problem.id} type="button" className="canvas-problem"
              aria-current={problem.id === activeId ? 'page' : undefined} onClick={() => onSelect(problem.id)}>
              <span>{problem.title}</span><small>{problem.difficulty}</small>
            </button>)}
            {!problems.length && (loadError ? <button className="canvas-file-action" onClick={onRetry}>重新加载题库</button>
              : <p>正在加载题库…</p>)}
            {mode === 'demo' && <div className="canvas-library-examples">
              <button className="canvas-file-action" onClick={() => onExample(false)}>载入典型错题</button>
              <button className="canvas-file-action" onClick={() => onExample(true)}>载入参考解法</button>
            </div>}
          </div>}
          <div className="canvas-results-content" hidden={visiblePanel !== 'results'}>{results}</div>
          {visiblePanel === 'history' && (history || <p className="canvas-panel-note">切到练习即可保存运行记录。</p>)}
          {visiblePanel === 'insights' && insights}
          {visiblePanel === 'tutor' && tutor}
        </div>
        {isInspector && <nav className="canvas-inspector-tools" aria-label="检查器工具">
          {([{ key: 'results', Icon: PanelRight }, { key: 'tutor', Icon: Sparkles }, { key: 'history', Icon: History },
            { key: 'insights', Icon: Radar }] as const)
            .map(({ key, Icon }) => <button key={key} className="canvas-icon" type="button" aria-label={PANEL_TITLE[key]} title={PANEL_TITLE[key]}
              aria-pressed={visiblePanel === key} onClick={() => onPanel(key)}><Icon size={16} /></button>)}
        </nav>}
      </aside>

      <dialog className="canvas-command-dialog canvas-surface" ref={dialog} aria-label="搜索命令" onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
        <div className="canvas-palette">
          <div className="canvas-palette-search">
            <Search size={19} />
            <input aria-label="输入命令名称" placeholder="搜索命令或题目" ref={searchInput} value={query}
              onChange={(event) => { setQuery(event.target.value); setActiveCommand(0); }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (!matches.length) {
                  if (!search && event.key === 'ArrowDown') {
                    event.preventDefault();
                    setExpandedCategories(['commands']);
                    setActiveCommand(0);
                  }
                  return;
                }
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  choose((activeCommand + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  if (matches[activeCommand]) invoke(matches[activeCommand].action);
                }
              }} />
            <button className="canvas-icon" type="button" aria-label="关闭命令面板" onClick={() => dialog.current?.close()}><X size={17} /></button>
          </div>
          <div className="canvas-palette-list" ref={paletteList}>
            {sections.map(({ id, title: name, expanded, items }) => !search || items.length ? <section key={id} className="canvas-palette-section">
              {search ? <h3 className="canvas-palette-category">{name}</h3>
                : <button className="canvas-palette-category" type="button" aria-expanded={expanded} onClick={() => {
                  setExpandedCategories((previous) => expanded ? previous.filter((item) => item !== id) : [...previous, id]);
                  setActiveCommand(0);
                }}><ChevronDown size={15} /><span>{name}</span></button>}
              {expanded && items.map((item) => {
                const { label, Icon, keys, action } = item;
                const index = matches.indexOf(item);
                return <button key={label} type="button" className="canvas-palette-item" data-active={activeCommand === index} data-tutorial-command={tutorial?.step === 'assistant' && label === '伴学设置'}
                  onMouseEnter={() => setActiveCommand(index)} onClick={() => invoke(action)}>
                  <Icon size={17} /><span>{label}</span>{keys && <kbd>{keys}</kbd>}
                </button>;
              })}
            </section> : null)}
            {search && !matches.length && <p>没有匹配的命令或案例</p>}
          </div>
          <footer><CircleHelp size={13} /> 方向键选择 <kbd>↵</kbd> 执行 <kbd>Esc</kbd> 关闭</footer>
        </div>
      </dialog>
    </div>
  );
}
