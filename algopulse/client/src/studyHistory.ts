import type { DiagnoseResult, JsonInput, TestCaseResult } from './types';
import type { EditSummary } from './editTracking';

export const HISTORY_KEY = 'algopulse_practice_v1';
export const HISTORY_LIMIT = 8;

interface CaseNote {
  input: JsonInput;
  id?: string;
  expected: string;
  actual: string;
  methodError?: string;
  source?: TestCaseResult['source'];
  passed: boolean;
}

export interface TransferNote {
  input: JsonInput;
  explanation: string;
  prediction: string;
  predictionPassed: boolean;
  programPassed: boolean;
}

export interface Attempt {
  number: number;
  code: string;
  passed: number;
  total: number;
  title: string;
  diagnosisKind?: string;
  structureId?: string;
  entryPoint?: string;
  checks?: Record<string, boolean>;
  editing?: EditSummary;
  failure?: CaseNote;
  reviewed?: CaseNote;
  line?: number;
  watched?: boolean;
  inspectedFailure?: boolean;
  pinnedFrame?: { line: number; step: number; corroborated?: boolean };
  hints?: string[];
  hypothesis?: string;
  hypothesisFrame?: number;
  hypothesisRecordedAfter?: number;
  transfer?: TransferNote;
}

function snapshot(test: TestCaseResult | null | undefined): CaseNote | undefined {
  if (!test) return;
  return {
    input: test.input, id: test.case_id, expected: (JSON.stringify(test.expected) ?? '未记录').slice(0, 450),
    actual: (test.error || JSON.stringify(test.actual) || '未记录').slice(0, 450),
    methodError: test.method_error ?? undefined,
    source: test.source, passed: test.passed,
  };
}

export function recordAttempt(number: number, code: string, report: DiagnoseResult, editing?: EditSummary, entryPoint?: string): Attempt {
  const checks: Record<string, boolean> = {};
  for (const item of [...report.test_results, report.review_case, report.minimal_counterexample]) {
    if (item?.case_id) checks[item.case_id] = (checks[item.case_id] ?? true) && item.passed;
  }
  return {
    number, code, passed: report.passed_count, total: report.total_count,
    title: report.diagnosis?.diagnosis_title ?? '运行结束',
    diagnosisKind: report.diagnosis?.bug_type, editing, checks, entryPoint, structureId: report.structure_id ?? undefined,
    failure: snapshot(report.minimal_counterexample), reviewed: snapshot(report.review_case),
    line: report.diagnosis?.root_cause?.line ?? report.diagnosis?.evidence?.line ?? undefined,
  };
}

export function previousFailure(attempts: Attempt[]) {
  for (const attempt of [...attempts].reverse()) {
    if (attempt.total > 0 && attempt.passed === attempt.total) break;
    if (attempt.failure && attempt.failure.source !== 'user') return attempt.failure.input;
    if (attempt.reviewed?.passed) break;
  }
}

export function diffLines(before: string, after: string) {
  const left = before.split('\n');
  const right = after.split('\n');
  let start = 0;
  const commonLength = Math.min(left.length, right.length);
  while (start < commonLength && left[start] === right[start]) start++;
  if (start === left.length && start === right.length) return null;
  let suffix = 0;
  while (suffix < commonLength - start && left[left.length - suffix - 1] === right[right.length - suffix - 1]) suffix++;
  return { start: start + 1, before: left.slice(start, left.length - suffix), after: right.slice(start, right.length - suffix) };
}
