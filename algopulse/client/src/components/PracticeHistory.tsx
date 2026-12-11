import { diffLines, HISTORY_LIMIT, type Attempt } from '../studyHistory';
import { presentInput } from './runPresentation';

interface Props {
  attempts: Attempt[];
  stored: boolean;
  expanded?: boolean;
}

export function PracticeHistory({ attempts, stored, expanded = false }: Props) {
  const latest = attempts[attempts.length - 1];
  return (
    <details className="glass practice-history" open={expanded || undefined}>
      <summary>练习过程{latest ? <span>最近 {attempts.length} 次运行</span> : null}</summary>
      <p className="field-help">{stored ? `此浏览器保留本题最近 ${HISTORY_LIMIT} 次练习运行。` : '浏览器存储不可用，本页关闭后将丢失记录。'}</p>
      {!latest && <p className="muted">运行代码后，这里会记录错误、修改和再次验证。</p>}
      <div className="practice-history-records">{attempts.map((attempt, index) => {
        const previous = attempts[index - 1];
        const changed = previous && diffLines(previous.code, attempt.code);
        return (
          <article className="practice-attempt" key={attempt.number}>
            <header>
              <h3>第 {attempt.number} 次运行</h3>
              <span>{attempt.total ? `通过 ${attempt.passed} / ${attempt.total}` : attempt.title?.replace(' \u00b7 未验证', '（未验证）')}</span>
            </header>
            {attempt.failure && <div className="practice-case">
              <p>失败输入 <code>{presentInput(attempt.failure.input)}</code></p>
              <p>预期 <code>{attempt.failure.expected}</code>，实际 <code>{attempt.failure.actual}</code></p>
              {attempt.failure.methodError && <p className="error-text">{attempt.failure.methodError}</p>}
            </div>}
            {attempt.hypothesis && <div className="practice-judgment">
              <h4>{(attempt.hypothesisRecordedAfter ?? attempt.number) > attempt.number ? '复盘判断' : '当时的判断'}</h4>
              <p>{attempt.hypothesis}</p>
            </div>}
            {attempt.reviewed && <div className="practice-case">
              <p className={attempt.reviewed.passed ? 'positive' : 'error-text'}>{attempt.reviewed.passed ? '先前的失败用例已通过' : '先前的失败用例仍未通过'} <code>{presentInput(attempt.reviewed.input)}</code></p>
              <p>预期 <code>{attempt.reviewed.expected}</code>，实际 <code>{attempt.reviewed.actual}</code></p>
              {attempt.reviewed.methodError && <p className="error-text">{attempt.reviewed.methodError}</p>}
            </div>}
            {attempt.line && <p>当时的排查位置：第 {attempt.line} 行</p>}
            {attempt.watched && <p>查看了执行动画</p>}
            {attempt.pinnedFrame && <p>记录的线索：第 {attempt.pinnedFrame.line} 行，第 {attempt.pinnedFrame.step + 1} 步</p>}
            {!!attempt.hints?.length && <details className="result-details"><summary>收到的调试提示</summary>
              {attempt.hints.map((hint) => <p key={hint}>{hint}</p>)}
            </details>}
            {changed && <details className="result-details">
              <summary>与上次运行相比的代码变化（第 {changed.start} 行起）</summary>
              <div className="practice-diff">
                <div><h4>修改前</h4><pre>{changed.before.join('\n') || '此处为空'}</pre></div>
                <div><h4>修改后</h4><pre>{changed.after.join('\n') || '此处为空'}</pre></div>
              </div>
            </details>}
            {!previous && <details className="result-details"><summary>运行时的代码</summary><pre>{attempt.code}</pre></details>}
            {previous && !changed && <p>沿用上次运行的代码</p>}
            {attempt.transfer && <div className="practice-case">
              <p>变式输入 <code>{presentInput(attempt.transfer.input)}</code></p>
              <p>我的推理：{attempt.transfer.explanation}</p>
              <p>我的预测 <code>{attempt.transfer.prediction}</code>（{attempt.transfer.predictionPassed ? '预测正确' : '预测有偏差'}，{attempt.transfer.programPassed ? '程序通过变式' : '程序未通过变式'}）</p>
            </div>}
          </article>
        );
      }).reverse()}</div>
    </details>
  );
}
