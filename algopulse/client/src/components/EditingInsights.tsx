import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Radar } from 'lucide-react';
import type { EditSummary, EditTracking } from '../editTracking';
import type { Attempt } from '../studyHistory';
import { assessStructureProvenance, type StructureEvidence } from '../structureProvenance';
import { presentInput } from './runPresentation';

const WIDTH = 180;
const HEIGHT = 90;
const CENTER = { x: 90, y: 59 };
const RADIUS = 54;
const SOURCE_AXES = [
  { key: 'direct', label: '直接输入', x: 0, y: -1 },
  { key: 'imported', label: '粘贴或拖入', x: -Math.sqrt(3) / 2, y: .5 },
  { key: 'unknown', label: '来源未确认', x: Math.sqrt(3) / 2, y: .5 },
] as const;

function OriginalityRadar({ tokens, theme }: {
  tokens: StructureEvidence['tokens']; theme: 'light' | 'dark';
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(WIDTH * scale);
    canvas.height = Math.round(HEIGHT * scale);
    context.scale(scale, scale);
    const accent = getComputedStyle(canvas).getPropertyValue('--accent').trim();
    function point(axis: (typeof SOURCE_AXES)[number], ratio: number) {
      return { x: CENTER.x + RADIUS * axis.x * ratio, y: CENTER.y + RADIUS * axis.y * ratio };
    }
    const tracePolygon = (points: { x: number; y: number }[]) => {
      context.beginPath();
      context.moveTo(points[0].x, points[0].y);
      for (const { x, y } of points.slice(1)) context.lineTo(x, y);
      context.closePath();
    };
    context.strokeStyle = accent;
    context.globalAlpha = theme === 'dark' ? .36 : .25;
    for (const ratio of [.25, .5, .75, 1]) {
      tracePolygon(SOURCE_AXES.map((axis) => point(axis, ratio)));
      context.stroke();
    }
    context.globalAlpha = theme === 'dark' ? .25 : .18;
    for (const axis of SOURCE_AXES) {
      context.beginPath();
      context.moveTo(CENTER.x, CENTER.y);
      const edge = point(axis, 1);
      context.lineTo(edge.x, edge.y);
      context.stroke();
    }
    if (!tokens.total) return;
    const positions = SOURCE_AXES.map((axis) => point(axis, tokens[axis.key] / tokens.total));
    context.fillStyle = accent;
    tracePolygon(positions);
    context.globalAlpha = .17;
    context.fill();
    context.globalAlpha = 1;
    context.lineWidth = 1.8;
    context.stroke();
    for (const { x, y } of positions) {
      context.beginPath();
      context.arc(x, y, 2.8, 0, Math.PI * 2);
      context.fill();
    }
  }, [theme, tokens]);
  return (
    <section className="insights-sources" aria-labelledby="insights-sources-title">
      <h4 className="insights-heading" id="insights-sources-title">原创度依据</h4>
      <div className="insights-radar">
        {SOURCE_AXES.map(({ key, label }) => (
          <p key={key}>{label}<strong>{percentage(tokens[key], tokens.total)}</strong></p>
        ))}
        <canvas ref={ref} width={WIDTH} height={HEIGHT} aria-hidden="true" />
      </div>
      <p className="insights-radar-key" aria-hidden="true">中心 0%，外圈 100%</p>
    </section>
  );
}

function percentage(part: number, total: number) {
  if (!total) return '—';
  if (!part) return '0%';
  if (Math.abs(part - total) < Number.EPSILON * total * 8) return '100%';
  const value = part / total * 100;
  if (value < 0.01) return '<0.01%';
  if (value > 99.99) return '>99.99%';
  return `${Number(value.toFixed(2))}%`;
}

function OriginalityValue({ structure }: { structure: StructureEvidence }) {
  const { tokens, incomplete } = structure;
  const resolved = tokens.direct + tokens.imported;
  const lower = percentage(tokens.direct, tokens.total);
  return (
    <section className="insights-originality" aria-labelledby="edit-originality-title">
      <div><h4 id="edit-originality-title">编辑原创度</h4><strong>{resolved ? lower : '—'}</strong></div>
      <p>{incomplete ? '语法还不完整，补全后再评估。' : resolved
        ? `已确认直接输入的代码词元占比，来源已识别 ${percentage(resolved, tokens.total)}`
        : tokens.total ? '代码词元来源还不明确。' : '写下可分析的语句后显示。'}</p>
      {resolved > 0 && tokens.unknown > 0 && (
        <p>可能范围 {lower}–{percentage(tokens.direct + tokens.unknown, tokens.total)}</p>
      )}
    </section>
  );
}

