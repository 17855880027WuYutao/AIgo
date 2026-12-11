import { useCallback, useEffect, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react';
import { Activity, ArrowLeft, ArrowUpRight, CircleHelp, Download, FolderClosed, FolderInput, FolderPlus, LayoutGrid, Moon, MoreHorizontal,
  PanelLeft, Pencil, Plus, RotateCcw, Search, Star, Sun, Trash2, Upload, type LucideIcon } from 'lucide-react';
import { EMPTY_BOARD, ROOT_COMPONENT, type CanvasDocument, type CanvasFolder, type CanvasLibraryPreferences, type FunctionBoard } from './canvasBoard';
import { readCanvasFile, type CanvasFile } from './canvasFile';
import './canvasHome.css';

function BoardSketch({ board, code = '' }: { board: FunctionBoard; code?: string }) {
  const frames = [{ id: ROOT_COMPONENT, x: 180 + board.root.x, y: 160 + board.root.y,
    width: board.root.width ?? 420, height: board.root.minHeight ?? 145, code },
  ...board.blocks.map(({ id, geometry, draft }) => ({ id, x: geometry.x, y: geometry.y, width: geometry.width ?? 420,
    height: geometry.minHeight ?? 155, code: draft.code }))];
  const map = new Map(frames.map((frame) => [frame.id, frame]));
  const left = Math.min(...frames.map(({ x }) => x)), top = Math.min(...frames.map(({ y }) => y));
  const spanX = Math.max(...frames.map(({ x, width }) => x + width)) - left;
  const spanY = Math.max(...frames.map(({ y, height }) => y + height)) - top;
  const padding = Math.max(22, Math.max(spanX, spanY) * .13);
  return <svg viewBox={`${left - padding} ${top - padding} ${spanX + 2 * padding} ${spanY + 2 * padding}`} focusable="false">
      {(board.groups ?? []).map(({ id, members }) => {
        const boxes = members.flatMap((member) => map.get(member) ?? []);
        if (!boxes.length) return null;
        const x = Math.min(...boxes.map((box) => box.x)) - 21;
        const y = Math.min(...boxes.map((box) => box.y)) - 21;
        const right = Math.max(...boxes.map((box) => box.x + box.width)) + 21;
        const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + 21;
        return <rect className="home-preview-group" key={id} x={x} y={y} width={right - x} height={bottom - y} rx="12" />;
      })}
      {board.links.map(({ from, to, parameter }) => {
        const a = map.get(from), b = map.get(to);
        if (!a || !b) return null;
        const x = a.x + a.width, y = a.y + 28, targetY = b.y + 43;
        const offset = Math.max(32, Math.abs(b.x - x) * .42);
        return <path className="home-preview-wire" key={JSON.stringify([from, to, parameter])}
          d={`M ${x} ${y} C ${x + offset} ${y} ${b.x - offset} ${targetY} ${b.x} ${targetY}`} />;
      })}
      {frames.map(({ id, x, y, width, height, code }) => <g key={id} transform={`translate(${x} ${y})`}>
        <rect className="home-preview-card" width={width} height={height} rx="9" />
        <path className="home-preview-heading" d={`M 16 20 h ${width * .24}`} />
        <path className="home-preview-code" d={code.split('\n').slice(0, Math.max(0, Math.min(9, Math.floor((height - 41) / 13))))
          .map((line, index) => {
            const offset = 16 + Math.min(60, line.length - line.trimStart().length) * 4;
            const length = Math.max(0, Math.min(width - offset - 16, line.trim().length * 5));
            return length ? `M ${offset} ${40 + index * 13} h ${length}` : '';
          }).join(' ')} />
      </g>)}
  </svg>;
}

function BoardThumbnail({ board, code }: { board: FunctionBoard; code?: string }) {
  return <div className="canvas-home-preview" aria-hidden="true"><BoardSketch board={board} code={code} /></div>;
}

function FolderCard({ folder, entries, previewBoard, drafts, onFolder, onOpen, onMenu }: {
  folder: CanvasFolder; entries: CanvasDocument[];
  previewBoard: (entry: CanvasDocument) => FunctionBoard; drafts: Record<string, { code: string }>;
  onFolder: () => void; onOpen: (id: string) => void; onMenu: (anchor: HTMLElement) => void;
}) {
  const previews = entries.slice(0, 3).reverse();
  const slots = previews.length === 3 ? ['left', 'middle', 'right'] : previews.length === 2 ? ['left', 'right'] : ['middle'];
  return <div className="home-folder-object" data-preview-count={previews.length}>
      <div className="home-folder-back" aria-hidden="true" />
      <button type="button" className="home-folder-pocket" aria-label={`打开文件夹${folder.name}`} onClick={onFolder}>
        <span className="home-folder-caption"><strong>{folder.name}</strong><small>{entries.length} 张画布</small></span>
        <span className="home-folder-open-icon" aria-hidden="true"><ArrowUpRight size={15} /></span>
      </button>
      {previews.map((entry, index) => <button type="button" className="home-folder-sheet" data-slot={slots[index]}
        key={entry.id} aria-label={`打开预览${entry.name}`} title={entry.name} onClick={() => onOpen(entry.id)}>
        <span className="home-folder-paper" aria-hidden="true">
          <span className="home-folder-paper-title">{entry.name}</span>
          <BoardSketch board={previewBoard(entry)} code={drafts[entry.id]?.code} />
        </span>
      </button>)}
      <button className="canvas-icon canvas-home-card-menu home-folder-menu" type="button" aria-label={`${folder.name}的操作`}
        title="文件夹操作" aria-haspopup="menu" onClick={(event) => onMenu(event.currentTarget)}><MoreHorizontal size={16} /></button>
    </div>;
}

type LibraryCard = { key: 'legacy'; kind: 'legacy'; name: string } |
  { key: string; kind: 'folder'; name: string; entry: CanvasFolder } |
  { key: string; kind: 'canvas'; name: string; entry: CanvasDocument };

type DropPosition = 'before' | 'after' | 'inside';
type MenuAnchor = { card: LibraryCard; x: number; y: number; trigger: HTMLElement | null };
type MenuAction = { label: string; Icon: LucideIcon; run: () => void; danger?: boolean };

function LibraryMenu({ anchor, actions, onClose }: { anchor: MenuAnchor; actions: MenuAction[]; onClose: (focus?: boolean) => void }) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector('button')?.focus();
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) onClose();
    }
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [anchor, onClose]);
  return <div className="canvas-surface canvas-home-menu" ref={menu} role="menu" aria-label={`${anchor.card.name}的操作`}
    style={{ left: Math.max(8, Math.min(anchor.x, window.innerWidth - 186)),
      top: Math.max(8, Math.min(anchor.y, window.innerHeight - actions.length * 35 - 19)) }}
    onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(true); }
      if (event.key === 'Tab') onClose();
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const items = [...event.currentTarget.querySelectorAll('button')];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }}>
    {actions.map(({ label, Icon, run, danger }) => <button key={label} type="button" role="menuitem" data-danger={danger}
      onClick={() => { onClose(); run(); }}><Icon size={14} />{label}</button>)}
  </div>;
}

