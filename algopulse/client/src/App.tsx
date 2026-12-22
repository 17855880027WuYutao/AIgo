import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, CodeXml, LayoutTemplate, FlaskConical, Moon, PanelLeft, Play, Settings2, Sun, X } from 'lucide-react';
import { analyzeRun, askSocraticTutor, fetchProblems, measureRun } from './services/api';
import type { Analysis, ChatMessage, JsonInput, LlmConfig, Problem, SubmittedCase } from './types';
import { CodeWorkspace } from './components/CodeWorkspace';
import { RunResults } from './components/RunResults';
import { LlmSettingsModal } from './components/LlmSettingsModal';
import { InputSettings, type Draft } from './components/InputSettings';
import { PracticeHistory } from './components/PracticeHistory';
import { EditingInsights } from './components/EditingInsights';
import { CanvasWorkspace, type CanvasPanel } from './components/CanvasWorkspace';
import { CanvasDocumentDialog, CanvasHome, CanvasMoveDialog } from './components/CanvasHome';
import { downloadCanvasFile, type CanvasFile } from './components/canvasFile';
import { canvasMarkupStorageKey, readMarkups } from './components/canvasMarkups';
import { createPresetLibrary, PRESET_LIBRARY_KEY } from './components/canvasPresets';
import { CanvasTutorialWelcome } from './components/CanvasTutorialGuide';
import { createCanvasTutorial, hasTutorialConnection, TUTORIAL_ROOT, TUTORIAL_SEEN_KEY, TUTORIAL_SQUARE, TUTORIAL_SUMMARY,
  type TutorialSession, type TutorialStep } from './components/canvasTutorial';
import { BoardTutor, type ReviewComponent } from './components/BoardTutor';
import { EMPTY_BOARD, ROOT_COMPONENT, connectionParameter, executionOrder, targetParameters, withBindings,
  type CanvasDocument, type CanvasFolder, type CanvasLibraryPreferences, type FunctionBlock, type FunctionBoard, type PipelineStep } from './components/canvasBoard';
import { VisibleValue } from './components/VisibleValue';
import { summarizeEdits } from './editTracking';
import { record, runOptions, scriptInput } from './components/runPresentation';
import { HISTORY_KEY, HISTORY_LIMIT, previousFailure, recordAttempt, type Attempt } from './studyHistory';

type Mode = 'demo' | 'practice';
type Theme = 'light' | 'dark';
type Selection = { id: string; mode: Mode };
const CUSTOM = 'custom';
const STUDY_KEY = 'algopulse_study_v1';
const THEME_KEY = 'algopulse_theme';
const MODEL_KEY = 'algopulse_llm_config';
const BOARDS_KEY = 'algopulse_function_boards_v1';
const DOCUMENTS_KEY = 'algopulse_canvas_documents_v1';
const FOLDERS_KEY = 'algopulse_canvas_folders_v1';
const CANVAS_LIBRARY_KEY = 'algopulse_canvas_library_v1';
const EMPTY_CANVAS_LIBRARY: CanvasLibraryPreferences = { starred: [], order: [], trash: [] };
const ACTIVE_DOCUMENT_KEY = 'algopulse_canvas_active_document_v1';
const EMPTY_CANVAS_DRAFT: Draft = { code: '', input: '{}' };
const NO_ATTEMPTS: Attempt[] = [];
const DEFAULT_MODEL: LlmConfig = {
  provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat',
};
const CUSTOM_DRAFT: Draft = {
  code: 'def solve(values):\n    return sum(values)\n',
  input: '{ "values": [2, 3, 5] }',
};

function readStorage<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; }
  catch { return fallback; }
}

