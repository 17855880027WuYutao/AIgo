import type { Attempt } from './studyHistory';

type Level = 1 | 2 | 3;
interface Observation { level: Level | 4; detail: string; run: number; label?: string; sourceInput?: string }
export const MAX_EVIDENCE_STAGE = 4;

const axes = [
  { id: 'trace', label: '找线索', prompt: '在出错的执行动画里找一处可疑状态，把那一步标记下来。',
    stages: ['已查轨迹或提示', '已标记线索', '线索与运行吻合'] },
  { id: 'hypothesis', label: '判断原因', prompt: '解释为什么这次的实际结果和预期不同，再用同一组输入复测。',
    stages: ['已保存推测', '判断关联了线索', '已用原输入检验'] },
  { id: 'revision', label: '看修改', prompt: '改完代码再跑一次，看看原来出错的输入是否通过。',
    stages: ['修改后仍出错', '原失败输入已通过', '其他失败输入也通过'] },
  { id: 'regression', label: '验证结果', prompt: '先运行带期望结果的用例，修改后再用这些用例核对。',
    stages: ['已开始复测', '旧通过用例已核对', '原输入和旧例均通过'] },
  { id: 'transfer', label: '试新输入', prompt: '换一组输入，先自己预测结果，再运行核对。',
    stages: ['两项均有偏差', '有一项已通过', '预测和运行均通过'] },
] as const;

type AxisId = typeof axes[number]['id'];
export type AssessmentAxis = typeof axes[number] & { observation?: Observation; samples: number; spread?: string };

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return '{' + Object.keys(record).sort().map((key) => JSON.stringify(key) + ':' + stableJson(record[key])).join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

function separateEpisodes(attempts: Attempt[]) {
  const collected = new Set<string>();
  const episodes: { baseline: Attempt; caseId: string; sample: Attempt[]; candidate?: Attempt }[] = [];
  let start = 0;
  while (start < attempts.length) {
    const baseline = attempts[start];
    const caseId = baseline.failure?.id;
    if (!caseId || collected.has(caseId) || !baseline.structureId) { start++; continue; }
    const changedAndChecked = (attempt: Attempt) => attempt.structureId && attempt.structureId !== baseline.structureId
      && typeof attempt.checks?.[caseId] === 'boolean';
    const resolvedAt = attempts.findIndex((attempt, index) => index > start && changedAndChecked(attempt) && attempt.checks?.[caseId]);
    const end = resolvedAt < 0 ? attempts.length - 1 : resolvedAt;
    const sample = attempts.slice(start, end + 1);
    const candidate = sample.slice(1).reverse().find(changedAndChecked);
    episodes.push({ baseline, caseId, sample, candidate });
    collected.add(caseId);
    // A repair can uncover a different failure in the same test run.
    start = resolvedAt >= 0 && attempts[end].failure?.id !== caseId ? end : end + 1;
  }
  return episodes;
}

