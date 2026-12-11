import { useEffect, useRef } from 'react';
import type { TraceStep } from '../types';
import { StateTable, VisibleValue } from './VisibleValue';

export function ProgramTrace({ step, previous, script }: { step: TraceStep; previous?: TraceStep; script: boolean }) {
  const consoleRef = useRef<HTMLPreElement>(null);
  const state = step.state ?? {};
  const locals = Object.entries(step.locals).filter(([key]) => !(key in state)).slice(0, 8);
  useEffect(() => {
    const console = consoleRef.current;
    if (console) console.scrollTop = console.scrollHeight;
  }, [step.stdout]);

  return (
    <div className="program-trace">
      <StateTable state={state} previous={previous?.state} watch />
      {(script || step.stdout) && (
        <section className="console-frame" aria-label="输出回放">
          <h4>输出回放</h4>
          <pre ref={consoleRef} className="program-console" tabIndex={0}>{step.stdout || '等待程序输出…'}</pre>
          {step.last_input !== undefined && (
            <p className="input-echo value-changed">读入 <span>{step.last_input || '空行'}</span></p>
          )}
        </section>
      )}
      {locals.length > 0 && (
        <section className="observed-state" aria-label="当前变量">
          <h4>当前变量</h4>
          {locals.map(([name, value]) => (
            <div className="observed-field" key={name}>
              <span className="observed-label">{name}</span>
              <VisibleValue value={value} previous={previous?.locals[name]} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