function saveStorage(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

function readStudy() {
  const raw = readStorage<{ problemId?: string; mode?: Mode; drafts?: Record<string, Draft> }>(STUDY_KEY, {});
  return {
    selection: {
      id: typeof raw.problemId === 'string' ? raw.problemId : '',
      mode: raw.mode === 'practice' ? 'practice' : 'demo',
    } satisfies Selection,
    drafts: Object.fromEntries(Object.entries(raw.drafts ?? {}).filter(
      ([, draft]) => typeof draft?.code === 'string' && typeof draft?.input === 'string',
    )),
  };
}

export function App({ canvas = false, openTutorial = false, initialCanvasHome = false }: {
  canvas?: boolean; openTutorial?: boolean; initialCanvasHome?: boolean;
}) {
  const [startup] = useState(() => {
    const study = readStudy();
    const documents = canvas ? readStorage<CanvasDocument[]>(DOCUMENTS_KEY, []) : [];
    const folders = canvas ? readStorage<CanvasFolder[]>(FOLDERS_KEY, []) : [];
    const boards = canvas ? readStorage<Record<string, FunctionBoard>>(BOARDS_KEY, {}) : {};
    const seed = canvas && !readStorage(PRESET_LIBRARY_KEY, false) ? createPresetLibrary() : undefined;
    if (!seed) return { study, documents, folders, boards, seed };
    // Keep existing documents and reuse empty slots when upgrading an existing library.
    const folderIds = new Map(seed.folders.map((folder) => {
      const existing = folders.find((item) => item.name.replace(/\s/g, '') === folder.name.replace(/\s/g, ''));
      return [folder.id, existing?.id ?? folder.id];
    }));
    const newFolders = seed.folders.filter((folder) => folderIds.get(folder.id) === folder.id && !folders.some((item) => item.id === folder.id));
    const used = new Set<string>();
    const installed = seed.documents.map((document) => {
      const folderId = document.folderId ? folderIds.get(document.folderId) : undefined;
      const empty = documents.find((item) => !used.has(item.id) && item.folderId === folderId
        && (folderId || /^画布\s*6$/.test(item.name))
        && !(study.drafts[item.id]?.code.trim() || boards[`${item.id}:custom`]?.blocks.length)
        && (() => {
          const marks = readMarkups(canvasMarkupStorageKey(`${item.id}:custom`));
          return !marks.notes.length && !marks.strokes.length;
        })());
      const id = empty?.id ?? document.id;
      used.add(id);
      study.drafts[id] = seed.drafts[document.id];
      boards[`${id}:custom`] = seed.boards[`${document.id}:custom`];
      if (id !== document.id) seed.markups[`${id}:custom`] = seed.markups[`${document.id}:custom`];
      return { ...document, id, folderId };
    });
    const legacyDraft = study.drafts[study.selection.id];
    const legacyBoard = boards[study.selection.id === CUSTOM ? `${CUSTOM}:custom` : `${study.selection.id}:${study.selection.mode}`];
    if (!legacyDraft?.code.trim() && !legacyBoard?.blocks.length && !study.drafts[CUSTOM]?.code.trim()) {
      study.selection = { id: CUSTOM, mode: 'practice' };
      study.drafts[CUSTOM] = EMPTY_CANVAS_DRAFT;
    }
    return { study, documents: [...documents.filter((item) => !used.has(item.id)), ...installed],
      folders: [...folders, ...newFolders], boards, seed };
  });
  const firstStudy = startup.study;
  const [selection, setSelection] = useState(firstStudy.selection);
  const [drafts, setDrafts] = useState(firstStudy.drafts);
  const [demoDrafts, setDemoDrafts] = useState<Record<string, Draft>>({});
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = readStorage<string>(THEME_KEY, '');
    if (saved === 'light' || saved === 'dark') return saved;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [sidebarOpen, setSidebarOpen] = useState(() => matchMedia('(min-width: 1050px)').matches);
  const [problemBankOpen, setProblemBankOpen] = useState(true);
  const [canvasPanel, setCanvasPanel] = useState<CanvasPanel | null>(null);
  const [canvasHome, setCanvasHome] = useState(initialCanvasHome && !openTutorial);
  const [documentDialog, setDocumentDialog] = useState<{ document?: CanvasDocument }>();
  const [folderId, setFolderId] = useState(() => new URLSearchParams(window.location.search).get('folder') ?? undefined);
  const [folderDialog, setFolderDialog] = useState<{ folder?: CanvasFolder }>();
  const [movingDocument, setMovingDocument] = useState<CanvasDocument>();
  const [tutorial, setTutorial] = useState<TutorialSession>();
  const [tutorialWelcome, setTutorialWelcome] = useState<'first' | 'help' | null>(() =>
    !canvas ? null : openTutorial ? 'help' : !readStorage(TUTORIAL_SEEN_KEY, false) ? 'first' : null);
  const beforeTutorial = useRef<{ componentId: string; panel: CanvasPanel | null }>();
  const [boards, setBoards] = useState(startup.boards);
  const [canvasDocuments, setCanvasDocuments] = useState(startup.documents);
  const [canvasFolders, setCanvasFolders] = useState(startup.folders);
  const [canvasLibrary, setCanvasLibrary] = useState(() => canvas ? readStorage(CANVAS_LIBRARY_KEY, EMPTY_CANVAS_LIBRARY) : EMPTY_CANVAS_LIBRARY);
  const [activeDocumentId, setActiveDocumentId] = useState(() => canvas ? readStorage<string | null>(ACTIVE_DOCUMENT_KEY, null) : null);
  const [componentId, setComponentId] = useState(ROOT_COMPONENT);
  const [pipeline, setPipeline] = useState<PipelineStep[] | null>(null);
  const [pipelineTrace, setPipelineTrace] = useState(false);
  const [runningNode, setRunningNode] = useState<string>();
  const [inputsOpen, setInputsOpen] = useState(false);
  const [functionInput, setFunctionInput] = useState<string>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [model, setModel] = useState(() => ({ ...DEFAULT_MODEL, ...readStorage<Partial<LlmConfig>>(MODEL_KEY, {}) }));
  const [problems, setProblems] = useState<Problem[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [history, setHistory] = useState(() => readStorage<Record<string, Attempt[]>>(HISTORY_KEY, {}));
  const [historyStored, setHistoryStored] = useState(true);
  const [activeAttempt, setActiveAttempt] = useState<number | null>(null);

  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const [hintError, setHintError] = useState('');
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [view, setView] = useState<'report' | 'trace'>('report');
  const [showFailure, setShowFailure] = useState(false);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [transferRequest, setTransferRequest] = useState(0);
  const sidebarToggle = useRef<HTMLButtonElement | null>(null);
  const sidebarSlot = useRef<HTMLDivElement | null>(null);
  const request = useRef<AbortController | null>(null);
  const themeTransition = useRef<ViewTransition | null>(null);
  const messageId = useRef(0);

  const libraryDocuments = canvasDocuments.filter(({ id, folderId }) =>
    !canvasLibrary.trash.includes(`canvas:${id}`) && !canvasLibrary.trash.includes(`folder:${folderId}`));
  const activeDocument = libraryDocuments.find(({ id }) => id === activeDocumentId);
  const legacyCustom = selection.id === CUSTOM;
  const legacyProblem = legacyCustom ? undefined : problems.find((p) => p.id === selection.id) ?? problems[0];
  const legacyKey = legacyCustom ? `${CUSTOM}:custom` : `${legacyProblem?.id ?? 'loading'}:${selection.mode}`;
  const legacyBoard = boards[legacyKey] ?? EMPTY_BOARD;
  const rootCustom = Boolean(tutorial || activeDocument) || legacyCustom;
  const rootProblem = rootCustom ? undefined : legacyProblem;
  const rootId = tutorial ? TUTORIAL_ROOT : activeDocument?.id ?? (rootCustom ? CUSTOM : rootProblem?.id);
  const rootPersistent = rootCustom || selection.mode === 'practice';
  const rootMode = rootCustom ? 'custom' : selection.mode;
  const boardKey = `${rootId ?? 'loading'}:${rootMode}`;
  const board = tutorial?.board ?? boards[boardKey] ?? EMPTY_BOARD;
  const rootTitle = tutorial ? '偶数平方练习' : activeDocument?.name ?? board.title ?? (rootCustom ? '自定义函数' : rootProblem?.title);
  const activeBlock = canvas ? board.blocks.find((block) => block.id === componentId) : undefined;
  const custom = Boolean(activeBlock) || rootCustom;
  const problem = activeBlock ? undefined : rootProblem;
  const id = activeBlock?.id ?? rootId;
  const runtimeId = custom ? CUSTOM : rootId;
  const persistent = Boolean(activeBlock) || rootPersistent;
  const attempts = persistent && id ? (tutorial?.history ?? history)[id] ?? NO_ATTEMPTS : NO_ATTEMPTS;
  const latestAttempt = attempts[attempts.length - 1];
  const title = activeBlock?.name ?? board.rootName ?? rootTitle;
  const legacyDraft: Draft | undefined = legacyCustom ? drafts[CUSTOM] ?? CUSTOM_DRAFT : legacyProblem
    ? (selection.mode === 'practice' ? drafts[legacyProblem.id] : demoDrafts[legacyProblem.id]) ?? {
      code: selection.mode === 'practice' ? legacyProblem.starter_code : legacyProblem.buggy_preset_code,
      input: JSON.stringify(legacyProblem.default_input),
    }
    : undefined;
  const rootDraft = tutorial ? tutorial.draft : activeDocument ? drafts[activeDocument.id] ?? EMPTY_CANVAS_DRAFT : legacyDraft;
  const draft = activeBlock?.draft ?? rootDraft;
  const rootEntry = rootProblem?.function_name ?? rootDraft?.entryPoint;
  const rootFrameName = board.rootName ?? `${rootEntry ?? 'main'}.py`;
  const parameters = useMemo(() => Object.fromEntries([
    [ROOT_COMPONENT, rootDraft ? targetParameters(rootDraft.code, rootEntry) : []],
    ...board.blocks.map((block) => [block.id, targetParameters(block.draft.code, block.draft.entryPoint)]),
  ]) as Record<string, string[]>, [board.blocks, rootDraft?.code, rootEntry]);
  const resolvedLinks = board.links.map((link) => {
    if (link.parameter) return link;
    const target = link.to === ROOT_COMPONENT ? rootDraft : board.blocks.find((block) => block.id === link.to)?.draft;
    return { ...link, parameter: target && connectionParameter(link, target, parameters[link.to] ?? []) };
  });
  const trace = (showFailure ? analysis?.failure_trace : analysis?.trace) ?? null;
  const sample = custom ? problems.find((item) => item.id === analysis?.report.problem_id) : undefined;
  const suggestedSample = custom ? problems.find((item) => item.id === analysis?.report.diagnosis?.sample_problem_id) : undefined;
  const canCheckTransfer = persistent && Boolean(analysis?.report.transfer && (sample || problem || draft?.referenceCode));
  const editSummary = useMemo(() => summarizeEdits(draft?.code ?? '', draft?.editing), [draft?.code, draft?.editing]);

  useEffect(() => {
    const controller = new AbortController();
    fetchProblems(controller.signal)
      .then(setProblems)
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [retry]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    setStorageAvailable(saveStorage(STUDY_KEY, { problemId: selection.id, mode: selection.mode, drafts }));
  }, [selection, drafts]);
  useEffect(() => { setHistoryStored(saveStorage(HISTORY_KEY, history)); }, [history]);
  useEffect(() => { if (canvas) saveStorage(BOARDS_KEY, boards); }, [boards, canvas]);
  useEffect(() => {
    if (!canvas) return;
    saveStorage(DOCUMENTS_KEY, canvasDocuments);
    saveStorage(ACTIVE_DOCUMENT_KEY, activeDocumentId);
  }, [canvas, canvasDocuments, activeDocumentId]);
  useEffect(() => { if (canvas) saveStorage(FOLDERS_KEY, canvasFolders); }, [canvas, canvasFolders]);
  useEffect(() => { if (canvas) saveStorage(CANVAS_LIBRARY_KEY, canvasLibrary); }, [canvas, canvasLibrary]);
  useEffect(() => {
    if (!startup.seed || readStorage(PRESET_LIBRARY_KEY, false)) return;
    for (const [scope, markups] of Object.entries(startup.seed.markups)) {
      const key = canvasMarkupStorageKey(scope);
      const existing = readMarkups(key);
      if (!existing.notes.length && !existing.strokes.length) saveStorage(key, markups);
    }
    saveStorage(PRESET_LIBRARY_KEY, true);
  }, [startup]);
  useEffect(() => {
    if (tutorialWelcome === 'first') saveStorage(TUTORIAL_SEEN_KEY, true);
  }, [tutorialWelcome]);
  useEffect(() => {
    if (!canvas) return;
    function syncView() {
      const params = new URLSearchParams(window.location.search);
      setCanvasHome(params.get('view') === 'home');
      setFolderId(params.get('folder') ?? undefined);
    }
    window.addEventListener('popstate', syncView);
    return () => window.removeEventListener('popstate', syncView);
  }, [canvas]);
  useEffect(() => {
    saveStorage(THEME_KEY, theme);
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  function resetRun() {
    request.current?.abort();
    setPipeline(null);
    setPipelineTrace(false);
    setRunningNode(undefined);
    setAnalysis(null);
    setActiveAttempt(null);
    setError('');
    setHintError('');
    setRunning(false);
    setAsking(false);
    setChat([]);
    setShowFailure(false);
    setPlaying(false);
    setTransferRequest(0);
    setStep(0);
    setView('report');
  }

  function closeTutorialWelcome() {
    if (tutorialWelcome === 'first' || openTutorial) saveStorage(TUTORIAL_SEEN_KEY, true);
    const url = new URL(window.location.href);
    if (url.searchParams.has('tutorial')) {
      url.searchParams.delete('tutorial');
      window.history.replaceState(window.history.state, '', url);
    }
    setTutorialWelcome(null);
  }

  function startTutorial() {
    if (!tutorial) beforeTutorial.current = { componentId, panel: canvasPanel };
    saveStorage(TUTORIAL_SEEN_KEY, true);
    closeTutorialWelcome();
    resetRun();
    setComponentId(ROOT_COMPONENT);
    setCanvasPanel(null);
    changeCanvasView(false);
    setTutorial(createCanvasTutorial());
  }

  function exitTutorial() {
    resetRun();
    setInputsOpen(false);
    setFunctionInput(undefined);
    setComponentId(beforeTutorial.current?.componentId ?? ROOT_COMPONENT);
    setCanvasPanel(beforeTutorial.current?.panel ?? null);
    beforeTutorial.current = undefined;
    setTutorial(undefined);
  }

  function advanceTutorial(from: TutorialStep, to: TutorialStep) {
    if (!tutorial || tutorial.step !== from) return;
    setTutorial((previous) => previous?.id === tutorial.id && previous.step === from ? { ...previous, step: to } : previous);
  }

  function saveDraft(next: Draft) {
    if (activeBlock) {
      updateBlock(activeBlock.id, (block) => ({ ...block, draft: next }));
      return;
    }
    if (tutorial) {
      setTutorial((current) => current && { ...current, draft: next });
      return;
    }
    if (!id) return;
    const update = persistent ? setDrafts : setDemoDrafts;
    update((prev) => ({ ...prev, [id]: next }));
  }

  function updateBoard(update: (current: FunctionBoard) => FunctionBoard) {
    if (tutorial) {
      setTutorial((current) => {
        if (!current) return current;
        const board = update(current.board);
        return { ...current, board, step: current.step === 'connect' && hasTutorialConnection(board) ? 'run' : current.step };
      });
      return;
    }
    setBoards((previous) => ({ ...previous, [boardKey]: update(previous[boardKey] ?? EMPTY_BOARD) }));
  }

  function updateBlock(blockId: string, update: (block: FunctionBlock) => FunctionBlock) {
    updateBoard((current) => ({ ...current, blocks: current.blocks.map((block) => block.id === blockId ? update(block) : block) }));
  }

  function selectComponent(next: string) {
    if (next === componentId) return;
    resetRun();
    setComponentId(next);
  }

  function changeDraft(next: Draft) {
    resetRun();
    saveDraft(next);
  }

  function updateHistory(update: (previous: Record<string, Attempt[]>) => Record<string, Attempt[]>) {
    if (tutorial) setTutorial((current) => current && { ...current, history: update(current.history) });
    else setHistory(update);
  }

  function updateAttempt(number: number | null, update: (attempt: Attempt) => Attempt) {
    if (!id || !persistent || number === null) return;
    updateHistory((previous) => ({
      ...previous, [id]: (previous[id] ?? []).map((attempt) => attempt.number === number ? update(attempt) : attempt),
    }));
  }

  function markTraceViewed(failure: boolean) {
    if (!latestAttempt?.watched || (failure && !latestAttempt.inspectedFailure)) {
      updateAttempt(activeAttempt, (attempt) => ({ ...attempt, watched: true, inspectedFailure: failure || attempt.inspectedFailure }));
    }
  }

  function navigate(next: Selection) {
    if (tutorial) exitTutorial();
    if (next.id !== selection.id || next.mode !== selection.mode) resetRun();
    if (canvas) {
      if (tutorial) setComponentId(ROOT_COMPONENT);
      else selectComponent(ROOT_COMPONENT);
      setCanvasPanel(null);
    }
    if (canvas) setActiveDocumentId(null);
    setSelection(next);
    if (!matchMedia('(min-width: 1050px)').matches) closeSidebar();
  }

  function switchCanvasDocument(next: string | null) {
    if (next === activeDocumentId && !tutorial) return;
    if (tutorial) exitTutorial();
    resetRun();
    setComponentId(ROOT_COMPONENT);
    setCanvasPanel(null);
    setActiveDocumentId(next);
    if (next) {
      const openedAt = Date.now();
      setCanvasDocuments((previous) => previous.map((document) => document.id === next ? { ...document, openedAt } : document));
    }
  }

  function createCanvasDocument(name: string) {
    const id = `canvas-${crypto.randomUUID()}`;
    const destination = canvasHome ? folderId : activeDocument?.folderId;
    const parent = canvasFolders.find(({ id }) => id === destination && !canvasLibrary.trash.includes(`folder:${id}`));
    setCanvasDocuments((previous) => [...previous, { id, name, openedAt: Date.now(), folderId: parent?.id }]);
    if (canvasHome) openFromHome(id);
    else switchCanvasDocument(id);
  }

  function moveCanvasDocument(id: string, folderId?: string) {
    setCanvasDocuments((previous) => previous.map((item) => item.id === id ? { ...item, folderId } : item));
  }

  function renameCanvasDocument(id: string, name: string) {
    setCanvasDocuments((previous) => previous.map((item) => item.id === id ? { ...item, name } : item));
  }

  function renameCanvasTitle(name: string) {
    if (activeDocument) renameCanvasDocument(activeDocument.id, name);
    else updateBoard((current) => ({ ...current, title: name }));
  }

  function exportCanvas(id: string | null) {
    if (id === null) {
      if (!legacyDraft) throw new Error('请等题库加载后再导出原有画布。');
      downloadCanvasFile({
        name: legacyBoard.title ?? legacyProblem?.title ?? '自定义函数', board: legacyBoard,
        draft: { ...legacyDraft, entryPoint: legacyProblem?.function_name ?? legacyDraft.entryPoint },
        markups: readMarkups(canvasMarkupStorageKey(legacyKey)),
      });
      return;
    }
    const item = canvasDocuments.find((document) => document.id === id);
    if (!item) throw new Error('找不到这张画布。');
    const scope = `${id}:custom`;
    downloadCanvasFile({ name: item.name, board: boards[scope] ?? EMPTY_BOARD, draft: drafts[id] ?? EMPTY_CANVAS_DRAFT,
      markups: readMarkups(canvasMarkupStorageKey(scope)) });
  }

  function importCanvas(file: CanvasFile) {
    const id = `canvas-${crypto.randomUUID()}`;
    const scope = `${id}:custom`;
    let name = file.name;
    const names = new Set(canvasDocuments.map((item) => item.name));
    for (let suffix = 2; names.has(name); suffix++) name = `${file.name.slice(0, 34)} (${suffix})`;
    const folder = canvasFolders.find(({ id }) => id === folderId && !canvasLibrary.trash.includes(`folder:${id}`));
    const nextDrafts = { ...drafts, [id]: file.draft };
    const nextBoards = { ...boards, [scope]: file.board };
    const nextDocuments = [...canvasDocuments, { id, name, openedAt: Date.now(), folderId: folder?.id }];
    const updates: [string, unknown][] = [
      [canvasMarkupStorageKey(scope), file.markups], [STUDY_KEY, { problemId: selection.id, mode: selection.mode, drafts: nextDrafts }],
      [BOARDS_KEY, nextBoards], [DOCUMENTS_KEY, nextDocuments],
    ];
    const applied: [string, string | null][] = [];
    try {
      for (const [key, value] of updates) {
        const previous = localStorage.getItem(key);
        localStorage.setItem(key, JSON.stringify(value));
        applied.push([key, previous]);
      }
    } catch {
      for (const [key, previous] of applied.reverse()) {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      }
      throw new Error('浏览器无法保存这份画布，请检查可用存储空间后再导入。');
    }
    setDrafts(nextDrafts);
    setBoards(nextBoards);
    setCanvasDocuments(nextDocuments);
    return name;
  }

  function toggleTheme() {
    setTheme((value) => value === 'light' ? 'dark' : 'light');
  }

  function changeCanvasTheme(anchor?: HTMLElement | null) {
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      toggleTheme();
      return;
    }
    const button = anchor?.getBoundingClientRect();
    const x = button ? button.x + button.width / 2 : window.innerWidth;
    const y = button ? button.y + button.height / 2 : 0;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const root = document.documentElement;
    themeTransition.current?.skipTransition();
    root.dataset.canvasThemeMotion = 'true';
    const motion = document.startViewTransition(() => flushSync(toggleTheme));
    themeTransition.current = motion;
    void motion.ready.then(() => {
      root.animate([
        { clipPath: `circle(0 at ${x}px ${y}px)` },
        { clipPath: `circle(${radius}px at ${x}px ${y}px)` },
      ], { duration: 390, easing: 'cubic-bezier(.3, .65, .25, 1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(() => {});
    void motion.finished.finally(() => {
      if (themeTransition.current === motion) {
        delete root.dataset.canvasThemeMotion;
        themeTransition.current = null;
      }
    }).catch(() => {});
  }

  function changeCanvasView(home: boolean, folder?: string) {
    const url = new URL(window.location.href);
    if (home) url.searchParams.set('view', 'home');
    else url.searchParams.delete('view');
    if (home && folder) url.searchParams.set('folder', folder);
    else url.searchParams.delete('folder');
    if (url.href !== window.location.href) window.history.pushState(null, '', url);
    setCanvasHome(home);
    setFolderId(home ? folder : undefined);
  }

  function openHome() {
    if (tutorial) exitTutorial();
    setTutorialWelcome(null);
    changeCanvasView(true, activeDocument?.folderId);
  }

  function openFromHome(document: string | null) {
    switchCanvasDocument(document);
    changeCanvasView(false);
    if (!readStorage(TUTORIAL_SEEN_KEY, false)) setTutorialWelcome('first');
  }

  function closeSidebar() {
    if (sidebarSlot.current?.contains(document.activeElement)) sidebarToggle.current?.focus();
    setSidebarOpen(false);
  }

  useEffect(() => {
    if (!sidebarOpen) return;
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')
        && !matchMedia('(min-width: 1050px)').matches) {
        if (sidebarSlot.current?.contains(document.activeElement)) sidebarToggle.current?.focus();
        setSidebarOpen(false);
      }
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [sidebarOpen]);

  async function run(submitted = draft, showNextTransfer = false, inputOverride?: JsonInput) {
    if (!submitted || !id || !runtimeId || running) return;
    if (canvas) setCanvasPanel('results');
    let input: JsonInput;
    let tests: SubmittedCase[];
    try {
      input = inputOverride ?? JSON.parse(submitted.input);
      tests = JSON.parse(submitted.tests?.trim() || '[]');
    } catch {
      setError('输入或用例的 JSON 格式有误，请在「输入与用例」中检查。');
      return;
    }
    resetRun();
    setRunning(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const sampleEntry = problems.find((item) => item.id === submitted.sampleProblemId)?.function_name;
      const result = await analyzeRun({
        code: submitted.code, problemId: runtimeId, input, tests, entryPoint: submitted.entryPoint ?? '',
        referenceCode: custom ? submitted.referenceCode : undefined,
        reviewInput: !persistent ? undefined : problem ? previousFailure(attempts) : sampleEntry
          ? previousFailure(attempts.filter((attempt) => attempt.entryPoint === sampleEntry)) : undefined,
        sampleProblemId: custom ? submitted.sampleProblemId : undefined,
        previousTransferInputs: attempts.flatMap((attempt) => attempt.transfer && attempt.entryPoint === latestAttempt?.entryPoint
          ? [attempt.transfer.input] : []),
      }, controller.signal);
      if (controller.signal.aborted) return;
      setAnalysis(result);
      if (tutorial && componentId === TUTORIAL_SQUARE && result.report.total_count > 0) {
        const passed = result.trace.ok && result.report.passed_count === result.report.total_count;
        if (tutorial.step === 'inspect') advanceTutorial('inspect', passed ? 'verify'
          : (result.trace.steps.length || result.failure_trace?.steps.length) ? 'trace' : 'fix');
        else if (passed) advanceTutorial('fix', 'verify');
      }
      if (showNextTransfer && result.report.transfer) setTransferRequest(1);
      if (persistent) {
        const number = (latestAttempt?.number ?? 0) + 1;
        const next = recordAttempt(number, submitted.code, result.report, summarizeEdits(submitted.code, submitted.editing),
          result.entry_point ?? problem?.function_name);
        updateHistory((previous) => ({ ...previous, [id]: [...(previous[id] ?? []), next].slice(-HISTORY_LIMIT) }));
        setActiveAttempt(number);
      }
      if (persistent && (result.report.total_count > 0 || submitted.sampleProblemId)) {
        saveDraft({ ...submitted,
          sampleProblemId: custom && result.report.problem_id === submitted.sampleProblemId ? submitted.sampleProblemId : undefined,
          result: result.report.total_count ? { passed: result.report.passed_count, total: result.report.total_count } : undefined,
        });
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof TypeError ? '暂时无法连接运行服务，请稍后重试。' : (cause as Error).message);
      }
    } finally {
      if (!controller.signal.aborted) setRunning(false);
    }
  }

  async function runPipeline() {
    const order = executionOrder(resolvedLinks, componentId);
    if (running || order.length < 2) return;
    resetRun();
    setPipeline([]);
    setCanvasPanel('results');
    setRunning(true);
    const controller = new AbortController();
    request.current = controller;
    const completed = new Map<string, PipelineStep>();
    function publish(stage: PipelineStep) {
      completed.set(stage.id, stage);
      setPipeline((previous) => [...(previous ?? []), stage]);
    }
    try {
      for (const blockId of order) {
        const block = board.blocks.find((item) => item.id === blockId);
        const name = block?.name ?? board.rootName ?? rootTitle ?? '函数';
        const inputLinks = resolvedLinks.filter((edge) => edge.to === blockId);
        const unavailable = inputLinks.map((edge) => completed.get(edge.from)).find((upstream) => upstream?.error);
        if (unavailable) {
          publish({ id: blockId, name, skipped: true, error: `「${unavailable.name}」未提供返回值` });
          continue;
        }
        setRunningNode(blockId);
        try {
          const source = block?.draft ?? (blockId === ROOT_COMPONENT ? rootDraft : undefined);
          const problemId = block || rootCustom ? CUSTOM : rootId;
          if (!source || !problemId) throw new Error('找不到这个构件。');
          const input = JSON.parse(source.input) as JsonInput;
          const scriptConnectionError = '这张卡片是 Python 脚本。请单独运行；如果要传值，请把相应逻辑放在函数中并用 return 返回。';
          if (scriptInput(input)) throw new Error(scriptConnectionError);
          if (!input || typeof input !== 'object') throw new Error('连线运行需要有效的 JSON 参数。');
          const bindings = Object.fromEntries(inputLinks.map(({ from, parameter }) => {
            if (!parameter || !parameters[blockId]?.includes(parameter)) {
              throw new Error(parameter ? `参数「${parameter}」已不存在，请重新连线。` : '请为旧连线重新选择参数。');
            }
            return [parameter, completed.get(from)?.value];
          }));
          const payload = withBindings(input, bindings, problemId === CUSTOM);
          const next = await analyzeRun({ code: source.code, problemId, input: payload, tests: [],
            entryPoint: source.entryPoint ?? '' }, controller.signal);
          if (controller.signal.aborted) return;
          if (scriptInput(next.trace.input)) {
            publish({ id: blockId, name, error: scriptConnectionError, analysis: next });
            continue;
          }
          if (!next.trace.ok || next.trace.return_value === undefined) {
            publish({ id: blockId, name, error: next.trace.error || '这一步没有可传递的函数返回值。', analysis: next });
            continue;
          }
          const value = runOptions(next.trace.input)?.capture ? record(next.trace.return_value)?.return_value : next.trace.return_value;
          publish({ id: blockId, name, value, analysis: next });
        } catch (cause) {
          if (controller.signal.aborted) return;
          publish({ id: blockId, name, error: cause instanceof Error ? cause.message : '步骤运行失败。' });
        }
      }
      if (tutorial && hasTutorialConnection(board) && ![...completed.values()].some(({ error }) => error)) {
        const summary = record(completed.get(TUTORIAL_SUMMARY)?.value);
        if (typeof summary?.['合计'] === 'number') {
          advanceTutorial('run', 'inspect');
          if (summary['合计'] === 56 && summary['数量'] === 3 && JSON.stringify(summary['平方结果']) === '[4,16,36]') {
            advanceTutorial('verify', 'assistant');
          }
        }
      }
    } finally {
      if (!controller.signal.aborted) { setRunning(false); setRunningNode(undefined); }
    }
  }

  function provideInput(line: string) {
    const input = analysis?.trace.input;
    if (!draft || !input || analysis?.trace.error_type !== 'INPUT_REQUIRED' || running) return;
    const options = runOptions(input);
    const previous = typeof options?.stdin === 'string' ? options.stdin.replace(/\r\n?/g, '\n') : '';
    const stdin = previous + (previous && !previous.endsWith('\n') ? '\n' : '') + line + '\n';
    if (Array.from(stdin).length > 16_000) {
      setError('输入超过 16,000 个字符，请在「输入与用例」中缩短后重试。');
      return;
    }
    void run(draft, false, { $run: { ...(options ?? { mode: 'function', args: input }), stdin } });
  }

  async function ask(userMessage = '') {
    if (!analysis?.report.diagnosis || !draft || asking) return;
    const controller = new AbortController();
    request.current = controller;
    setAsking(true);
    setHintError('');
    const conversation: ChatMessage[] = userMessage
      ? [...chat, { id: String(++messageId.current), role: 'user', content: userMessage }]
      : chat;
    setChat(conversation);
    const current = trace?.steps[step];
    const diagnosis = analysis.report.diagnosis;
    try {
      const message = await askSocraticTutor({
        problem: { title: sample?.title ?? title, function_name: analysis.entry_point ?? problem?.function_name },
        code: draft.code,
        diagnosis,
        counterexample: analysis.report.minimal_counterexample,
        hintLevel: Math.min(3, 1 + chat.filter((item) => item.role === 'assistant').length),
        userMessage,
        chatHistory: chat.map(({ role, content }) => ({ role, content })),
        observation: current && {
          line: current.line,
          source: draft.code.split('\n')[current.line - 1]?.trim() ?? '',
          variables: current.locals,
        },
        llmConfig: model,
      }, controller.signal);
      if (!controller.signal.aborted) {
        setChat([...conversation, {
          id: String(++messageId.current), role: 'assistant', content: message.reply, mode: message.mode,
        }]);
        updateAttempt(activeAttempt, (attempt) => ({
          ...attempt, hints: [...new Set([...(attempt.hints ?? []), message.reply.slice(0, 600)])].slice(-3),
        }));
      }
    } catch {
      if (!controller.signal.aborted) setHintError('提示暂时不可用，请重试。');
    } finally {
      if (!controller.signal.aborted) setAsking(false);
    }
  }

  const editor = rootDraft ? (
    <CodeWorkspace key={rootId + selection.mode} code={rootDraft.code} fitContent={canvas}
      trackEdits={rootPersistent} savedEdits={rootDraft.editing}
      onChangeCode={(code, editing) => {
        if (rootDraft.code === code || !rootId) return;
        if (!activeBlock) resetRun();
        if (tutorial) {
          setTutorial((current) => current && { ...current, draft: { ...current.draft, code, editing } });
          return;
        }
        const update = rootPersistent ? setDrafts : setDemoDrafts;
        update((previous) => ({ ...previous, [rootId]: { ...rootDraft, code, editing } }));
      }}
      activeLine={!activeBlock && view === 'trace' && (!canvas || canvasPanel === 'results') ? trace?.steps[step]?.line ?? null : null}
      suspectLine={activeBlock ? null : analysis?.report.diagnosis?.suspect_line ?? null} theme={theme} />
  ) : null;
  const results = draft ? (
    <RunResults
      analysis={analysis} trace={trace} view={view} onView={(next) => {
        if (next === 'trace') markTraceViewed(showFailure);
        setPlaying(false);
        setView(next);
      }}
      showingFailure={showFailure}
      onSelectTrace={(failure, index = 0, autoplay = false) => {
        markTraceViewed(failure);
        setShowFailure(failure);
        setStep(index);
        setPlaying(autoplay);
        setView('trace');
        if (componentId === TUTORIAL_SQUARE && index > 0) advanceTutorial('trace', 'fix');
      }}
      step={step} onStep={(index) => {
        setStep(index);
        if (componentId === TUTORIAL_SQUARE && index > 0) advanceTutorial('trace', 'fix');
      }} playing={playing} onPlaying={setPlaying}
      resultError={error} running={running}
      chat={chat} asking={asking} hintError={hintError} onAsk={ask}
      onOpenInput={() => setInputsOpen(true)}
      onConfigureFunction={(name) => { setFunctionInput(name); setInputsOpen(true); }}
      sample={sample} suggestedSample={suggestedSample}
      onRunSample={(selected) => { void run({ ...draft, sampleProblemId: selected }); }}
      onProvideInput={analysis?.report.problem_id === CUSTOM ? provideInput : undefined}
      onMeasure={analysis && (analysis.trace.ok || analysis.report.test_results.some((test) => test.passed)) && !suggestedSample
        && !analysis.report.diagnosis?.uncalled_functions?.length ? (signal) => {
          const passing = analysis.report.test_results.filter((test) => test.passed).map((test) => test.input);
          const choices = analysis.trace.ok && analysis.trace.input ? [analysis.trace.input, ...passing] : passing;
          const inputs = [...new Map(choices.map((input) => [JSON.stringify(input), input])).values()];
          const size = (input: JsonInput) => Array.isArray(input) ? input.length
            : Number(input.n ?? (Array.isArray(input.nums) ? input.nums.length : Array.isArray(input.head) ? input.head.length
              : Array.isArray(input.root) ? input.root.filter((value) => value !== null).length : 0)) || 0;
          const ordered = inputs.sort((left, right) => size(left) - size(right));
          const selected = ordered.length <= 7 ? ordered : Array.from({ length: 7 }, (_, index) =>
            ordered[Math.round(index * (ordered.length - 1) / 6)]);
          return measureRun({ code: draft.code, problemId: analysis.report.problem_id ?? runtimeId ?? CUSTOM, inputs: selected,
            entryPoint: analysis.entry_point ?? draft.entryPoint ?? '' }, signal);
        } : undefined}
      pinnedStep={latestAttempt?.pinnedFrame?.step}
      onPinFailure={persistent && showFailure && latestAttempt?.failure?.id && trace?.steps[step]
        ? () => {
            const frame = trace.steps[step];
            const finding = analysis?.report.diagnosis;
            const verified = finding?.root_cause?.kind === 'reference_check' &&
              (finding.root_cause.line === frame.line || finding.root_cause.related_lines?.includes(frame.line));
            const corroborated = finding?.evidence?.step === frame.step || Boolean(verified) ||
              Boolean(finding?.execution_influences?.some((item) => item.step === frame.step));
            updateAttempt(activeAttempt, (attempt) => ({
              ...attempt, pinnedFrame: { line: frame.line, step: frame.step, corroborated },
            }));
          } : undefined}
      onTransferChecked={(note) => updateAttempt(activeAttempt, (attempt) => ({ ...attempt, transfer: attempt.transfer ?? note }))}
      transferRequest={transferRequest}
      onNextTransfer={() => { void run(draft, true); }}
      onCheckTransfer={canCheckTransfer ? async (exercise, signal) => {
        const result = await analyzeRun({
          code: draft.code, problemId: sample?.id ?? runtimeId ?? CUSTOM, input: exercise.input, tests: [],
          entryPoint: draft.entryPoint ?? '', referenceCode: custom && !sample ? draft.referenceCode : undefined,
        }, signal);
        const test = result.report.test_results.find((item) =>
          JSON.stringify(item.input) === JSON.stringify(exercise.input));
        if (!test) throw new Error('变式参考输出不可用');
        return { expected: test.expected, actual: test.actual, programPassed: test.passed, methodError: test.method_error };
      } : undefined}
    />
  ) : null;
  const insights = draft && (
    <EditingInsights key={id} theme={theme} attempts={attempts} expanded={canvas}
      edits={editSummary} code={draft.code} tracking={draft.editing}
      onHypothesis={(number, hypothesis) => updateAttempt(number, (attempt) => ({
        ...attempt, hypothesis, hypothesisFrame: attempt.pinnedFrame?.step, hypothesisRecordedAfter: latestAttempt?.number,
      }))}
      onTryNewInput={canCheckTransfer && !latestAttempt?.transfer ? () => {
        setPlaying(false);
        setView('report');
        setTransferRequest((value) => value + 1);
        if (canvas) setCanvasPanel('results');
        else if (!matchMedia('(min-width: 1050px)').matches) closeSidebar();
      } : undefined}
      onStartPractice={problem && !persistent ? () => navigate({ id: problem.id, mode: 'practice' }) : undefined} />
  );
  const historyPanel = persistent ? <PracticeHistory key={id} attempts={attempts} stored={historyStored} expanded={canvas} /> : null;
  const inspector = pipelineTrace ? <>
    <button type="button" className="quiet-button board-trace-back" onClick={() => {
      setPipelineTrace(false); setPlaying(false); setAnalysis(null); setView('report');
    }}>返回连线结果</button>
    {results}
  </> : pipeline ? <div className="board-pipeline" aria-label="连线运行结果">
    <h3>连线运行结果</h3>
    {running && <p role="status">正在依次运行…</p>}
    {pipeline.map(({ id: key, name, value, error, skipped, analysis: stepAnalysis }) => <section key={key}>
      <header><h4>{name}</h4>{Boolean(stepAnalysis?.trace.steps.length) && <button className="quiet-button" type="button"
        disabled={running} onClick={() => {
          setComponentId(key); setAnalysis(stepAnalysis ?? null); setStep(0); setPlaying(false);
          setPipelineTrace(true); setShowFailure(false); setView('trace');
        }}>查看轨迹</button>}</header>
      {skipped && <small>已跳过</small>}
      {error ? <p className="error-text">{error}</p> : <VisibleValue value={value} />}
    </section>)}
  </div> : results;
  const tutor = canvasPanel === 'tutor' && draft ? (() => {
    function describe(blockId: string): ReviewComponent | undefined {
      const block = board.blocks.find((item) => item.id === blockId);
      const source = block?.draft ?? (blockId === ROOT_COMPONENT ? rootDraft : undefined);
      if (!source) return undefined;
      const stage = pipeline?.find((entry) => entry.id === blockId);
      const observed = stage?.analysis ?? (blockId === componentId ? analysis : null);
      const evidence = stage?.error ?? observed?.trace.error ?? observed?.report.diagnosis?.diagnosis_summary;
      return { id: blockId, name: block?.name ?? board.rootName ?? rootTitle ?? '自定义函数', code: source.code,
        entry: block ? source.entryPoint : rootEntry, evidence: evidence?.slice(0, 400) };
    }
    const scope = executionOrder(resolvedLinks, componentId);
    const blocks = scope.map(describe).filter((block): block is ReviewComponent => Boolean(block));
    const current = describe(componentId);
    return <BoardTutor key={componentId} current={{ blocks: current ? [current] : [] }}
      group={blocks.length > 1 ? { blocks, links: resolvedLinks.filter((edge) => scope.includes(edge.from)) } : undefined}
      model={model} />;
  })() : null;

  return (
    <div className={canvas ? 'app-shell canvas-shell' : 'app-shell'} data-theme={theme} data-sidebar={sidebarOpen ? 'open' : 'closed'}>
      {canvas ? canvasHome ? <CanvasHome documents={canvasDocuments} folders={canvasFolders} folderId={folderId} boards={boards}
        drafts={drafts} preferences={canvasLibrary} onPreferences={setCanvasLibrary} onMoveDocument={moveCanvasDocument}
        legacy={legacyBoard} onExport={exportCanvas} onImport={importCanvas}
        theme={theme} onTheme={changeCanvasTheme}
        onOpen={openFromHome} onNew={() => setDocumentDialog({})} onRename={(document) => setDocumentDialog({ document })}
        onFolder={(folder) => changeCanvasView(true, folder)} onNewFolder={() => setFolderDialog({})}
        onRenameFolder={(folder) => setFolderDialog({ folder })} onMove={setMovingDocument}
        onHelp={() => setTutorialWelcome('help')}
      /> : <CanvasWorkspace
        title={rootTitle} description={rootProblem?.description} rootName={rootFrameName}
        onRenameTitle={rootCustom && !tutorial ? renameCanvasTitle : undefined}
        tutorial={tutorial} onExitTutorial={exitTutorial} onHelp={() => setTutorialWelcome('help')}
        onTutorialPan={() => advanceTutorial('pan', 'group')} onTutorialGroupMove={() => advanceTutorial('group', 'connect')}
        onTutorialContinue={() => {
          if (tutorial?.step === 'assistant') advanceTutorial('assistant', 'performance');
          else if (tutorial?.step === 'performance') advanceTutorial('performance', 'originality');
          else if (tutorial?.step === 'originality') advanceTutorial('originality', 'done');
        }}
        documents={libraryDocuments} documentId={activeDocument?.id ?? null}
        onSelectDocument={switchCanvasDocument} onNewCanvas={() => setDocumentDialog({})} onCanvasHome={openHome}
        problems={problems} activeId={rootId} mode={rootMode} theme={theme}
        running={running} runningNode={runningNode} loadError={loadError} canRun={Boolean(draft)}
        hasTrace={Boolean(analysis?.trace.steps.length || analysis?.failure_trace?.steps.length)}
        runStatus={analysis?.report.total_count ? analysis.report.passed_count + ' / ' + analysis.report.total_count : undefined}
        panel={canvasPanel} editor={editor} results={inspector} history={historyPanel} insights={insights} tutor={tutor}
        board={board} connections={resolvedLinks} parameters={parameters} selectedComponent={activeBlock?.id ?? ROOT_COMPONENT}
        onSelectComponent={selectComponent} onBoardChange={updateBoard} onRunChain={() => void runPipeline()}
        renderBlock={(block) => <CodeWorkspace code={block.draft.code} fitContent annotationOwner={block.id}
          trackEdits savedEdits={block.draft.editing}
          onChangeCode={(code, editing) => {
            if (code === block.draft.code) return;
            if (block.id === componentId) resetRun();
            updateBlock(block.id, (current) => ({ ...current, draft: { ...current.draft, code, editing } }));
          }}
          activeLine={block.id === componentId && view === 'trace' && canvasPanel === 'results' ? trace?.steps[step]?.line ?? null : null}
          suspectLine={block.id === componentId ? analysis?.report.diagnosis?.suspect_line ?? null : null} theme={theme} />}
        onPanel={(next) => { setCanvasPanel(next); if (next !== 'results') setPlaying(false); }}
        onSelect={(nextId) => navigate({ id: nextId, mode: selection.mode })}
        onCustom={() => navigate({ id: CUSTOM, mode: 'practice' })}
        onMode={(mode) => { if (rootId && !rootCustom) navigate({ id: rootId, mode }); }}
        onExample={(reference) => {
          if (!rootProblem || !rootDraft) return;
          selectComponent(ROOT_COMPONENT);
          resetRun();
          setDemoDrafts((previous) => ({ ...previous, [rootProblem.id]: { ...rootDraft,
            code: reference ? rootProblem.reference_code : rootProblem.buggy_preset_code } }));
          setCanvasPanel(null);
        }}
        onToggleTheme={changeCanvasTheme}
        onRun={() => void run()} onInputs={() => setInputsOpen(true)} onSettings={() => setSettingsOpen(true)}
        onAskAnnotation={(fragment, question, signal) => askSocraticTutor({
          problem: {}, code: fragment, userMessage: question, annotation: true,
          counterexample: null, chatHistory: [], hintLevel: 1, llmConfig: model,
        }, signal)}
        onTrace={() => {
          const failure = Boolean(analysis?.failure_trace?.steps.length);
          markTraceViewed(failure); setShowFailure(failure); setStep(0); setPlaying(true); setView('trace'); setCanvasPanel('results');
        }}
        onRetry={() => { setLoadError(false); setRetry(retry + 1); }}
      /> : <>
      <header className="topbar">
        <div className="brand">
          <button ref={sidebarToggle} className="icon-button sidebar-toggle" type="button" aria-label={sidebarOpen ? '收起侧栏' : '展开侧栏'}
            aria-expanded={sidebarOpen} aria-controls="workspace-sidebar" onClick={() => setSidebarOpen((value) => !value)}>
            <PanelLeft size={19} />
          </button>
          <div className="brand-mark"><CodeXml size={21} strokeWidth={2.2} /></div>
          <span>AlgoPulse <small>智脉</small></span>
        </div>
        <div className="workspace-header-tools">
        <a className="text-action" href="?workspace=canvas"><LayoutTemplate size={16} /> 画布版</a>
        <button className="theme-switch" type="button" role="switch" aria-label="深色主题"
          aria-checked={theme === 'dark'} onClick={toggleTheme}>
          <span className={theme === 'light' ? 'selected' : ''}><Sun size={16} /></span>
          <span className={theme === 'dark' ? 'selected' : ''}><Moon size={15} /></span>
        </button>
        </div>
      </header>

      <div className="workbench">
        <button className="sidebar-scrim" onClick={closeSidebar} aria-label="关闭侧栏" tabIndex={-1} />
        <div className="sidebar-slot" aria-hidden={!sidebarOpen} ref={(node) => {
          sidebarSlot.current = node;
          if (node) node.inert = !sidebarOpen;
        }}>
            <aside className="glass sidebar" id="workspace-sidebar">
              <div className="sidebar-head">
                <h2>工作区</h2>
                <button className="icon-button sidebar-close" onClick={closeSidebar} aria-label="收起侧栏"><X size={18} /></button>
              </div>
              <button className="nav-item custom-link" aria-current={custom ? 'page' : undefined}
                onClick={() => navigate({ id: CUSTOM, mode: 'practice' })}>
                <CodeXml size={17} /> 自定义函数
              </button>
              <details className="sidebar-group sidebar-fold problem-bank" open={problemBankOpen}
                onToggle={(event) => setProblemBankOpen(event.currentTarget.open)}>
                <summary className="nav-item">算法题库 <ChevronDown className="sidebar-chevron" size={14} aria-hidden="true" /></summary>
                <div className="problem-bank-content">
                  {problems.map((item) => (
                    <button className="nav-item" key={item.id} aria-current={!custom && id === item.id ? 'page' : undefined}
                      onClick={() => navigate({ id: item.id, mode: selection.mode })}>
                      <span>{item.title}</span>
                    </button>
                  ))}
                  {!problems.length && (
                    loadError ? <button className="text-action" onClick={() => { setLoadError(false); setRetry(retry + 1); }}>重新加载题库</button>
                      : <p className="muted">正在加载题库…</p>
                  )}
                </div>
              </details>
              {problem && draft && (
                <div className="sidebar-group">
                  <h3>题目模式</h3>
                  <div className="switch-group">
                    <button aria-pressed={!persistent} onClick={() => navigate({ id: problem.id, mode: 'demo' })}>演示</button>
                    <button aria-pressed={persistent} onClick={() => navigate({ id: problem.id, mode: 'practice' })}>练习</button>
                  </div>
                  {!persistent && (
                    <details className="examples">
                      <summary>演示代码</summary>
                      <button className="nav-item" onClick={() => changeDraft({ ...draft, code: problem.buggy_preset_code })}>载入典型错题</button>
                      <button className="nav-item" onClick={() => changeDraft({ ...draft, code: problem.reference_code })}>载入参考解法</button>
                    </details>
                  )}
                </div>
              )}
              {insights}
              <div className="sidebar-tools">
                <button className="nav-item" onClick={() => setInputsOpen(true)} disabled={!draft}><FlaskConical size={17} /> 输入与用例</button>
                <button className="nav-item" onClick={() => setSettingsOpen(true)}><Settings2 size={17} /> 伴学设置</button>
              </div>
            </aside>
        </div>

        <main className="workspace-content">
          {draft ? (
            <>
              <div className="workspace-title">
                <div>
                  <div className="workspace-context">{custom ? '自由调试' : persistent ? '独立练习' : '错题演示'}</div>
                  <h1>{title}</h1>
                  <p>{problem?.description ?? '输入参数后运行你的 Python 函数，查看返回值和每一步的变量。'}</p>
                </div>
                <button className="primary-button" type="button" onClick={() => run()} disabled={running}>
                  <Play size={16} fill="currentColor" /> {running ? '运行中…' : '运行代码'}
                </button>
              </div>
              <div className="workspace-grid">
                <div className="glass code-panel">
                  <div className="panel-header">
                    <h2><CodeXml size={16} /> Python</h2>
                    {!sidebarOpen && <button className="text-action" onClick={() => setInputsOpen(true)}>输入与用例</button>}
                  </div>
                  {editor}
                  <div className="panel-footer">
                    <span>{persistent ? storageAvailable ? '草稿保存在此浏览器' : '浏览器存储不可用' : '可编辑的示例'}</span>
                    {persistent && draft.result && <span>上次测试 {draft.result.passed} / {draft.result.total}</span>}
                  </div>
                </div>
                {results}
              </div>
              {historyPanel}
            </>
          ) : (
            <div className="glass empty-workspace">
              <h1>{loadError ? '题库暂时不可用' : '正在加载题库…'}</h1>
              {loadError && <button className="quiet-button" onClick={() => navigate({ id: CUSTOM, mode: 'practice' })}>打开自定义函数</button>}
            </div>
          )}
        </main>
      </div>
      </>}

      {inputsOpen && draft && (
        <InputSettings key={id} custom={custom} draft={draft} functionInput={functionInput}
          scriptHint={scriptInput(analysis?.trace.input)}
          onClose={() => { setInputsOpen(false); setFunctionInput(undefined); }}
          onSave={(next) => { changeDraft(next); setInputsOpen(false); setFunctionInput(undefined); }} />
      )}
      <LlmSettingsModal
        open={settingsOpen} tutorial={tutorial?.step === 'assistant'} onClose={() => setSettingsOpen(false)} config={model}
        onSave={(next) => { setModel(next); saveStorage(MODEL_KEY, next); }}
      />
      {documentDialog && <CanvasDocumentDialog document={documentDialog.document} initialName={`画布 ${canvasDocuments.length + 1}`}
        onClose={() => setDocumentDialog(undefined)} onSave={(name) => {
          if (documentDialog.document) {
            renameCanvasDocument(documentDialog.document.id, name);
          } else {
            createCanvasDocument(name);
          }
          setDocumentDialog(undefined);
        }} />}
      {folderDialog && <CanvasDocumentDialog document={folderDialog.folder} kind="文件夹" initialName={`文件夹 ${canvasFolders.length + 1}`}
        onClose={() => setFolderDialog(undefined)} onSave={(name) => {
          const folder = folderDialog.folder;
          if (folder) {
            setCanvasFolders((previous) => previous.map((item) => item.id === folder.id ? { ...item, name } : item));
          } else {
            const id = crypto.randomUUID();
            setCanvasFolders((previous) => [...previous, { id, name }]);
          }
          setFolderDialog(undefined);
        }} />}
      {movingDocument && <CanvasMoveDialog document={movingDocument}
        folders={canvasFolders.filter(({ id }) => !canvasLibrary.trash.includes(`folder:${id}`))} onClose={() => setMovingDocument(undefined)}
        onMove={(destination) => {
          moveCanvasDocument(movingDocument.id, destination);
          setMovingDocument(undefined);
        }} />}
      {tutorialWelcome && <CanvasTutorialWelcome first={tutorialWelcome === 'first'} active={Boolean(tutorial)}
        onStart={startTutorial} onClose={closeTutorialWelcome} />}
    </div>
  );
}

export default App;
