type Dictionary = Record<string, unknown>;

export function record(value: unknown): Dictionary | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Dictionary : null;
}

export function runOptions(value: unknown) {
  return record(record(value)?.$run);
}

export function scriptInput(value: unknown): boolean {
  return runOptions(value)?.mode === 'script';
}

export function scriptOutput(value: unknown): string | undefined {
  const captured = record(value);
  return typeof captured?.stdout === 'string' && record(captured.files) ? captured.stdout : undefined;
}

export function presentInput(value: unknown): string {
  if (scriptInput(value)) {
    const options = runOptions(value);
    return typeof options?.stdin === 'string' ? options.stdin : '';
  }
  return JSON.stringify(value) ?? '—';
}
