import { useEffect, useRef } from 'react';
import { Check, ChevronRight, Focus, GraduationCap, X } from 'lucide-react';
import { TUTORIAL_STEPS, type TutorialStep } from './canvasTutorial';
import './canvasTutorial.css';

const LESSON = {
  pan: ['试试空格抓手', '按住空格，从画布空白处拖一下，松开后切回原工具。触屏可以用左侧的抓手按钮。'],
  group: ['用 Shift 拖框组合', '按住 Shift，从空白处拖框选中「逐个平方」和「统计数量」，再点顶部的「组合」。'],
  connect: ['接上最后一条线', '点「统计数量」右侧的输出，再点「合并成结果」左侧的输入，选择 count。'],
  run: ['运行整组函数', '点左下角的「运行连线」。看看筛出的三个偶数和最后算出的合计。'],
  inspect: ['单独检查平方函数', '选中「逐个平方」，再点左下角的「运行代码」，看看它的返回值为什么和用例不符。'],
  trace: ['看看错在哪一步', '在右侧运行检查器点「动画」，再点「下一步」，看看平方列表是怎么变的。'],
  fix: ['修好平方函数', '把 value + value 改成 value * value，再点「运行代码」验证用例。'],
  verify: ['确认整张画布的结果', '再点「运行连线」。合计应该是 56，数量应该是 3。'],
  done: ['这次算对了', '平方结果是 [4, 16, 36]，合计 56，共 3 个偶数。你可以留在这里继续试，也可以回到自己的画布。'],
} satisfies Record<TutorialStep, [string, string]>;

export function CanvasTutorialWelcome({ first, active, onStart, onClose }: {
  first: boolean; active: boolean; onStart: () => void; onClose: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={modal} className="canvas-tutorial-welcome canvas-surface" aria-labelledby="tutorial-welcome-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <button className="canvas-icon tutorial-close" type="button" aria-label={first ? '跳过新手教程' : '关闭帮助'} onClick={onClose}><X size={17} /></button>
    <span className="tutorial-welcome-icon"><GraduationCap size={23} /></span>
    <h2 id="tutorial-welcome-title">多函数新手教程</h2>
    <p>先练平移和组合，再用四个函数筛偶数、求平方、计数和汇总。跟着提示连线、找错，再修好一处代码。</p>
    <p className="tutorial-privacy">用单独的示例画布练习，原来的代码和批注会保留。</p>
    <div className="tutorial-welcome-actions">
      <button type="button" className="quiet-button" onClick={onClose}>{first ? '先跳过' : active ? '继续当前教程' : '返回画布'}</button>
      <button type="button" className="primary-button" onClick={onStart}>
        {active ? '从头重练' : '开始教程'}<ChevronRight size={16} />
      </button>
    </div>
  </dialog>;
}

export function CanvasTutorialGuide({ step, groupReady, onExit, onLocate }: {
  step: TutorialStep; groupReady: boolean; onExit: () => void; onLocate?: () => void;
}) {
  const [title, description] = step === 'group' && groupReady
    ? ['拖动整个组合', '拖住组合框左上角的名称，把两个构件一起移动。'] : LESSON[step];
  const done = step === 'done';
  const index = done ? TUTORIAL_STEPS.length : TUTORIAL_STEPS.indexOf(step) + 1;
  return <aside className="canvas-tutorial-guide canvas-surface" aria-label="教程步骤">
    <div className="tutorial-step-heading">
      <span>{done ? <><Check size={14} /> 教程完成</> : <><GraduationCap size={15} /> {index} / {TUTORIAL_STEPS.length}</>}</span>
      <button type="button" className="canvas-icon" title="退出教程" aria-label="退出教程" onClick={onExit}><X size={16} /></button>
    </div>
    <div aria-live="polite">
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
    {done ? <button type="button" className="primary-button" onClick={onExit}>返回我的画布<ChevronRight size={15} /></button>
      : onLocate && <button type="button" className="quiet-button" onClick={onLocate}><Focus size={14} />定位构件</button>}
  </aside>;
}
