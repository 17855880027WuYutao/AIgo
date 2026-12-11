import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowRight, CircleAlert, CircleCheck, CornerDownLeft, GitBranch, Info, Play } from 'lucide-react';
import type { Analysis, ChatMessage, Problem, TestCaseResult, TraceResult, TransferChallenge } from '../types';
import type { TransferNote } from '../studyHistory';
import type { PerformanceReport } from '../services/api';
import { ExecutionStage } from './ExecutionStage';
import { PerformancePanel, usePerformanceMeasurement } from './PerformancePanel';
import { TransferPractice, type TransferResult } from './TransferPractice';
import { StateTable, VisibleValue } from './VisibleValue';
import { presentInput, record, runOptions, scriptInput, scriptOutput } from './runPresentation';

const SOURCES = { builtin: '内置', generated: '自动生成', user: '手动', reduced: '缩减复现' } as const;

function CaseValue({ value }: { value: unknown }) {
  const output = scriptOutput(value);
  const files = output === undefined ? null : record(record(value)?.files);
  return output === undefined ? <VisibleValue value={value} /> : (
    <>
      <pre className="case-input">{output || '无输出'}</pre>
      {Object.entries(files ?? {}).map(([key, text]) => (
        <details className="result-details" key={key}><summary>{key}</summary><pre>{String(text)}</pre></details>
      ))}
    </>
  );
}

interface Props {
  analysis: Analysis | null;
  trace: TraceResult | null;
  view: 'report' | 'trace';
  onView: (view: 'report' | 'trace') => void;
  showingFailure: boolean;
  onSelectTrace: (failure: boolean, step?: number, autoplay?: boolean) => void;
  step: number;
  onStep: (step: number) => void;
  playing: boolean;
  onPlaying: (playing: boolean) => void;
  resultError: string;
  running: boolean;
  chat: ChatMessage[];
  asking: boolean;
  hintError: string;
  onAsk: (message?: string) => void;
  onOpenInput: () => void;
  onConfigureFunction: (name: string) => void;
  sample?: Problem;
  suggestedSample?: Problem;
  onRunSample: (id: string) => void;
  onProvideInput?: (line: string) => void;
  onMeasure?: (signal: AbortSignal) => Promise<PerformanceReport>;
  onCheckTransfer?: (exercise: TransferChallenge, signal: AbortSignal) => Promise<TransferResult>;
  transferRequest: number;
  onNextTransfer: () => void;
  onTransferChecked: (note: TransferNote) => void;
  onPinFailure?: () => void;
  pinnedStep?: number;
}