function OriginSummary({ edits, attempts, structure }: {
  edits: EditSummary; attempts: Attempt[]; structure: StructureEvidence;
}) {
  return <details className="insights-runs">
    <summary>编辑明细</summary>
    {!!structure.units.length && (
      <details className="insights-runs">
        <summary>按行查看词元来源</summary>
        <ol className="insights-structure-list">{structure.units.map((unit, index) => (
          <li key={index}>第 {unit.line} 行：直接输入 {percentage(unit.direct, unit.total)}</li>
        ))}</ol>
      </details>
    )}
    <details className="insights-runs">
      <summary>字符明细</summary>
      <dl className="insights-counts">
        <div><dt>直接输入</dt><dd>{edits.direct} 字</dd></div>
        <div><dt>粘贴或拖入</dt><dd>{edits.paste} 字</dd></div>
        <div><dt>其他编辑</dt><dd>{edits.other} 字</dd></div>
        <div><dt>未识别来源</dt><dd>{edits.unknown} 字</dd></div>
      </dl>
    </details>
    {attempts.some((attempt) => attempt.editing?.edits) && <details className="insights-runs">
      <summary>各次运行的编辑记录</summary>
      <ol>{attempts.filter((attempt) => attempt.editing?.edits).map(({ number, editing }) => (
        <li key={number}>第 {number} 次：直接输入 {editing?.direct} 字，粘贴 {editing?.paste} 字</li>
      ))}</ol>
    </details>}
  </details>;
}

function HypothesisInput({ attempt, review, onSave }: {
  attempt: Attempt; review: boolean; onSave: (number: number, text: string) => void;
}) {
  const [text, setText] = useState(attempt.hypothesis ?? '');
  const trimmed = text.trim();
  const unchanged = trimmed === attempt.hypothesis && attempt.hypothesisFrame === attempt.pinnedFrame?.step;
  const failure = attempt.failure;
  return (
    <form className="practice-hypothesis" onSubmit={(event) => { event.preventDefault(); onSave(attempt.number, trimmed); }}>
      {failure && <section className="hypothesis-case" aria-label="对应的失败用例">
        <strong>{review ? `第 ${attempt.number} 次运行的失败用例` : '本次失败用例'}</strong>
        <dl>
          <div><dt>输入</dt><dd><code>{presentInput(failure.input) || '空输入'}</code></dd></div>
          <div><dt>预期</dt><dd><code>{failure.expected}</code></dd></div>
          <div><dt>实际</dt><dd><code>{failure.actual}</code></dd></div>
        </dl>
        {failure.methodError && <p className="error-text">{failure.methodError}</p>}
      </section>}
      <label>你怀疑哪一步导致了这个错误？
        <textarea rows={3} maxLength={500} value={text} onChange={(event) => setText(event.target.value)}
          placeholder="我怀疑……，因为……" />
      </label>
      {attempt.pinnedFrame ? <p>关联线索：第 {attempt.pinnedFrame.line} 行</p>
        : <p>可在失败动画中标记一帧，为推测补上运行线索。</p>}
      <button className="quiet-button" disabled={!trimmed || unchanged}>保存判断</button>
    </form>
  );
}

export function EditingInsights({ edits, attempts, theme, onStartPractice, onTryNewInput, onHypothesis, code, tracking, expanded = false }: {
  edits: EditSummary; attempts: Attempt[]; theme: 'light' | 'dark'; onStartPractice?: () => void;
  onTryNewInput?: () => void;
  onHypothesis: (number: number, text: string) => void;
  code: string; tracking?: EditTracking; expanded?: boolean;
}) {
  const latest = attempts[attempts.length - 1];
  const scope = useMemo(() => {
    const entry = latest?.entryPoint ?? (latest?.diagnosisKind === 'SYNTAX_ERROR'
      ? [...attempts].reverse().find((attempt) => attempt.entryPoint)?.entryPoint : undefined);
    return attempts.filter((attempt) => attempt.entryPoint === entry);
  }, [attempts, latest]);
  const hypothesisAttempt = [...scope].reverse().find((attempt) => attempt.failure?.id);
  const [open, setOpen] = useState(expanded);
  const [hypothesisOpen, setHypothesisOpen] = useState(false);
  const draft = useMemo(() => ({ code, tracking }), [code, tracking]);
  const readyDraft = useDeferredValue(draft);
  const structure = useMemo(() => open ? assessStructureProvenance(readyDraft.code, readyDraft.tracking) : undefined,
    [open, readyDraft]);
  return (
    <details className="sidebar-group sidebar-fold editing-insights" open={expanded || undefined} onToggle={(event) => {
      if (event.currentTarget.open) setOpen(true);
    }}>
      <summary className="nav-item"><Radar size={17} /> 编码分析 <ChevronDown className="sidebar-chevron" size={14} aria-hidden="true" /></summary>
      {onStartPractice ? <div className="insights-body">
        <button className="quiet-button" onClick={onStartPractice}>切到练习并记录编辑</button>
      </div> : <div className="insights-body">
        {structure && <>
          <OriginalityValue structure={structure} />
          <OriginalityRadar tokens={structure.tokens} theme={theme} />
          <OriginSummary edits={edits} attempts={attempts} structure={structure} />
        </>}
        {hypothesisAttempt && <>
          <button type="button" className="text-action" aria-expanded={hypothesisOpen} onClick={() => setHypothesisOpen(!hypothesisOpen)}>
            {hypothesisOpen ? '收起判断' : hypothesisAttempt.hypothesis ? '查看判断' : '写下原因'}
          </button>
          {hypothesisOpen && <HypothesisInput key={hypothesisAttempt.number} attempt={hypothesisAttempt}
            review={hypothesisAttempt !== latest} onSave={onHypothesis} />}
        </>}
        {onTryNewInput && <button type="button" className="quiet-button" onClick={onTryNewInput}>去试新输入</button>}
      </div>}
    </details>
  );
}
