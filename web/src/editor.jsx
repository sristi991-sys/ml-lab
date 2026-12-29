import { basicSetup } from 'codemirror';
import { python } from '@codemirror/lang-python';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { indentWithTab } from '@codemirror/commands';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { useEffect, useRef } from 'react';

const colors = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--code-key)' }, { tag: [t.string, t.special(t.string)], color: 'var(--code-str)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--code-num)' }, { tag: t.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName)), t.className], color: 'var(--code-fn)' },
]);
const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '14px', color: 'var(--ink)', backgroundColor: 'var(--surface)' }, '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' }, '.cm-content': { caretColor: 'var(--accent)', padding: '10px 0' }, '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--muted)', border: 'none' }, '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--wash)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--select) !important' },
  '.cm-matchingBracket': { backgroundColor: 'var(--select) !important', outline: 'none' }, '.cm-panels, .cm-tooltip': { backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--line)' },
});

export function Editor({ value, onChange, onRun, onSubmit, readOnly, label = 'Python editor', line }) {
  const host = useRef(null), view = useRef(null), cb = useRef({});
  cb.current = { onChange, onRun, onSubmit };
  useEffect(() => {
    const act = (name) => () => { cb.current[name]?.(); return true; };
    view.current = new EditorView({ parent: host.current, state: EditorState.create({ doc: value, extensions: [
      Prec.highest(keymap.of([{ key: 'Mod-Enter', run: act('onRun') }, { key: 'Shift-Mod-Enter', run: act('onSubmit') }])),
      basicSetup, keymap.of([indentWithTab]), python(), indentUnit.of('    '), EditorState.tabSize.of(4), syntaxHighlighting(colors), theme,
      EditorView.contentAttributes.of({ 'aria-label': label }), EditorState.readOnly.of(Boolean(readOnly)), EditorView.editable.of(!readOnly),
      EditorView.updateListener.of((u) => u.docChanged && cb.current.onChange?.(u.state.doc.toString())),
    ] }) });
    return () => view.current.destroy();
  }, [readOnly, label]);
  useEffect(() => {
    const v = view.current, now = v.state.doc.toString();
    if (value !== now) v.dispatch({ changes: { from: 0, to: now.length, insert: value } });
  }, [value]);
  useEffect(() => { // jump to the line an error came from
    const v = view.current;
    if (line?.n >= 1 && line.n <= v.state.doc.lines) { const l = v.state.doc.line(line.n); v.dispatch({ selection: { anchor: l.from, head: l.to }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); }
  }, [line]);
  return <div className="editor" ref={host} />;
}