export function RunResults({
  analysis, trace, view, onView, showingFailure, onSelectTrace, step, onStep, playing, onPlaying, resultError, running,
  chat, asking, hintError, onAsk, onOpenInput, onConfigureFunction, sample, suggestedSample, onRunSample, onProvideInput, onMeasure,
  onCheckTransfer, transferRequest, onNextTransfer, onTransferChecked, onPinFailure, pinnedStep,
}: Props) {
  const report = analysis?.report;
  const failure = report?.minimal_counterexample;
  const reviewed = report?.review_case;
  const diagnosis = report?.diagnosis;
  const root = diagnosis?.root_cause;
  const failureHasTrace = Boolean(analysis?.failure_trace?.steps.length);
  const mainTrace = analysis?.trace;
  const script = scriptInput(mainTrace?.input);
  const waitingForInput = Boolean(onProvideInput) && mainTrace?.error_type === 'INPUT_REQUIRED';
  const options = runOptions(mainTrace?.input);
  const hasStandardInput = typeof options?.stdin === 'string';
  const transcript = script || waitingForInput || hasStandardInput
    ? mainTrace?.display_stdout ?? mainTrace?.stdout : undefined;
  const uncalled = diagnosis?.uncalled_functions ?? [];
  const hasTrace = !uncalled.length && Boolean(analysis?.trace.steps.length || analysis?.failure_trace?.steps.length);
  const advisories = diagnosis?.advisories ?? [];
  const verified = diagnosis?.bug_type === 'PASSED' && !uncalled.length;
  const unverified = diagnosis?.bug_type === 'OBSERVED' && !uncalled.length && !advisories.length;
  const resultTitle = diagnosis?.diagnosis_title ?? '运行结束';
  const structured = record(mainTrace?.return_value);
  const value = options?.capture === true ? structured?.return_value : mainTrace?.return_value;
  const finalState = mainTrace?.steps[mainTrace.steps.length - 1]?.state ?? {};
  const [hintOpen, setHintOpen] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [question, setQuestion] = useState('');
  const [inputLine, setInputLine] = useState('');
  const latestMessage = useRef<HTMLDivElement>(null);
  const consoleOutput = useRef<HTMLPreElement>(null);
  const measurement = usePerformanceMeasurement(analysis, onMeasure);
  useLayoutEffect(() => {
    const output = consoleOutput.current;
    if (output && (waitingForInput || hasStandardInput)) output.scrollTop = output.scrollHeight;
  }, [hasStandardInput, transcript, view, waitingForInput]);
  useEffect(() => {
    if (!analysis) {
      setHintOpen(false);
      setQuestion('');
      setInputLine('');
    }
  }, [analysis]);
  useEffect(() => {
    if (chat.length) latestMessage.current?.scrollIntoView({ block: 'nearest' });
  }, [chat.length]);

  return (
    <section className="glass result-panel" aria-label="运行结果">
      <div className="panel-header">
        <h2><GitBranch size={16} /> {view === 'trace' ? '动画演示台' : '运行结果'}</h2>
        {hasTrace && (
          <div className="switch-group result-tabs" role="group" aria-label="结果视图">
            <button aria-pressed={view === 'report'} onClick={() => onView('report')}>诊断</button>
            <button aria-pressed={view === 'trace'} onClick={() => {
              if (view === 'trace') return;
              if (trace?.steps.length) onView('trace');
              else onSelectTrace(!analysis?.trace.steps.length);
            }}>动画</button>
          </div>
        )}
      </div>
      {resultError && <p className="error-banner" role="alert"><CircleAlert size={17} /> {resultError}</p>}
      {!analysis && (
        <div className="result-empty" role="status">
          <div className="empty-orbit"><span /><span /><span /><div><Play size={25} /></div></div>
          <h3>{running ? '正在运行代码' : '还没有运行结果'}</h3>
          <p>{running ? '正在检查用例并记录执行过程。' : '运行代码后，可以查看返回值、测试结果和执行轨迹。'}</p>
        </div>
      )}

      {analysis && view === 'trace' && (
        <ExecutionStage traceResult={trace} currentStepIndex={step} onChangeStep={onStep}
          showingFailure={showingFailure} canShowFailure={failureHasTrace}
          canShowMain={Boolean(analysis.trace.steps.length)} onSelectTrace={onSelectTrace}
          playing={playing} onPlaying={onPlaying} speed={playbackSpeed} onSpeed={setPlaybackSpeed} onPinFailure={onPinFailure}
          pinnedStep={pinnedStep} />
      )}

      {analysis && view === 'report' && (
        <div className="result-body">
          <div className="result-status">
            {verified
              ? <div className="signal passed"><CircleCheck size={22} /></div>
              : unverified ? <div className="signal unverified"><Info size={22} /></div>
              : <div className="signal attention"><CircleAlert size={22} /></div>}
            <div>
              <h3>{resultTitle}</h3>
              {report && report.total_count > 0 && <span>测试通过 {report.passed_count} / {report.total_count}</span>}
            </div>
          </div>
          {diagnosis && !waitingForInput && <p className="result-summary">
            {!report?.total_count && diagnosis.suspect_line && !diagnosis.root_cause && !advisories.length && <strong>第 {diagnosis.suspect_line} 行：</strong>}
            {suggestedSample ? '当前脚本没有调用这个函数。可以直接用内置样例试跑。' : diagnosis.diagnosis_summary}
          </p>}
          {(transcript || waitingForInput) && <section className="console-frame" aria-label="程序输出">
            {transcript && <>
              <h4>{mainTrace?.display_stdout ? '程序运行记录' : '程序输出'}</h4>
              <pre ref={consoleOutput} className="program-console" tabIndex={0}>{transcript}</pre>
            </>}
            {waitingForInput && <form className="program-input" onSubmit={(event) => {
              event.preventDefault();
              onProvideInput?.(inputLine);
            }}>
              <label>
                {!transcript && <span>{mainTrace?.input_request?.prompt || '下一行输入'}</span>}
                <input autoFocus aria-label="下一行输入" placeholder="直接填写内容" value={inputLine}
                  onChange={(event) => setInputLine(event.target.value)} maxLength={8000} />
              </label>
              <button className="primary-button" type="submit" disabled={running}>提交输入</button>
              <p className="field-help">按回车提交。留空按回车会提交空行。</p>
            </form>}
          </section>}
          {advisories.map(({ line, message }) => <div className="observed-state diagnosis-evidence" key={line + message}>
            <h4>检查第 {line} 行</h4><p>{message}</p>
          </div>)}
          {!!uncalled.length && <div className="sample-actions">
            {suggestedSample && <button className="primary-button" type="button" onClick={() => onRunSample(suggestedSample.id)}>
              运行{suggestedSample.visualizer === 'linked_list' ? '链表' : ''}样例
            </button>}
            <button className="quiet-button" type="button" onClick={() => onConfigureFunction(uncalled.length === 1 ? uncalled[0] : '')}>
              设置函数参数
            </button>
          </div>}
          {root && (
            <div className="observed-state diagnosis-evidence">
              <h4>{root.kind === 'runtime_exception' ? '异常位置' : root.kind === 'return_check' ? '返回位置' : '疑似根因'}（第 {root.line} 行）</h4>
              <p>{root.reason}</p>
              {root.related_lines?.length ? (
                <p>关联位置：第 {root.related_lines.join('、')} 行</p>
              ) : null}
              {!!root.structure?.length && (
                <p>AST 结构线索：{root.structure.map(({ line, label }) => `第 ${line} 行 ${label}`).join('，')}</p>
              )}
            </div>
          )}
          {!!diagnosis?.execution_influences?.length && (
            <details className="result-details execution-influences">
              <summary>沿执行路径排查</summary>
              <ul>{diagnosis.execution_influences.map((point) => (
                <li key={point.line}>
                  <button className="text-action" onClick={() => onSelectTrace(failureHasTrace, point.step)}>
                    第 {point.line} 行（{point.label}）
                  </button>
                  <code>{point.source}</code>
                </li>
              ))}</ul>
            </details>
          )}
          {reviewed && <p className={reviewed.passed ? 'positive' : 'error-text'}>
            {reviewed.passed ? '先前的失败用例已通过' : '先前的失败用例仍未通过'}（输入 <code>{presentInput(reviewed.input)}</code>）
          </p>}
          {failure && diagnosis?.evidence && (
            <div className="observed-state diagnosis-evidence">
              <h4>实际观察点（第 {diagnosis.evidence.line} 行）</h4>
              <p className="evidence-source">{diagnosis.evidence.source}</p>
              {Object.keys(diagnosis.evidence.variables).length > 0 && <VisibleValue value={diagnosis.evidence.variables} />}
            </div>
          )}
          {report?.transfer && onCheckTransfer && (
            <TransferPractice
              key={JSON.stringify(report.transfer.input)}
              exercise={report.transfer}
              openRequest={transferRequest}
              onNext={onNextTransfer}
              onCheck={(signal) => onCheckTransfer(report.transfer!, signal)}
              onChecked={onTransferChecked}
            />
          )}
          {!waitingForInput && diagnosis?.bug_type === 'INPUT_REQUIRED' && onProvideInput && (
            <button className="primary-button open-animation" type="button" onClick={onOpenInput}>检查用例输入</button>
          )}
          {hasTrace && (
            <button className="quiet-button open-animation" type="button"
              onClick={() => onSelectTrace(!analysis.trace.steps.length, 0, true)}>
              <Play size={15} /> 播放执行动画
            </button>
          )}
          {sample && <div className="observed-state">
            <h4>样例输入（{sample.title}）</h4>
            <VisibleValue value={mainTrace?.input ?? sample.default_input} />
          </div>}
          {report?.notes?.map((note) => <p key={note} className="field-help">{note}</p>)}
          {onMeasure && <PerformancePanel {...measurement} />}
          {script && mainTrace?.ok && <StateTable state={finalState} />}
          {!script && mainTrace?.ok && (
            <div className="observed-state" aria-label="返回值">
              <h4>返回值</h4>
              <VisibleValue value={value} />
            </div>
          )}
          {Object.entries(mainTrace?.files ?? {}).map(([filename, contents]) => (
            <details key={filename} className="result-details">
              <summary>{filename}</summary>
              <pre>{contents}</pre>
            </details>
          ))}
          {diagnosis && !uncalled.length && (
            <div className="coach-block">
              {!hintOpen ? (
                <button className="quiet-button" onClick={() => { setHintOpen(true); onAsk(); }}>
                  <ArrowDownRight size={16} /> 给我一点提示
                </button>
              ) : (
                <>
                  <h4>调试提示</h4>
                  {chat.map((item) => (
                    <article key={item.id} className={'chat-message ' + item.role}>
                      <p>{item.content}</p>
                      {item.mode && <span>{item.mode === 'local_socratic' ? '本地提示' : '在线提示'}</span>}
                    </article>
                  ))}
                  <div ref={latestMessage} />
                  {asking && <p role="status" className="muted">正在整理提示…</p>}
                  {hintError && <p role="alert" className="error-text">{hintError}</p>}
                  <form className="question-form" onSubmit={(event) => {
                    event.preventDefault();
                    onAsk(question.trim());
                    setQuestion('');
                  }}>
                    <input aria-label="输入调试问题" value={question} onChange={(event) => setQuestion(event.target.value)}
                      maxLength={350} placeholder="问问这一行，或写下你不确定的变量" />
                    <button type="submit" className="icon-button" disabled={asking || !question.trim()} aria-label="发送问题">
                      <CornerDownLeft size={17} />
                    </button>
                  </form>
                  {chat.filter((item) => item.role === 'assistant').length < 3 && (
                    <button className="text-action" disabled={asking} onClick={() => onAsk()}>再给一点线索</button>
                  )}
                </>
              )}
            </div>
          )}
          {!uncalled.length && !sample && <details className="result-details">
            <summary>{script ? '本次输入' : '运行参数'}</summary>
            <pre>{presentInput(mainTrace?.input) || '未填写输入'}</pre>
          </details>}
          {!analysis.trace.ok && failure && (
            <p className="error-text">运行参数同时遇到错误：{analysis.trace.error}</p>
          )}
          {failure && (
            <div className="failure-card">
              <div className="failure-head">
                <h4>可复现的失败用例</h4>
                {failure.source && <span>{SOURCES[failure.source]}</span>}
              </div>
              <pre className="case-input">{presentInput(failure.input)}</pre>
              <dl className="output-grid">
                <div><dt>期望</dt><dd><CaseValue value={failure.expected} /></dd></div>
                <div><dt>实际</dt><dd>{failure.error || <CaseValue value={failure.actual} />}</dd></div>
              </dl>
              {failureHasTrace && (
                <button className="text-action" onClick={() => onSelectTrace(true, diagnosis?.evidence?.step ?? 0)}>
                  查看这一刻的轨迹 <ArrowRight size={15} />
                </button>
              )}
            </div>
          )}
          {report && report.test_results.length > 0 && (
            <details className="result-details">
              <summary>全部用例 <span>{report.total_count}</span></summary>
              {report.test_results.map((test, index) => <CaseRow key={index} item={test} index={index} />)}
            </details>
          )}
          {(!transcript || mainTrace?.display_stdout) && analysis.trace.stdout && (
            <details className="result-details">
              <summary>{script ? '原始输出（用于核对）' : '输出日志'}</summary>
              <pre>{analysis.trace.stdout}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

function CaseRow({ item, index }: { item: TestCaseResult; index: number }) {
  return (
    <div className="case-row">
      <div className="case-head">
        <span>用例 {index + 1}（{SOURCES[item.source ?? 'builtin']}）</span>
        <span className={item.passed ? 'positive' : 'error-text'}>{item.passed ? '通过' : '失败'}</span>
      </div>
      <pre className="case-input">{presentInput(item.input)}</pre>
      <dl className="output-grid">
        <div><dt>期望</dt><dd><CaseValue value={item.expected} /></dd></div>
        <div><dt>实际</dt><dd>{item.error || <CaseValue value={item.actual} />}</dd></div>
      </dl>
      {item.method_error && <p className="error-text">{item.method_error}</p>}
    </div>
  );
}
