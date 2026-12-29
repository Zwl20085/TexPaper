/** Equations and LaTeX code: inserting and editing. */
import { type Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import * as C from '../editor/commands';
import { parseLatex } from '../latex/parse';
import { newId } from '../model/schema';
import { equationDialog, textDialog } from '../ui/dialogs';
import { N, run, view } from './state';

export async function equation(display: boolean) {
  const r = await equationDialog({ latex: '', numbered: true, display });
  view.focus();
  if (!r?.latex) return;
  run(
    r.display
      ? C.insertBlock(N.equation.create({ latex: r.latex, numbered: r.numbered, id: newId('eq') }), true)
      : C.insertInline(N.inline_math.create({ latex: r.latex })),
  );
}

export async function editMath(pos: number) {
  const n = view.state.doc.nodeAt(pos);
  if (!n) return;
  const block = n.type === N.equation;
  const r = await equationDialog({ latex: n.attrs.latex, numbered: block ? n.attrs.numbered : true, display: block });
  if (!r) return view.focus();
  let tr = view.state.tr;
  if (!r.latex) tr = tr.delete(pos, pos + n.nodeSize);
  else if (r.display === block)
    tr = tr.setNodeMarkup(pos, null, block ? { ...n.attrs, latex: r.latex, numbered: r.numbered } : { latex: r.latex });
  else if (block)
    tr = tr.replaceWith(pos, pos + n.nodeSize, N.paragraph.create(null, N.inline_math.create({ latex: r.latex })));
  else {
    view.dispatch(tr.delete(pos, pos + 1).setSelection(TextSelection.create(tr.doc, pos)));
    return run(C.insertBlock(N.equation.create({ latex: r.latex, numbered: r.numbered, id: newId('eq') }), true));
  }
  // The cursor waits behind what was edited, so that the next letter doesn't replace it.
  const done = tr.doc.nodeAt(pos),
    end = pos + (done?.nodeSize ?? 0),
    after = tr.doc.nodeAt(end);
  if (r.latex && done?.isInline) tr = tr.setSelection(TextSelection.create(tr.doc, end));
  else if (r.latex && after?.isTextblock && after.type !== N.bibitem)
    tr = tr.setSelection(TextSelection.create(tr.doc, end + 1));
  view.dispatch(tr);
  view.focus();
}

/** Equations typed as code become equations, so that they are numbered with the others. Anything else stays code. */
function codeNodes(t: string): PMNode[] {
  if (/^\s*\\(?:\[|begin\{(equation|align|alignat|gather|multline|eqnarray|IEEEeqnarray)\*?\})/.test(t))
    try {
      const d = parseLatex(`\\begin{document}\n\\maketitle\n${t}\n\\end{document}`),
        out: PMNode[] = [];
      d.forEach((n, _o, i) => {
        if (i >= 5 && n.type !== N.bibliography) out.push(n);
      });
      if (out.length && out.every((n) => n.type === N.equation)) return out;
    } catch {
      /* stays code */
    }
  return [N.raw_block.create({ latex: t })];
}

const codeProblem = (v: string) => {
  const m = unclosed(v);
  return m && `${m}. LaTeX could not go on after this block.`;
};

export async function editRaw(pos: number) {
  const n = view.state.doc.nodeAt(pos);
  if (!n) return;
  const v = await textDialog('LaTeX code', n.attrs.latex, {
    code: true,
    check: codeProblem,
    hint: 'This code goes into the PDF as is. In Word it becomes a picture of what LaTeX prints.',
  });
  if (v !== null)
    view.dispatch(
      v.trim() ? view.state.tr.setNodeAttribute(pos, 'latex', v) : view.state.tr.delete(pos, pos + n.nodeSize),
    );
  view.focus();
}

export function latexCode() {
  void textDialog('LaTeX code', '', {
    code: true,
    ok: 'Insert',
    check: codeProblem,
    hint: 'This code goes into the PDF as is. In Word it becomes a picture of what LaTeX prints.',
  }).then((t) => {
    view.focus();
    if (t?.trim()) {
      for (const x of codeNodes(t)) run(C.insertBlock(x));
    }
  });
}

/** An environment that is never closed would swallow the rest of the paper. */
export function unclosed(src: string): string | null {
  if (/\\(def|let|(re)?new(command|environment)|NewDocument\w+)\b/.test(src)) return null;
  const open: string[] = [];
  let t = src.replace(/(^|[^\\])%.*$/gm, '$1');
  for (let m; (m = /\\(begin|end)\s*\{([^{}]*)\}/.exec(t));) {
    t = t.slice(m.index + m[0].length);
    if (m[1] === 'end') {
      if (open.pop() !== m[2]) return `\\end{${m[2]}} has no \\begin`;
    } else if (/^(verbatim|lstlisting|comment)\*?$/.test(m[2])) {
      const e = t.indexOf(`\\end{${m[2]}}`);
      if (e < 0) return `\\begin{${m[2]}} is never closed`;
      t = t.slice(e + 6 + m[2].length);
    } else open.push(m[2]);
  }
  return open.length ? `\\begin{${open.at(-1)}} is never closed` : null;
}