export function CanvasHome({ documents, folders, folderId, legacy, boards, drafts, preferences, onPreferences, onMoveDocument,
  theme, onTheme, onOpen, onNew, onRename, onMove, onExport, onImport,
  onFolder, onNewFolder, onRenameFolder, onHelp }: {
  documents: CanvasDocument[]; folders: CanvasFolder[]; folderId?: string; legacy: FunctionBoard;
  preferences: CanvasLibraryPreferences; onPreferences: Dispatch<SetStateAction<CanvasLibraryPreferences>>;
  onMoveDocument: (id: string, folderId?: string) => void;
  onExport: (id: string | null) => void; onImport: (file: CanvasFile) => string;
  boards: Record<string, FunctionBoard>; drafts: Record<string, { code: string }>; theme: 'light' | 'dark';
  onTheme: (anchor: HTMLElement) => void; onOpen: (id: string | null) => void; onNew: () => void; onRename: (document: CanvasDocument) => void; onHelp: () => void;
  onMove: (document: CanvasDocument) => void; onFolder: (id?: string) => void; onNewFolder: () => void; onRenameFolder: (folder: CanvasFolder) => void;
}) {
  const [query, setQuery] = useState('');
  const [showTrash, setShowTrash] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menu, setMenu] = useState<MenuAnchor>();
  const [dragged, setDragged] = useState<LibraryCard>();
  const [drop, setDrop] = useState<{ key: string; position: DropPosition }>();
  const [status, setStatus] = useState('');
  const [fileError, setFileError] = useState('');
  const [importing, setImporting] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const importLatest = useRef(onImport);
  importLatest.current = onImport;
  const rootNav = useRef<HTMLButtonElement>(null);
  const trashSet = new Set(preferences.trash);
  const order = new Map(preferences.order.map((key, index) => [key, index]));
  const cards: LibraryCard[] = [
    ...folders.map((entry): LibraryCard => ({ key: `folder:${entry.id}`, kind: 'folder', name: entry.name, entry })),
    { key: 'legacy', kind: 'legacy', name: '原有画布' },
    ...[...documents].sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0))
      .map((entry): LibraryCard => ({ key: `canvas:${entry.id}`, kind: 'canvas', name: entry.name, entry })),
  ];
  cards.sort((a, b) => (order.get(a.key) ?? order.size) - (order.get(b.key) ?? order.size));
  const available = cards.filter((card) => !trashSet.has(card.key) &&
    (card.kind !== 'canvas' || !trashSet.has(`folder:${card.entry.folderId}`)));
  const entries = available.flatMap((card) => card.kind === 'canvas' ? [card.entry] : []);
  const starred = preferences.starred.flatMap((key) => available.find((card) => card.key === key) ?? []);
  const trashed = preferences.trash.flatMap((key) => cards.find((card) => card.key === key) ?? []);
  const availableFolders = available.filter((card) => card.kind === 'folder');
  const match = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
  const activeFolder = trashSet.has(`folder:${folderId}`) ? undefined : folders.find(({ id }) => id === folderId);
  const visible = available.filter((card) => match(card.name) && (activeFolder
    ? card.kind === 'canvas' && card.entry.folderId === activeFolder.id
    : card.kind !== 'canvas' || !card.entry.folderId || Boolean(query.trim())));
  const previewBoard = (entry: CanvasDocument) => boards[`${entry.id}:custom`] ?? EMPTY_BOARD;
  useEffect(() => { if (folderId) setShowTrash(false); }, [folderId]);
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(''), 3200);
    return () => window.clearTimeout(timer);
  }, [status]);

  function openFolder(id?: string) {
    setQuery('');
    setShowTrash(false);
    setSidebarOpen(false);
    onFolder(id);
  }
  function openCanvas(card: LibraryCard) {
    if (card.kind === 'folder') openFolder(card.entry.id);
    else onOpen(card.kind === 'canvas' ? card.entry.id : null);
  }
  function toggleStar(card: LibraryCard) {
    onPreferences((previous) => ({ ...previous, starred: previous.starred.includes(card.key)
      ? previous.starred.filter((key) => key !== card.key) : [card.key, ...previous.starred] }));
  }
  function trash(card: LibraryCard) {
    onPreferences((previous) => ({ ...previous, trash: [card.key, ...previous.trash] }));
    setStatus(`「${card.name}」已移到回收站`);
    rootNav.current?.focus();
  }
  function restore(card: LibraryCard) {
    if (card.kind === 'canvas' && trashSet.has(`folder:${card.entry.folderId}`)) onMoveDocument(card.entry.id);
    onPreferences((previous) => ({ ...previous, trash: previous.trash.filter((key) => key !== card.key) }));
    setStatus(`已恢复「${card.name}」`);
  }
  async function importFile(file: File) {
    setImporting(true);
    setFileError('');
    try {
      const name = importLatest.current(await readCanvasFile(file));
      setQuery('');
      setStatus(`已导入「${name}」`);
    } catch (cause) {
      setFileError(cause instanceof Error ? cause.message : '画布导入失败。');
    } finally {
      setImporting(false);
    }
  }
  function showMenu(card: LibraryCard, trigger: HTMLElement | null, x: number, y: number) {
    setMenu({ card, trigger, x, y });
  }
  function openMenuFromButton(card: LibraryCard, trigger: HTMLElement) {
    const box = trigger.getBoundingClientRect();
    showMenu(card, trigger, box.right - 178, box.bottom + 5);
  }
  const closeMenu = useCallback((focus = false) => {
    if (focus) menu?.trigger?.focus();
    setMenu(undefined);
  }, [menu]);
  function menuActions(card: LibraryCard) {
    const actions: MenuAction[] = [];
    if (card.kind === 'folder') actions.push({ label: '重命名文件夹', Icon: Pencil, run: () => onRenameFolder(card.entry) });
    if (card.kind === 'canvas') {
      actions.push({ label: '重命名画布', Icon: Pencil, run: () => onRename(card.entry) });
      if (availableFolders.length) actions.push({ label: '移动到文件夹', Icon: FolderInput, run: () => onMove(card.entry) });
    }
    if (card.kind !== 'folder') actions.push({ label: '导出 .algopulse', Icon: Download, run: () => {
      setFileError('');
      try { onExport(card.kind === 'canvas' ? card.entry.id : null); }
      catch (cause) { setFileError(cause instanceof Error ? cause.message : '画布导出失败。'); }
    } });
    actions.push({ label: card.kind === 'folder' ? '删除文件夹' : '删除画布', Icon: Trash2, danger: true, run: () => trash(card) });
    return actions;
  }
  function endDrag() {
    setDragged(undefined);
    setDrop(undefined);
  }
  function dropPosition(event: DragEvent<HTMLElement>, target: LibraryCard): DropPosition {
    const box = event.currentTarget.getBoundingClientRect();
    const multiColumn = (event.currentTarget.parentElement?.clientWidth ?? 0) > box.width * 1.5;
    const ratio = multiColumn ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height;
    if (target.kind === 'folder' && dragged?.kind === 'canvas' && ratio > .22 && ratio < .78) return 'inside';
    return ratio < .5 ? 'before' : 'after';
  }
  function dropCard(event: DragEvent<HTMLElement>, target: LibraryCard) {
    if (!dragged || dragged.key === target.key) return;
    event.preventDefault();
    const position = dropPosition(event, target);
    if (position === 'inside' && dragged.kind === 'canvas' && target.kind === 'folder') {
      onMoveDocument(dragged.entry.id, target.entry.id);
      setStatus(`已移到「${target.name}」`);
    } else {
      if (dragged.kind === 'canvas' && dragged.entry.folderId !== activeFolder?.id) onMoveDocument(dragged.entry.id, activeFolder?.id);
      const keys = cards.filter(({ key }) => key !== dragged.key).map(({ key }) => key);
      keys.splice(keys.indexOf(target.key) + (position === 'after' ? 1 : 0), 0, dragged.key);
      onPreferences((previous) => ({ ...previous, order: keys }));
    }
    endDrag();
  }

  const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
  return <main className="canvas-home">
    <header className="canvas-home-header">
      <div className="canvas-home-brand">
        <button type="button" className="canvas-icon canvas-home-sidebar-toggle" aria-label="画布侧栏"
          aria-expanded={sidebarOpen} aria-controls="canvas-home-sidebar" onClick={() => setSidebarOpen(!sidebarOpen)}><PanelLeft size={19} /></button>
        <button className="canvas-brand canvas-home-trigger" type="button" aria-label="返回画布主页" onClick={() => openFolder()}>
          <span className="canvas-brand-icon"><Activity size={18} strokeWidth={2.3} /></span><strong>AlgoPulse</strong>
        </button>
      </div>
      <div className="canvas-home-header-actions">
        <button className="quiet-button" type="button" onClick={onHelp}><CircleHelp size={16} />新手教程</button>
        <button className="canvas-icon" type="button" aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
          onClick={(event) => onTheme(event.currentTarget)}>
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
    </header>
    <div className="canvas-home-layout">
      <aside className="canvas-home-sidebar" id="canvas-home-sidebar" data-mobile-open={sidebarOpen}>
        <nav aria-label="画布导航">
          <button ref={rootNav} type="button" className="canvas-home-nav" aria-current={!activeFolder && !showTrash ? 'page' : undefined}
            data-drop={drop?.key === 'root-nav'} onClick={() => openFolder()}
            onDragOver={(event) => {
              if (dragged?.kind !== 'canvas' || !dragged.entry.folderId) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              if (drop?.key !== 'root-nav') setDrop({ key: 'root-nav', position: 'inside' });
            }} onDragLeave={() => setDrop(undefined)} onDrop={(event) => {
              if (dragged?.kind !== 'canvas' || !dragged.entry.folderId) return;
              event.preventDefault();
              onMoveDocument(dragged.entry.id);
              setStatus('已移回我的画布');
              endDrag();
            }}><LayoutGrid size={16} /><span>我的画布</span></button>
          <button type="button" className="canvas-home-nav" aria-current={showTrash ? 'page' : undefined} onClick={() => {
            openFolder();
            setShowTrash(true);
          }}><Trash2 size={16} /><span>回收站</span>{trashed.length > 0 && <small>{trashed.length}</small>}</button>
        </nav>
        <section className="canvas-home-quick" aria-labelledby="canvas-home-quick-title">
          <h2 id="canvas-home-quick-title">快速访问</h2>
          {starred.length ? <ul>{starred.map((card) => <li key={card.key}>
            <button type="button" className="canvas-home-nav" title={card.name} onClick={() => openCanvas(card)}>
              <Star className="canvas-home-quick-star" size={15} /><span>{card.name}</span>
            </button>
          </li>)}</ul> : <p>星标画布会显示在这里</p>}
        </section>
      </aside>
      <section className="canvas-home-library" aria-labelledby="canvas-home-title">
      <div className="canvas-home-title">
        <div>
          {activeFolder && <button type="button" className="canvas-home-back" onClick={() => openFolder()}><ArrowLeft size={14} />返回我的画布</button>}
          <h1 id="canvas-home-title">{showTrash ? '回收站' : activeFolder?.name ?? '我的画布'}</h1>
        </div>
        {!showTrash && <div className="canvas-home-title-actions">
          <input ref={picker} type="file" accept=".algopulse" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importFile(file);
          }} />
          <button className="quiet-button" type="button" onClick={() => picker.current?.click()} disabled={importing}>
            <Upload size={16} />{importing ? '正在导入…' : '导入画布'}
          </button>
          {!activeFolder && <button className="quiet-button" type="button" onClick={onNewFolder}><FolderPlus size={16} />新建文件夹</button>}
          <button className="primary-button" type="button" onClick={onNew}><Plus size={17} />新建画布</button>
        </div>}
      </div>
      {fileError && <p className="canvas-home-file-error" role="alert">{fileError}</p>}
      {showTrash ? trashed.length ? <ul className="canvas-home-trash">
        {trashed.map((card) => <li key={card.key}>
          {card.kind === 'folder' ? <FolderClosed size={18} /> : <LayoutGrid size={18} />}
          <span>{card.name}</span>
          <button type="button" className="quiet-button" aria-label={`恢复${card.name}`} onClick={() => restore(card)}><RotateCcw size={14} />恢复</button>
        </li>)}
      </ul> : <p className="canvas-home-empty">回收站为空</p> : <>
        <label className="canvas-home-search"><Search size={16} /><input type="search" aria-label="搜索画布" placeholder="搜索画布"
          value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <div className="canvas-home-grid" key={activeFolder?.id ?? 'root'} data-dragging={Boolean(dragged)}>
          {visible.map((card, index) => {
            const isStarred = preferences.starred.includes(card.key);
            const board = card.kind === 'canvas' ? previewBoard(card.entry) : legacy;
            return <article className={card.kind === 'folder' ? 'canvas-home-folder' : 'canvas-home-card'}
              data-tint={['sage', 'iris', 'clay'][index % 3]} key={card.key} data-card-key={card.key}
              draggable data-moving={dragged?.key === card.key} data-drop={drop?.key === card.key ? drop.position : undefined}
              onContextMenu={(event) => {
                event.preventDefault();
                showMenu(card, event.currentTarget.querySelector('button'), event.clientX, event.clientY);
              }} onKeyDown={(event) => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                event.preventDefault();
                openMenuFromButton(card, event.target as HTMLElement);
              }}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', card.name);
                event.dataTransfer.effectAllowed = 'move';
                closeMenu();
                setDragged(card);
              }} onDragOver={(event) => {
                if (!dragged || dragged.key === card.key) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const position = dropPosition(event, card);
                if (drop?.key !== card.key || drop.position !== position) setDrop({ key: card.key, position });
              }} onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDrop(undefined);
              }} onDrop={(event) => dropCard(event, card)} onDragEnd={endDrag}>
              {card.kind === 'folder' ? <FolderCard folder={card.entry} entries={entries.filter((entry) => entry.folderId === card.entry.id)}
                previewBoard={previewBoard} drafts={drafts} onFolder={() => openCanvas(card)} onOpen={onOpen}
                onMenu={(anchor) => openMenuFromButton(card, anchor)} /> : <>
                <button type="button" className="canvas-home-open" aria-label={`打开${card.name}`} onClick={() => openCanvas(card)}>
                  <BoardThumbnail board={board} code={card.kind === 'canvas' ? drafts[card.entry.id]?.code : undefined} />
                  <div className="canvas-home-card-text">
                    <span className="canvas-home-card-icon" aria-hidden="true"><LayoutGrid size={15} /></span>
                    <div><strong>{card.name}</strong>
                      <small>{card.kind === 'legacy' ? '题库与自定义练习' : <>
                        {board.blocks.length + 1} 个构件{card.entry.openedAt ? ` / ${dates.format(card.entry.openedAt)}` : ''}
                      </>}</small>
                    </div>
                  </div>
                </button>
                <button className="canvas-icon canvas-home-card-star" type="button" aria-label={`星标${card.name}`}
                  aria-pressed={isStarred} title={isStarred ? '取消星标' : '添加星标'} onClick={() => toggleStar(card)}><Star size={17} /></button>
                <button className="canvas-icon canvas-home-card-menu" type="button" aria-label={`${card.name}的操作`}
                  title="画布操作" aria-haspopup="menu" onClick={(event) => openMenuFromButton(card, event.currentTarget)}><MoreHorizontal size={17} /></button>
              </>}
            </article>;
          })}
        </div>
        {!visible.length && <p className="canvas-home-empty">
          {activeFolder && !query ? '文件夹里还没有画布。可在这里新建，或从主页移动已有画布。' : query ? '没有匹配的画布或文件夹。' : '还没有画布。'}
        </p>}
      </>}
      </section>
    </div>
    {menu && <LibraryMenu anchor={menu} actions={menuActions(menu.card)} onClose={closeMenu} />}
    <div role="status" className={status ? 'canvas-home-status' : 'sr-only'}>{status}</div>
  </main>;
}

