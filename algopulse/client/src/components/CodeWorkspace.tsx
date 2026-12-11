import { useContext, useEffect, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { oneDark } from '@codemirror/theme-one-dark';
import { Decoration, EditorView } from '@codemirror/view';
import { StateField, StateEffect } from '@codemirror/state';
import { editTracking, restoreEditTracking, trackHistory, type EditTracking } from '../editTracking';
import { annotationRanges, CanvasEditorContext } from './canvasMarkups';

interface Lines {
  activeLine: number | null;
  suspectLine: number | null;
}

const highlight = StateEffect.define<Lines>();
const highlightField = StateField.define({
  create: () => Decoration.none,
  update(previous, transaction) {
    const effect = transaction.effects.find((item) => item.is(highlight));
    if (!effect || !effect.is(highlight)) return previous.map(transaction.changes);
    const { doc } = transaction.state;
    const marks = new Map<number, string>();
    for (const [line, style] of [
      [effect.value.suspectLine, 'cm-suspect-bug-line'],
      [effect.value.activeLine, 'cm-active-exec-line'],
    ] as const) {
      if (!line || line > doc.lines) continue;
      marks.set(line, (marks.get(line) ?? '') + ' ' + style);
    }
    return Decoration.set([...marks].map(([line, style]) =>
      Decoration.line({ class: style.trim() }).range(doc.line(line).from)), true);
  },
  provide: (field) => EditorView.decorations.from(field),
});
const extensions = [
  python(), highlightField, EditorView.contentAttributes.of({ 'aria-label': 'Python 代码' }),
];

export function CodeWorkspace({
  code, onChangeCode, activeLine, suspectLine, theme, trackEdits, savedEdits, annotationOwner = 'root', fitContent = false,
}: Lines & {
  code: string; onChangeCode: (value: string, tracking?: EditTracking) => void; theme: 'light' | 'dark';
  trackEdits: boolean; savedEdits?: EditTracking; annotationOwner?: string; fitContent?: boolean;
}) {
  const [editor, setEditor] = useState<EditorView | null>(null);
  const annotations = useContext(CanvasEditorContext);
  const [editorExtensions] = useState(() => [
    ...extensions,
    ...(annotations ? [annotationRanges] : []),
    ...(trackEdits ? [editTracking.init((state) => restoreEditTracking(savedEdits, state.doc.length)), trackHistory] : []),
  ]);
  useEffect(() => {
    if (!editor) return;
    const effects: StateEffect<unknown>[] = [highlight.of({ activeLine, suspectLine })];
    if (activeLine && activeLine <= editor.state.doc.lines) {
      effects.push(EditorView.scrollIntoView(editor.state.doc.line(activeLine).from, { y: 'nearest' }));
    }
    editor.dispatch({ effects });
  }, [editor, activeLine, suspectLine, code]);

  return (
    <div className="editor-space">
      <CodeMirror
        value={code}
        height={fitContent ? 'auto' : '100%'}
        theme={theme === 'dark' ? oneDark : 'light'}
        extensions={editorExtensions}
        onChange={(value, update) => {
          annotations?.onEdit(update, annotationOwner);
          onChangeCode(value, update.state.field(editTracking, false));
        }}
        onCreateEditor={(view) => { setEditor(view); annotations?.onView(view, annotationOwner); }}
        basicSetup={{ lineNumbers: true, highlightActiveLine: false, foldGutter: false }}
      />
    </div>
  );
}