export function assessPractice(attempts: Attempt[]): AssessmentAxis[] {
  const observations: Record<AxisId, Observation[]> = { trace: [], hypothesis: [], revision: [], regression: [], transfer: [] };
  const append = (axis: AxisId, level: Level, run: number, detail: string, sourceInput: string) =>
    observations[axis].push({ level, run, detail, sourceInput });
  const workspaces = new Map<string, Attempt[]>();
  const lastVerified = [...attempts].reverse().find(({ diagnosisKind, passed, total }) =>
    diagnosisKind === 'PASSED' && total > 0 && passed === total);
  for (const attempt of attempts) {
    const key = attempt.entryPoint ?? '';
    const group = workspaces.get(key) ?? [];
    group.push(attempt);
    workspaces.set(key, group);
  }
  for (const runs of workspaces.values()) {
    for (const { baseline, caseId, sample, candidate } of separateEpisodes(runs)) {
      const baselineInput = stableJson(baseline.failure?.input);
      // The runner can pick a different failing input before the original one is fixed.
      const related = sample.filter((attempt) => attempt.failure?.id && (attempt.failure.id === caseId
        || attempt.checks?.[caseId] !== true)).reverse();
      const pinned = related.find((attempt) => attempt.pinnedFrame?.corroborated)
        ?? related.find((attempt) => attempt.pinnedFrame);
      const sought = related.find((attempt) => attempt.inspectedFailure || attempt.watched || attempt.hints?.length);
      if (pinned?.pinnedFrame) {
        const { corroborated, line, step } = pinned.pinnedFrame;
        append('trace', corroborated ? 3 : 2, pinned.number, `标记了第 ${step + 1} 步（代码第 ${line} 行）${corroborated ? '，与本次运行的排查证据相符' : ''}。`,
          stableJson(pinned.failure?.input));
      } else if (sought) {
        append('trace', 1, sought.number, sought.inspectedFailure ? '打开了与失败输入对应的执行轨迹。' : '查看了运行轨迹或请求了提示。',
          stableJson(sought.failure?.input));
      }

      const prediction = related.find((attempt) => attempt.hypothesis && attempt.hypothesisFrame !== undefined);
      const note = prediction ?? related.find((attempt) => attempt.hypothesis);
      if (note) {
        const hypothesisCase = prediction?.failure?.id;
        const tested = prediction && hypothesisCase ? [...sample].reverse().find((attempt) =>
          attempt.number > (prediction.hypothesisRecordedAfter ?? prediction.number)
          && attempt.structureId && attempt.structureId !== prediction.structureId
          && typeof attempt.checks?.[hypothesisCase] === 'boolean') : undefined;
        append('hypothesis', tested ? 3 : prediction ? 2 : 1, tested?.number ?? note.number,
          tested && hypothesisCase ? `先关联轨迹证据，再用修改后的代码复测对应的失败输入。结果${tested.checks?.[hypothesisCase] ? '通过' : '仍失败'}。`
            : prediction ? `判断关联了失败轨迹的第 ${(prediction.hypothesisFrame ?? 0) + 1} 步。` : '已记录你的想法，关联失败轨迹后可以用原输入复测。',
          stableJson(note.failure?.input));
      }

      if (!candidate?.checks || typeof candidate.checks[caseId] !== 'boolean') continue;
      const prior = Object.entries(baseline.checks ?? {});
      const fixed = candidate.checks[caseId];
      const others = prior.filter(([id, passed]) => id !== caseId && !passed && candidate.checks?.[id] === true).length;
      append('revision', fixed ? (others ? 3 : 2) : 1, candidate.number,
        fixed ? (others ? `原反例及 ${others} 条此前失败的用例通过。` : '程序结构有变化，原反例通过。')
          : '程序结构有变化，原反例仍失败。', baselineInput);

      const priorPasses = prior.filter(([, passed]) => passed);
      const retested = priorPasses.filter(([id]) => typeof candidate.checks?.[id] === 'boolean');
      const regressions = retested.filter(([id]) => !candidate.checks?.[id]).length;
      const level = regressions || !retested.length ? 1 : fixed && retested.length === priorPasses.length ? 3 : 2;
      append('regression', level, candidate.number, regressions ? `${regressions} 条此前通过的用例复测失败。`
        : retested.length ? `此前通过的用例复测了 ${retested.length} / ${priorPasses.length} 条，均通过。`
          : '已复测原反例，仍缺少可比的旧通过用例。', baselineInput);
    }

    const seenVariants = new Set<string>();
    for (const attempt of runs) {
      const transfer = attempt.transfer;
      if (!transfer || !attempt.structureId) continue;
      const key = stableJson(transfer.input);
      if (seenVariants.has(key)) continue;
      seenVariants.add(key);
      const { predictionPassed, programPassed } = transfer;
      const level = predictionPassed && programPassed ? 3 : predictionPassed || programPassed ? 2 : 1;
      append('transfer', level, attempt.number, `首次预测${predictionPassed ? '正确' : '有偏差'}，程序${programPassed ? '通过' : '未通过'}变式。`, key);
    }
  }

  return axes.map((axis) => {
    const items = observations[axis.id].sort((a, b) => a.level - b.level || b.run - a.run);
    if (axis.id === 'regression' && !items.length && lastVerified) {
      return { ...axis, samples: 1, observation: { level: 1, label: '测试已通过',
        run: lastVerified.number, detail: `已通过 ${lastVerified.total} 条用例，可以把结果留作后续修改的对照。` } };
    }
    const halfway = items[Math.floor((items.length - 1) / 2)]?.level;
    const representative = items.find((item) => item.level === halfway);
    const confirmations = new Set(items.filter((item) => item.level === 3).map((item) => item.sourceInput)).size;
    const observation: Observation | undefined = representative?.level === 3 && confirmations >= 2
      ? { ...representative, level: 4, label: '已在多个案例验证',
        detail: `${confirmations} 个不同案例达到确认标准。${representative.detail}` }
      : representative;
    const low = items[0]?.level;
    const high = items[items.length - 1]?.level;
    return { ...axis, samples: items.length, observation, spread: low !== high ? `${low}–${high} 阶` : undefined };
  });
}
