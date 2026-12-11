import type { TraceStep } from '../types';

export function VariableWatch({ step }: { step: TraceStep | null }) {
  const entries = Object.entries(step?.locals ?? {});
  const stack = step?.call_stack ?? [];
  return (
    <div className="trace-values">
      <div>
        <h4>局部变量</h4>
        {entries.length ? (
          <dl>{entries.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{JSON.stringify(value)}</dd></div>)}</dl>
        ) : <p className="muted">这一帧没有可显示的变量。</p>}
      </div>
      {stack.length > 0 && <details><summary>调用栈 <span>{stack.length}</span></summary>
        <ol>{[...stack].reverse().map((frame, index) => <li key={index}>{frame}</li>)}</ol>
      </details>}
    </div>
  );
}
