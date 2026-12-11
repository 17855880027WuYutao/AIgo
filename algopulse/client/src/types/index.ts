export type VisualizerType = 'array' | 'linked_list' | 'recursion_tree' | 'binary_tree' | 'variables';

export interface Problem {
  id: string;
  title: string;
  difficulty: string;
  visualizer: VisualizerType;
  category: string;
  knowledge_tags: string[];
  description: string;
  function_name: string;
  default_input: Record<string, unknown>;
  starter_code: string;
  buggy_preset_code: string;
  reference_code: string;
}

export interface LinkedListNodeData {
  id: string;
  val: number | string;
  next_id: string | null;
}

export interface LinkedListGraph {
  nodes: LinkedListNodeData[];
  pointers: Record<string, string | null>;
}

export interface BinaryTreeNodeData {
  id: string;
  val: number | string;
  is_active: boolean;
  left: BinaryTreeNodeData | null;
  right: BinaryTreeNodeData | null;
}

export interface RecursionNodeData {
  id: string;
  parent_id: string | null;
  func: string;
  args: string;
  ret: unknown;
  line: number;
  status: 'running' | 'done';
}

export interface TraceStep {
  step: number;
  line: number;
  event: 'line' | 'call' | 'return' | 'exception';
  func: string;
  locals: Record<string, unknown>;
  call_stack: string[];
  linked_list: LinkedListGraph | null;
  binary_tree: BinaryTreeNodeData | null;
  recursion_tree: RecursionNodeData[] | null;
  stdout: string;
  state?: Record<string, unknown>;
  input_count?: number;
  last_input?: string;
  explanation: string;
}

export interface TraceResult {
  ok: boolean;
  problem_id?: string;
  visualizer?: VisualizerType;
  input?: JsonInput;
  return_value?: unknown;
  steps: TraceStep[];
  total_steps?: number;
  infinite_loop?: boolean;
  error?: string | null;
  error_type?: string;
  error_line?: number | null;
  input_request?: { prompt: string } | null;
  stdout?: string;
  display_stdout?: string | null;
  files?: Record<string, string>;
  latency_ms?: number;
}

export interface TestCaseResult {
  input: JsonInput;
  case_id?: string;
  source?: 'builtin' | 'generated' | 'user' | 'reduced';
  expected: unknown;
  actual: unknown;
  passed: boolean;
  error?: string | null;
  method_error?: string | null;
  error_line?: number | null;
  infinite_loop?: boolean;
  steps_count?: number;
}

export interface RootCause {
  line: number;
  kind: "reference_check" | "return_check" | "runtime_exception";
  reason: string;
  checked_cases?: number;
  related_lines?: number[];
  structure?: { line: number; label: string }[];
  question?: string | null;
}

export interface TransferChallenge {
  input: JsonInput;
  question: string;
}

export interface CognitiveDiagnosis {
  bug_type: string;
  advisories?: { line: number; message: string }[];
  uncalled_functions?: string[];
  sample_problem_id?: string | null;
  diagnosis_title: string;
  diagnosis_summary: string;
  suspect_line: number | null;
  confidence: number;
  evidence?: Evidence | null;
  root_cause?: RootCause | null;
  execution_influences?: { line: number; step: number; source: string; label: string }[];
  hints: {
    level_1: string;
    level_2: string;
    level_3: string;
  };
}

export interface DiagnoseResult {
  ok: boolean;
  structure_id?: string | null;
  error?: string;
  problem_id?: string;
  passed_count: number;
  total_count: number;
  all_passed?: boolean;
  test_results: TestCaseResult[];
  notes?: string[];
  transfer?: TransferChallenge | null;
  minimal_counterexample: TestCaseResult | null;
  review_case?: TestCaseResult | null;
  diagnosis?: CognitiveDiagnosis;
  latency_ms?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: 'live_llm' | 'local_socratic';
  guardrailTriggered?: boolean;
}

export interface LlmConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export type JsonInput = Record<string, unknown> | unknown[];
export interface SubmittedCase {
  input: JsonInput;
  expected: unknown;
}
export interface Evidence {
  line: number;
  source: string;
  variables: Record<string, unknown>;
  comparison?: Record<string, unknown>;
  step?: number;
}
export interface Analysis {
  ok: boolean;
  error?: string;
  trace: TraceResult;
  failure_trace?: TraceResult | null;
  report: DiagnoseResult;
  entry_point?: string;
}
