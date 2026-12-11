import { useEffect, useRef, useState } from 'react';
import { pythonLanguage } from '@codemirror/lang-python';
import { X } from 'lucide-react';
import { runOptions } from './runPresentation';
import type { EditTracking } from '../editTracking';

export interface Draft {
  code: string;
  input: string;
  tests?: string;
  entryPoint?: string;
  referenceCode?: string;
  editing?: EditTracking;
  sampleProblemId?: string;
  result?: { passed: number; total: number };
}

function readOptions(input: string) {
  try { return runOptions(JSON.parse(input)); }
  catch { return null; }
}

function scriptConfig(input: string, stdin: string) {
  const options = { ...readOptions(input), mode: 'script', stdin };
  return { $run: { ...options, args: undefined, bindings: undefined } };
}

function looksLikeScript(code: string) {
  const program = pythonLanguage.parser.parse(code).topNode;
  const functions = new Set<string>();
  let hasContent = false;
  for (let node = program.firstChild; node; node = node.nextSibling) {
    if (node.type.isError || node.name === 'Comment') continue;
    hasContent = true;
    const definition = node.name === 'DecoratedStatement' ? node.getChild('FunctionDefinition') : node;
    const name = definition?.name === 'FunctionDefinition' ? definition.getChild('VariableName') : null;
    if (name) functions.add(code.slice(name.from, name.to).normalize('NFKC'));
  }
  if (!hasContent) return false;
  if (!functions.size || /__name__\s*==\s*["']__main__["']|["']__main__["']\s*==\s*__name__/.test(code)) return true;

  const entries = new Set(['input', ...[...functions].filter((name) => functions.size === 1 || name === 'main' || name === 'solve')]);
  let startsAtModuleLevel = false;
  program.cursor().iterate((node) => {
    if (startsAtModuleLevel || ['FunctionDefinition', 'ClassDefinition', 'LambdaExpression'].includes(node.name)) return false;
    const target = node.name === 'CallExpression' ? node.node.firstChild : null;
    if (target?.name === 'VariableName' && entries.has(code.slice(target.from, target.to).normalize('NFKC'))) startsAtModuleLevel = true;
  });
  return startsAtModuleLevel;
}

export function InputSettings({
  draft, custom, scriptHint, functionInput, onClose, onSave,
}: {
  draft: Draft; custom: boolean; scriptHint: boolean;
  functionInput?: string;
  onClose: () => void; onSave: (draft: Draft) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const initial = readOptions(draft.input);
  const preparingFunction = functionInput !== undefined;
  const [input, setInput] = useState(() => preparingFunction
    ? JSON.stringify({ $run: { ...initial, mode: 'function', args: {} } }, null, 2) : draft.input);
  const [stdin, setStdin] = useState(typeof initial?.stdin === 'string' ? initial.stdin : '');
  const [simple, setSimple] = useState(() => !preparingFunction && custom && (initial
    ? initial.mode === 'script'
    : scriptHint || (!draft.entryPoint?.trim() && looksLikeScript(draft.code))));
  const [tests, setTests] = useState(draft.tests ?? '');
  const [expected, setExpected] = useState<string | null>(null);
  const [referenceCode, setReferenceCode] = useState(draft.referenceCode ?? '');
  const [entryPoint, setEntryPoint] = useState(functionInput ?? draft.entryPoint ?? '');
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  function addOutputCase(cases: unknown[]) {
    if (expected === null) return cases;
    const test = {
      input: scriptConfig(input, stdin),
      expected: { stdout: expected.replace(/\r\n?/g, '\n'), files: {} },
    };
    const key = JSON.stringify(test);
    return cases.some((saved) => JSON.stringify(saved) === key) ? cases : [...cases, test];
  }

  function toggleMode() {
    setError('');
    try {
      if (simple) {
        setInput(JSON.stringify(scriptConfig(input, stdin), null, 2));
        if (expected !== null) {
          setTests(JSON.stringify(addOutputCase(JSON.parse(tests.trim() || '[]')), null, 2));
          setExpected(null);
        }
      } else {
        const options = readOptions(input);
        if (typeof options?.stdin === 'string') setStdin(options.stdin);
      }
      setSimple(!simple);
    } catch {
      setError('请先修正 JSON 格式，再切换输入方式。');
    }
  }

  function save() {
    try {
      const value = simple ? scriptConfig(input, stdin) : JSON.parse(input);
      if (!value || typeof value !== 'object') throw new Error('运行输入应为 JSON 对象或数组。');
      const stored = JSON.parse(tests.trim() || '[]');
      if (!Array.isArray(stored)) throw new Error('测试用例应为 JSON 数组。');
      const cases = simple ? addOutputCase(stored) : stored;
      if (cases.length > 12 || cases.some((test) =>
        !test || typeof test !== 'object' || !Object.prototype.hasOwnProperty.call(test, 'input')
        || !Object.prototype.hasOwnProperty.call(test, 'expected'))) {
        throw new Error('用例应包含 input 和 expected，最多 12 条。');
      }
      if (!simple && entryPoint.trim() && !/^[_\p{L}][_\p{L}\p{N}]*$/u.test(entryPoint.trim())) {
        throw new Error('入口函数名应为有效的 Python 标识符。');
      }
      onSave({
        ...draft, sampleProblemId: undefined, input: simple ? JSON.stringify(value, null, 2) : input,
        tests: expected !== null ? JSON.stringify(cases, null, 2) : tests,
        entryPoint: simple ? '' : entryPoint.trim(), referenceCode: referenceCode.trim(),
      });
    } catch (cause) {
      setError(cause instanceof SyntaxError ? 'JSON 格式有误，请检查双引号、逗号和括号。' : (cause as Error).message);
    }
  }

  const savedCases = (() => {
    try { const list = JSON.parse(tests.trim() || '[]'); return Array.isArray(list) ? list.length : 0; }
    catch { return 0; }
  })();

  return (
    <dialog ref={dialog} className="glass modal" onCancel={onClose} aria-labelledby="input-title">
      <form onSubmit={(event) => { event.preventDefault(); save(); }}>
        <div className="modal-header">
          <h2 id="input-title">输入与用例</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="关闭输入设置"><X size={20} /></button>
        </div>
        {simple ? (
          <>
            <label>逐行输入
              <textarea rows={8} value={stdin} onChange={(event) => setStdin(event.target.value)}
                spellCheck={false} placeholder={'一行填写一个回答\n可以粘贴多行输入'} />
            </label>
            <p className="field-help">直接填写内容，一行对应一次输入。可以一次粘贴多行。</p>
            <details className="reference-settings">
              <summary>核对程序输出{savedCases > 0 ? `（已有 ${savedCases} 条用例）` : '（选填）'}</summary>
              <label>期望输出
                <textarea rows={4} value={expected ?? ''} onChange={(event) => setExpected(event.target.value)}
                  spellCheck={false} placeholder="粘贴这组输入应产生的完整输出" />
              </label>
              <p className="field-help">应用时用当前输入与期望输出保存一条测试。比对用运行结果中的原始输出。</p>
            </details>
          </>
        ) : (
          <>
            {custom && <label>入口函数 <span className="muted">选填</span><input value={entryPoint} onChange={(event) => setEntryPoint(event.target.value)}
              placeholder="自动识别单个函数，或默认使用 solve" spellCheck={false} /></label>}
            <label>运行参数
              <textarea rows={4} value={input} onChange={(event) => setInput(event.target.value)} spellCheck={false} />
            </label>
            <p className="field-help">{custom ? '对象按参数名传入，数组按位置传入。' : '该输入用于回放，系统也会用参考实现验证它。'}</p>
            <details className="reference-settings" open={savedCases > 0 || undefined}>
              <summary>附加测试用例{savedCases > 0 ? `（${savedCases}）` : ''}</summary>
              <label>用例 JSON
                <textarea rows={4} value={tests} onChange={(event) => setTests(event.target.value)} spellCheck={false}
                  placeholder='[{ "input": {}, "expected": 0 }]' />
              </label>
            </details>
            {custom && (
              <details className="reference-settings">
                <summary>用参考实现生成更多用例</summary>
                <label>参考代码
                  <textarea rows={5} value={referenceCode} onChange={(event) => setReferenceCode(event.target.value)}
                    spellCheck={false} placeholder="选填。请使用相同的入口函数名和参数。" />
                </label>
                <p className="field-help">系统会变换当前参数并运行参考实现，用它的返回值作为期望结果。</p>
              </details>
            )}
          </>
        )}
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="modal-footer">
          {custom && <button className="text-action input-mode-switch" type="button" onClick={toggleMode}>
            {simple ? '高级设置（JSON）' : '切换到逐行输入'}
          </button>}
          <button className="primary-button" type="submit">应用</button>
        </div>
      </form>
    </dialog>
  );
}
