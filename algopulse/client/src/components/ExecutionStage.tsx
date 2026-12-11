import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { TraceResult } from '../types';
import { ArrayVisualizer } from './visualizers/ArrayVisualizer';
import { LinkedListVisualizer } from './visualizers/LinkedListVisualizer';
import { RecursionTreeVisualizer } from './visualizers/RecursionTreeVisualizer';
import { BinaryTreeVisualizer } from './visualizers/BinaryTreeVisualizer';
import { VariableWatch } from './VariableWatch';
import { ProgramTrace } from './ProgramTrace';
import { presentInput, scriptInput } from './runPresentation';

interface Props {
  traceResult: TraceResult | null;
  currentStepIndex: number;
  onChangeStep: (idx: number) => void;
  showingFailure: boolean;
  canShowFailure: boolean;
  canShowMain: boolean;
  onSelectTrace: (failure: boolean) => void;
  playing: boolean;
  onPlaying: (playing: boolean) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  onPinFailure?: () => void;
  pinnedStep?: number;
}

export function ExecutionStage({
  traceResult, currentStepIndex, onChangeStep, showingFailure, canShowFailure, canShowMain, onSelectTrace,
  playing, onPlaying, speed, onSpeed, onPinFailure, pinnedStep,
}: Props) {
  const steps = traceResult?.steps ?? [];
  const step = steps[currentStepIndex] ?? null;
  const total = steps.length;
  const last = Math.max(0, total - 1);
  const type = traceResult?.visualizer ?? 'variables';
  const script = scriptInput(traceResult?.input);

  useEffect(() => {
    if (!playing || currentStepIndex >= last) {
      if (playing) onPlaying(false);
      return;
    }
    let next = currentStepIndex + 1;
    if (script) {
      const state = JSON.stringify(step?.state);
      const meaningful = steps.findIndex((candidate, index) => index > currentStepIndex && (
        candidate.stdout !== step?.stdout || candidate.input_count !== step?.input_count
        || JSON.stringify(candidate.state) !== state
      ));
      next = meaningful === -1 ? last : meaningful;
    }
    const timer = window.setTimeout(() => onChangeStep(next), 520 / speed);
    return () => window.clearTimeout(timer);
  }, [currentStepIndex, last, onChangeStep, onPlaying, playing, script, speed, step, steps]);

  function seek(index: number) {
    onPlaying(false);
    onChangeStep(index);
  }

  return (
    <div className="trace-body">
      <div className="trace-caption">
        <div>
          <h3>{showingFailure ? '失败用例轨迹' : '本次输入轨迹'}</h3>
          {traceResult?.input && (script ? <span className="muted">逐步查看数据和输出</span>
            : <code>{presentInput(traceResult.input)}</code>)}
        </div>
        {canShowFailure && canShowMain && (
          <button className="text-action" onClick={() => onSelectTrace(!showingFailure)}>
            {showingFailure ? '切回运行参数' : '切换到失败用例'}
          </button>
        )}
      </div>
      <div className="playback" role="group" aria-label="动画播放控制">
        <div className="playback-buttons">
          <button className="icon-button" title="第一步" aria-label="第一步" disabled={currentStepIndex <= 0}
            onClick={() => seek(0)}><SkipBack size={16} /></button>
          <button className="icon-button" title="上一步" aria-label="上一步" disabled={currentStepIndex <= 0}
            onClick={() => seek(currentStepIndex - 1)}><ChevronLeft size={17} /></button>
          <button className="quiet-button playback-toggle" aria-label={playing ? '暂停' : '播放'}
            disabled={total < 2} onClick={() => {
              if (!playing && currentStepIndex >= last) onChangeStep(0);
              onPlaying(!playing);
            }}>{playing ? <Pause size={15} /> : <Play size={15} />} {playing ? '暂停' : '播放'}</button>
          <button className="icon-button" title="下一步" aria-label="下一步" disabled={currentStepIndex >= last}
            onClick={() => seek(currentStepIndex + 1)}><ChevronRight size={17} /></button>
          <button className="icon-button" title="最后一步" aria-label="最后一步" disabled={currentStepIndex >= last}
            onClick={() => seek(last)}><SkipForward size={16} /></button>
        </div>
        <select aria-label="播放速度" value={speed} onChange={(event) => onSpeed(Number(event.target.value))}>
          {[0.5, 1, 1.5, 2].map((value) => <option key={value} value={value}>{value.toFixed(1)}×</option>)}
        </select>
        <div className="playback-progress">
          <input type="range" aria-label="执行步骤" min={0} max={last} value={currentStepIndex}
            disabled={total < 2} onChange={(event) => seek(Number(event.target.value))} />
          <output>{total ? currentStepIndex + 1 : 0} / {total}</output>
        </div>
      </div>
      {step && <div className="trace-note">
        {step.explanation.replace(/\x60/g, '')}
        {onPinFailure && <button className="text-action pin-evidence" disabled={step.step === pinnedStep} onClick={() => {
          onPlaying(false);
          onPinFailure();
        }}>{step.step === pinnedStep ? '已记为线索' : '将此帧记为线索'}</button>}
      </div>}
      {traceResult?.error && <p className="error-text">{traceResult.error}</p>}
      {step && type !== 'variables' && (
        <div className="viz-space">
          {type === 'array' && <ArrayVisualizer step={step}
            defaultInput={Array.isArray(traceResult?.input) ? undefined : traceResult?.input} />}
          {type === 'linked_list' && <LinkedListVisualizer step={step} />}
          {type === 'recursion_tree' && <RecursionTreeVisualizer step={step} />}
          {type === 'binary_tree' && <BinaryTreeVisualizer step={step} />}
        </div>
      )}
      {step && type === 'variables' ? (
        <>
          <ProgramTrace step={step} previous={steps[currentStepIndex - 1]} script={script} />
          <details className="result-details"><summary>调用栈与变量详情</summary><VariableWatch step={step} /></details>
        </>
      ) : <VariableWatch step={step} />}
    </div>
  );
}
