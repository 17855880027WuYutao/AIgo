import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { askSocraticTutor } from '../services/api';
import type { LlmConfig } from '../types';

export type ReviewComponent = { id: string; name: string; code: string; entry?: string; evidence?: string };
type Review = { blocks: ReviewComponent[]; links?: { from: string; to: string; parameter?: string }[] };

export function BoardTutor({ current, group, model }: { current: Review; group?: Review; model: LlmConfig }) {
  const [scope, setScope] = useState<'single' | 'group'>('single');
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState('');
  const [asking, setAsking] = useState(false);
  const request = useRef<AbortController>();
  const selected = scope === 'group' && group ? group : current;
  const context = JSON.stringify(selected);
  useEffect(() => {
    setReply('');
    setAsking(false);
    return () => request.current?.abort();
  }, [context]);

  async function ask() {
    if (asking || !selected.blocks.length) return;
    const controller = new AbortController();
    request.current = controller;
    setReply('');
    setAsking(true);
    try {
      const answer = await askSocraticTutor({
        problem: {}, code: '', counterexample: null, hintLevel: 1, chatHistory: [], userMessage: question.trim(),
        llmConfig: model, review: selected,
      }, controller.signal);
      if (!controller.signal.aborted) setReply(answer.reply);
    } catch (error) {
      if (!controller.signal.aborted) setReply(error instanceof Error ? error.message : '暂时无法联系助教。');
    } finally {
      if (!controller.signal.aborted) setAsking(false);
    }
  }

  return <form className="board-tutor" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
    {group && <div className="board-tutor-scope" role="group" aria-label="阅读范围">
      <button className="quiet-button" type="button" aria-pressed={scope === 'single'} onClick={() => setScope('single')}>当前函数</button>
      <button className="quiet-button" type="button" aria-pressed={scope === 'group'} onClick={() => setScope('group')}>整组连线</button>
    </div>}
    <p className="board-tutor-context">{selected.blocks.length === 1 ? selected.blocks[0].name
      : `${selected.blocks.length} 个构件，${selected.links?.length ?? 0} 条连线`}</p>
    <textarea aria-label="想问助教的问题" maxLength={700} rows={3} value={question}
      onChange={(event) => setQuestion(event.target.value)} placeholder="想让助教重点看哪里？（选填）" />
    <button className="quiet-button board-tutor-submit" type="submit" disabled={asking || !selected.blocks.length || context.length > 48_000}>
      <Sparkles size={15} />{asking ? '正在读程序…' : '请助教读代码'}
    </button>
    {context.length > 48_000 && <p className="error-text">这组代码太长，请切换到当前函数分开阅读。</p>}
    {reply && <p className="board-tutor-reply" role="status">{reply}</p>}
  </form>;
}