export function CanvasDocumentDialog({ document, kind = '画布', initialName, onSave, onClose }: {
  document?: { name: string }; kind?: '画布' | '文件夹'; initialName: string; onSave: (name: string) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(document?.name ?? initialName);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog ref={dialog} className="canvas-surface canvas-document-dialog" aria-labelledby="canvas-document-dialog-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (value.trim()) onSave(value.trim());
    }}>
      <h2 id="canvas-document-dialog-title">{document ? `重命名${kind}` : `新建${kind}`}</h2>
      <label>{kind}名称<input autoFocus value={value} maxLength={42} required
        onFocus={(event) => event.currentTarget.select()} onChange={(event) => setValue(event.target.value)} /></label>
      <footer>
        <button className="quiet-button" type="button" onClick={onClose}>取消</button>
        <button className="primary-button" type="submit" disabled={!value.trim()}>{document ? '保存名称' : `创建${kind}`}</button>
      </footer>
    </form>
  </dialog>;
}

export function CanvasMoveDialog({ document, folders, onMove, onClose }: {
  document: CanvasDocument; folders: CanvasFolder[]; onMove: (id?: string) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState(document.folderId ?? '');
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog ref={dialog} className="canvas-surface canvas-document-dialog" aria-labelledby="canvas-move-dialog-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <form onSubmit={(event) => { event.preventDefault(); onMove(target || undefined); }}>
      <h2 id="canvas-move-dialog-title">移动 {document.name}</h2>
      <label>目标文件夹<select autoFocus value={target} onChange={(event) => setTarget(event.target.value)}>
        <option value="">我的画布</option>
        {folders.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <footer><button className="quiet-button" type="button" onClick={onClose}>取消</button>
        <button className="primary-button" type="submit">移动画布</button></footer>
    </form>
  </dialog>;
}
