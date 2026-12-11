import { invertedEffects } from '@codemirror/commands';
import { StateEffect, StateField, Transaction } from '@codemirror/state';

type Origin = 'direct' | 'paste' | 'other' | 'unknown';
interface Span { end: number; origin: Origin }

export interface EditTracking {
  spans: Span[];
  edits: number;
  pastes: number;
}

export type EditSummary = Record<Origin, number> & { edits: number; pastes: number };

function initialTracking(length: number): EditTracking {
  return { spans: length ? [{ end: length, origin: 'unknown' }] : [], edits: 0, pastes: 0 };
}

const restoreSpans = StateEffect.define<Span[]>();

export const editTracking = StateField.define<EditTracking>({
  create: (state) => initialTracking(state.doc.length),
  update(previous, transaction) {
    if (!transaction.docChanged) return previous;
    const restore = [...transaction.effects].reverse().find((effect) => effect.is(restoreSpans));
    if (restore?.is(restoreSpans)) {
      const spans = restore.value;
      return { ...previous, spans: validSpans(spans, transaction.newDoc.length)
        ? spans : initialTracking(transaction.newDoc.length).spans, edits: previous.edits + 1 };
    }

    const pasted = transaction.isUserEvent('input.paste') || transaction.isUserEvent('input.drop');
    const userEvent = transaction.annotation(Transaction.userEvent);
    const origin: Origin = pasted ? 'paste' : transaction.isUserEvent('input.type') ? 'direct'
      : userEvent && !transaction.isUserEvent('undo') && !transaction.isUserEvent('redo') ? 'other' : 'unknown';
    let moved: { from: number; to: number } | undefined;
    if (transaction.isUserEvent('move.drop')) {
      const pieces: { from: number; to: number; text: string }[] = [];
      transaction.changes.iterChanges((from, to, _a, _b, text) => pieces.push({ from, to, text: text.toString() }));
      const removal = pieces.find(({ from, to, text }) => to > from && !text);
      const insert = pieces.find(({ from, to, text }) => from === to && text);
      if (pieces.length === 2 && removal && insert &&
          transaction.startState.sliceDoc(removal.from, removal.to) === insert.text) moved = removal;
    }

    const spans: Span[] = [];
    let oldPosition = 0;
    let oldIndex = 0;
    let newPosition = 0;
    function append(length: number, source: Origin) {
      if (!length) return;
      newPosition += length;
      const last = spans[spans.length - 1];
      if (last?.origin === source) last.end = newPosition;
      else spans.push({ end: newPosition, origin: source });
    }
    function advance(target: number, retain: boolean) {
      while (oldPosition < target) {
        const span = previous.spans[oldIndex];
        const end = Math.min(span.end, target);
        if (retain) append(end - oldPosition, span.origin);
        oldPosition = end;
        if (end === span.end) oldIndex++;
      }
    }
    transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
      advance(from, true);
      advance(to, false);
      if (moved && inserted.length) {
        let start = 0;
        for (const span of previous.spans) {
          append(Math.max(0, Math.min(moved.to, span.end) - Math.max(moved.from, start)), span.origin);
          if (span.end >= moved.to) break;
          start = span.end;
        }
      } else {
        append(inserted.length, origin);
      }
    });
    advance(transaction.startState.doc.length, true);
    return { spans, edits: previous.edits + Number(Boolean(userEvent)), pastes: previous.pastes + Number(pasted) };
  },
});

export const trackHistory = invertedEffects.of((transaction) => transaction.docChanged
  ? [restoreSpans.of(transaction.startState.field(editTracking).spans)] : []);

function validSpans(spans: Span[], length: number) {
  return Array.isArray(spans) && (spans[spans.length - 1]?.end ?? 0) === length && spans.every((span, index) =>
    span && Number.isInteger(span.end) && span.end > (spans[index - 1]?.end ?? 0)
      && ['direct', 'paste', 'other', 'unknown'].includes(span.origin));
}

export function restoreEditTracking(saved: EditTracking | undefined, length: number) {
  return saved && validSpans(saved.spans, length) && Number.isSafeInteger(saved.edits) && saved.edits >= 0
    && Number.isSafeInteger(saved.pastes) && saved.pastes >= 0 ? saved : initialTracking(length);
}

export function summarizeEdits(code: string, saved?: EditTracking): EditSummary {
  const { spans, edits, pastes } = restoreEditTracking(saved, code.length);
  const summary = { direct: 0, paste: 0, other: 0, unknown: 0, edits, pastes };
  let start = 0;
  for (const span of spans) {
    summary[span.origin] += Array.from(code.slice(start, span.end).replace(/\s/gu, '')).length;
    start = span.end;
  }
  return summary;
}
