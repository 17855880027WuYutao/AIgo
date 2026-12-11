import type {
  Analysis, CognitiveDiagnosis, Evidence, JsonInput, LlmConfig, Problem, SubmittedCase, TestCaseResult,
} from '../types';

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请求暂时无法完成。');
  return data as T;
}

export async function fetchProblems(signal?: AbortSignal): Promise<Problem[]> {
  const response = await fetch('/api/problems', { signal });
  const data = await response.json();
  if (!response.ok || !data.ok || !Array.isArray(data.problems)) {
    throw new Error(data.error || '加载题库失败');
  }
  return data.problems;
}

export async function analyzeRun(payload: {
  code: string;
  problemId: string;
  input: JsonInput;
  tests: SubmittedCase[];
  entryPoint: string;
  referenceCode?: string;
  reviewInput?: JsonInput;
  sampleProblemId?: string;
  previousTransferInputs?: JsonInput[];
}, signal?: AbortSignal): Promise<Analysis> {
  const result = await postJson<Analysis>('/api/analyze', payload, signal);
  if (!result.ok) throw new Error(result.error || '无法运行这组输入。');
  return result;
}

export interface PerformanceReport {
  samples: { index: number; size: number | null; time_ms: number; python_bytes: number }[];
  requested: number;
  reference: [time: string, space: string, explanation: string] | null;
}

export function measureRun(payload: {
  code: string; problemId: string; inputs: JsonInput[]; entryPoint: string;
}, signal?: AbortSignal): Promise<PerformanceReport> {
  return postJson('/api/performance', payload, signal);
}

export function askSocraticTutor(payload: {
  problem: Partial<Pick<Problem, 'title' | 'function_name'>>;
  code: string;
  diagnosis?: CognitiveDiagnosis;
  counterexample: TestCaseResult | null;
  hintLevel: number;
  chatHistory: { role: 'user' | 'assistant'; content: string }[];
  userMessage: string;
  annotation?: boolean;
  review?: { blocks: { id: string; name: string; code: string; entry?: string; evidence?: string }[];
    links?: { from: string; to: string; parameter?: string }[] };
  observation?: Evidence;
  llmConfig: LlmConfig;
}, signal?: AbortSignal): Promise<{
  ok: boolean;
  reply: string;
  mode: 'live_llm' | 'local_socratic';
  guardrailTriggered?: boolean;
}> {
  return postJson('/api/tutor', payload, signal);
}

export function testLlmConnection(llmConfig: LlmConfig): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  return postJson('/api/test-llm', llmConfig);
}
