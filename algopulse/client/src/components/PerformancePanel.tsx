import { useCallback, useEffect, useRef, useState } from 'react';
import { ChartNoAxesColumnIncreasing, Clock3, Cpu } from 'lucide-react';
import type { PerformanceReport } from '../services/api';
import type { Analysis } from '../types';
import './performancePanel.css';

function asTime(value: number) {
  return value < .1 ? `${(value * 1000).toFixed(1)} µs` : `${value.toFixed(2)} ms`;
}
function asMemory(value: number) {
  if (value < 1024) return `${value} B`;
  return value < 1024 ** 2 ? `${(value / 1024).toFixed(1)} KiB` : `${(value / 1024 ** 2).toFixed(2)} MiB`;
}

type Measurement = { analysis: Analysis; data?: PerformanceReport; error?: string; running: boolean };

export function usePerformanceMeasurement(analysis: Analysis | null, measure?: (signal: AbortSignal) => Promise<PerformanceReport>) {
  const [state, setState] = useState<Measurement>();
  const pending = useRef<AbortController>();
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const enabled = Boolean(measure);

  const run = useCallback(async () => {
    const currentMeasure = measureRef.current;
    if (!analysis || !currentMeasure) return;
    const controller = new AbortController();
    pending.current?.abort();
    pending.current = controller;
    setState({ analysis, running: true });
    try {
      const data = await currentMeasure(controller.signal);
      if (!controller.signal.aborted) setState({ analysis, data, running: false });
    } catch (cause) {
      if (!controller.signal.aborted) setState({ analysis, running: false,
        error: cause instanceof Error ? cause.message : '测量暂时不可用。' });
    }
  }, [analysis]);
  useEffect(() => {
    if (!enabled) return;
    const frame = requestAnimationFrame(() => void run());
    return () => {
      cancelAnimationFrame(frame);
      pending.current?.abort();
    };
  }, [enabled, run]);

  return { data: state?.analysis === analysis ? state?.data : undefined,
    error: state?.analysis === analysis ? state?.error : undefined,
    running: enabled && (state?.analysis !== analysis || Boolean(state?.running)), run };
}

export function PerformancePanel({ data, error, running, run }: ReturnType<typeof usePerformanceMeasurement>) {
  const [metric, setMetric] = useState<'time' | 'memory'>('time');
  const samples = data?.samples ?? [];
  const values = samples.map((sample) => metric === 'time' ? sample.time_ms : sample.python_bytes);
  const largest = Math.max(0, ...values);
  const format = metric === 'time' ? asTime : asMemory;
  return (
    <details className="result-details performance-panel" open>
      <summary>性能与复杂度</summary>
      <div className="performance-content">
        <button type="button" className="quiet-button" disabled={running} onClick={() => void run()}>
          <ChartNoAxesColumnIncreasing size={14} />{running ? '正在测量…' : data ? '重新测量' : '测量当前程序'}
        </button>
        {error && <p role="alert" className="error-text">{error}</p>}
        {data && <>
          {samples.length > 0 ? <>
            <div className="performance-metrics" role="group" aria-label="选择性能指标">
              <button type="button" aria-pressed={metric === 'time'} onClick={() => setMetric('time')}>
                <span><Clock3 size={14} />执行用时</span><strong>{asTime(Math.max(...samples.map((row) => row.time_ms)))}</strong>
              </button>
              <button type="button" aria-pressed={metric === 'memory'} onClick={() => setMetric('memory')}>
                <span><Cpu size={14} />峰值内存</span><strong>{asMemory(Math.max(...samples.map((row) => row.python_bytes)))}</strong>
              </button>
            </div>
            <figure className="performance-plot">
              <figcaption>{samples.every((row) => row.size !== null) ? '按输入规模 n 排列' : '按测试用例排列'}<span>成功测量 {samples.length} / {data.requested} 组</span></figcaption>
              <div className="performance-axis">
                <div className="performance-ticks"><span>{format(largest)}</span><span>{format(largest / 2)}</span><span>0</span></div>
                <ul className="performance-bars" aria-label={metric === 'time' ? '各组用时' : '各组峰值内存'}>
                  {samples.map((sample, index) => {
                    const label = sample.size === null ? `用例 ${sample.index}` : `n = ${sample.size}`;
                    return <li key={sample.index} title={`${label}，${format(values[index])}`}>
                      <span style={{ height: largest ? `${(100 * values[index]) / largest}%` : '0%' }} aria-hidden="true" />
                      <small aria-label={`${label}，${format(values[index])}`}>{sample.size ?? sample.index}</small>
                    </li>;
                  })}
                </ul>
              </div>
            </figure>
            <p className="field-help">用时取每组 3 次运行的中位数。内存是执行期间 Python 分配的峰值，包含运行监控开销。上方数字为各组中的最高值。</p>
          </> : <p className="field-help">没有可完成测量的输入。</p>}
          {data.reference && <div className="performance-reference">
            <h4>题库参考解法的复杂度</h4>
            <div><code>时间 {data.reference[0]}</code><code>空间 {data.reference[1]}</code></div>
            <p>{data.reference[2]}</p>
          </div>}
        </>}
      </div>
    </details>
  );
}
