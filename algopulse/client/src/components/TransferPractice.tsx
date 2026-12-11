import { useEffect, useRef, useState } from 'react';
import type { TransferChallenge } from '../types';
import type { TransferNote } from '../studyHistory';
import { VisibleValue } from './VisibleValue';

export interface TransferResult {
  expected: unknown;
  actual: unknown;
  programPassed: boolean;
  methodError?: string | null;
}

interface Props {
  exercise: TransferChallenge;
  openRequest: number;
  onCheck: (signal: AbortSignal) => Promise<TransferResult>;
  onChecked: (note: TransferNote) => void;
  onNext: () => void;
}

function sameAnswer(prediction: unknown, expected: unknown): boolean {
  if (prediction === expected) return true;
  if (Array.isArray(prediction) || Array.isArray(expected)) {
    return Array.isArray(prediction) && Array.isArray(expected) && prediction.length === expected.length
      && prediction.every((item, index) => sameAnswer(item, expected[index]));
  }
  if (prediction === null || expected === null || typeof prediction !== 'object' || typeof expected !== 'object') return false;

  const actualFields = Object.entries(prediction);
  const expectedFields = expected as Record<string, unknown>;
  return actualFields.length === Object.keys(expectedFields).length && actualFields.every(([key, value]) =>
    Object.prototype.hasOwnProperty.call(expectedFields, key) && sameAnswer(value, expectedFields[key]));
}

export function TransferPractice({ exercise, openRequest, onCheck, onChecked, onNext }: Props) {
  const [explanation, setExplanation] = useState('');
  const [prediction, setPrediction] = useState('');
  const [checked, setChecked] = useState<(TransferResult & { predictionPassed: boolean }) | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (openRequest && panel.current) {
      panel.current.open = true;
      panel.current.scrollIntoView({ block: 'nearest' });
      panel.current.querySelector('summary')?.focus({ preventScroll: true });
    }
  }, [openRequest]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (running || checked) return;
    if (!explanation.trim() || !prediction.trim()) {
      setError('先写一句你的推理，再填预测返回值。');
      return;
    }
    let answer: unknown;
    try {
      answer = JSON.parse(prediction);
    } catch {
      setError('请按返回值的格式填写，例如 3 或 [0, 2]。');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setRunning(true);
    try {
      const result = await onCheck(controller.signal);
      if (!controller.signal.aborted) {
        const predictionPassed = sameAnswer(answer, result.expected);
        setChecked({ ...result, predictionPassed });
        onChecked({ input: exercise.input, explanation: explanation.trim(), prediction: prediction.trim(),
          predictionPassed, programPassed: result.programPassed });
      }
    } catch {
      if (!controller.signal.aborted) setError('暂时无法核对这个变式，稍后可重试。');
    } finally {
      if (!controller.signal.aborted) setRunning(false);
    }
  }

  return (
    <details ref={panel} className="result-details transfer-practice">
      <summary>通过后试一题变式</summary>
      <form onSubmit={submit}>
        <div className="observed-state">
          <h4>新的输入</h4>
          <VisibleValue value={exercise.input} />
        </div>
        <p className="field-help">{exercise.question}</p>
        <label>我的推理
          <textarea value={explanation} onChange={(event) => setExplanation(event.target.value)} rows={2}
            disabled={running || !!checked} maxLength={700} placeholder="写出关键一步怎样影响结果。" />
        </label>
        <label>预测返回值
          <input value={prediction} onChange={(event) => setPrediction(event.target.value)}
            disabled={running || !!checked} maxLength={300} placeholder="例如 3 或 [0, 2]" />
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        {!checked && <button className="quiet-button" type="submit" disabled={running}>
          {running ? '正在核对…' : '核对变式'}
        </button>}
        {checked && (
          <div className="observed-state">
            <p className={checked.predictionPassed ? 'positive' : 'error-text'}>
              {checked.predictionPassed ? '预测正确' : '预测有偏差'}，{checked.programPassed ? '程序通过变式' : '程序未通过变式'}
            </p>
            {checked.methodError && <p className="error-text">{checked.methodError}</p>}
            <dl className="output-grid">
              <div><dt>参考返回值</dt><dd><VisibleValue value={checked.expected} /></dd></div>
              <div><dt>程序实际返回值</dt><dd><VisibleValue value={checked.actual} /></dd></div>
            </dl>
            <p className="field-help">对照结果回看自己的推理。平台核对返回值，推理由你自己复盘。</p>
            <button type="button" className="text-action" onClick={onNext}>再试一组新输入</button>
          </div>
        )}
      </form>
    </details>
  );
}
