/** The Home tab of the ribbon. */
import { isBook } from '../../model/layout';
import { bookStyles } from '../../ui/booktab';
import * as I from 'lucide';
import { EditorState } from 'prosemirror-state';
import * as C from '../../editor/commands';
import { FACES } from '../../ui/dialogs';
import { type Tab } from '../../ui/ribbon';
import { equation } from '../equations';
import { figure, toCaption } from '../figures';
import { openFind } from '../find';
import { cite, xref } from '../references';
import { M, N, run } from '../state';
import { exportGroup } from './shared';
import { caseMenu, colorMenu, font, FONT_COLOR, mark, marksBtn, paragraph, style, tablePicker } from '../textformat';
import { tracker } from '../tracking';

export const homeTab = (): Tab => ({
  id: 'home',
  name: 'Home',
  groups: [
    {
      name: 'Font',
      more: { tip: 'Font settings (Ctrl+D)', run: () => void font() },
      items: [
        {
          select: FACES,
          inline: true,
          label: 'Font',
          value: (s: EditorState) => C.fontOf(s).face,
          run: (v: string) => run(C.setFont({ face: v as C.FontFormat['face'] })),
        },
        {
          select: C.SIZES.map((x) => [String(x), String(x)] as [string, string]),
          inline: true,
          label: 'Font size',
          value: (s: EditorState) => String(C.fontSize(s)),
          run: (v: string) => run(C.setSize(Number(v))),
        },
        { label: 'Larger', icon: I.AArrowUp, tip: 'Larger text (Ctrl+Shift+>)', run: () => run(C.growSize(1)) },
        { label: 'Smaller', icon: I.AArrowDown, tip: 'Smaller text (Ctrl+Shift+<)', run: () => run(C.growSize(-1)) },
        {
          label: 'Change case',
          icon: I.CaseSensitive,
          tip: 'Change case: UPPERCASE, lowercase, Capitals (Shift+F3)',
          run: caseMenu,
        },
        'break',
        mark(M.strong, I.Bold, 'Bold', 'Bold (Ctrl+B)'),
        mark(M.em, I.Italic, 'Italic', 'Italic (Ctrl+I)'),
        mark(M.underline, I.Underline, 'Underline', 'Underline (Ctrl+U)'),
        mark(M.strike, I.Strikethrough, 'Strikethrough'),
        mark(M.sub, I.Subscript, 'Subscript', 'Subscript (Ctrl+=)'),
        mark(M.sup, I.Superscript, 'Superscript', 'Superscript (Ctrl+Shift+=)'),
        { label: 'Font color', icon: FONT_COLOR, cls: 'fcol', run: colorMenu },
        { label: 'Clear formatting', icon: I.RemoveFormatting, run: () => run(C.clearFormat) },
      ],
    },
    {
      name: 'Paragraph',
      more: { tip: 'Paragraph settings', run: () => void paragraph() },
      items: [
        ...(['left', 'center', 'right', 'justify'] as const).map((a) => ({
          label: `Align ${a}`,
          tip: {
            left: 'Align left (Ctrl+L)',
            center: 'Center (Ctrl+E)',
            right: 'Align right (Ctrl+R)',
            justify: 'Justify (Ctrl+J)',
          }[a],
          icon: { left: I.AlignLeft, center: I.AlignCenter, right: I.AlignRight, justify: I.AlignJustify }[a],
          active: (s: EditorState) => C.alignOf(s) === a,
          run: () => run(C.alignText(a)),
        })),
        {
          label: 'Bullets',
          icon: I.List,
          run: () => run(C.toggleList(N.bullet_list)),
          active: (s) => !!C.enclosing(s, N.bullet_list),
        },
        {
          label: 'Numbered list',
          icon: I.ListOrdered,
          run: () => run(C.toggleList(N.ordered_list)),
          active: (s) => !!C.enclosing(s, N.ordered_list),
        },
        marksBtn,
        'break',
        {
          select: [
            ['', 'Single'],
            ['1.15', '1.15'],
            ['1.5', '1.5'],
            ['2', 'Double'],
          ],
          inline: true,
          label: 'Line spacing',
          enabled: (s: EditorState) => !!C.paraOf(s),
          value: (s: EditorState) => C.paraOf(s)?.line ?? '',
          run: (v: string) => run(C.setPara({ line: v || null })),
        },
        {
          label: 'Paragraph settings',
          text: 'Spacing',
          icon: I.UnfoldVertical,
          tip: 'Line spacing, space before and after, indent',
          enabled: (s: EditorState) => !!C.paraOf(s),
          run: () => void paragraph(),
        },
        { ...mark(M.revised, I.Highlighter, 'Revised text', 'Blue text for changes in a revised manuscript') },
      ],
    },
    {
      name: 'Styles',
      when: (s) => isBook(s.doc),
      rank: 2,
      items: [
        {
          gallery: [bookStyles.at(-1)!, ...bookStyles.slice(1, -1)],
          value: C.currentStyle,
          run: (v: string) => run(C.setStyle(v as C.StyleName)),
        },
      ],
    },
    {
      name: 'Styles',
      when: (s) => !isBook(s.doc),
      items: [
        {
          gallery: [
            style('body', 'Body text', 'Ordinary paragraph (Ctrl+Alt+0)'),
            style('h1', 'I. Section', 'Section heading, numbered I., II., III. (Ctrl+Alt+1)'),
            style('h2', 'A. Subsection', 'Subsection heading, numbered A., B., C. (Ctrl+Alt+2)'),
            style('h3', '1) Sub-subsection', 'Third-level heading, numbered 1), 2), 3) (Ctrl+Alt+3)'),
            style('star', 'Section without number', 'For Nomenclature or Acknowledgment'),
            style('appendix', 'Appendix', 'Appendix A, Appendix B'),
          ],
          value: C.currentStyle,
          run: (v: string) => run(C.setStyle(v as C.StyleName)),
        },
      ],
    },
    {
      name: 'Insert',
      rank: 2,
      items: [
        {
          label: 'Figure',
          big: true,
          icon: I.Image,
          tip: 'Pictures with a numbered caption (Ctrl+/ then F). You can also paste or drop them on the page',
          run: () => void figure(),
        },
        {
          label: 'Table',
          big: true,
          icon: I.Table,
          tip: 'Table with a numbered caption (Ctrl+/ then T)',
          run: tablePicker,
        },
        {
          label: 'Caption',
          big: true,
          icon: I.Captions,
          tip: 'Go to the caption of the figure or table here',
          run: toCaption,
        },
        {
          label: 'Equation',
          text: 'Equation',
          icon: I.Sigma,
          tip: 'Equation (Ctrl+Shift+E)',
          run: () => void equation(true),
        },
        {
          label: 'Citation',
          text: 'Citation',
          icon: I.Quote,
          tip: 'Citation. Ctrl+Shift+C lists references, figures, tables and more at the cursor',
          run: () => void cite(),
        },
        {
          label: 'Cross-reference',
          text: 'Fig./Table ref.',
          icon: I.Link,
          tip: 'Cross-reference to a figure, table, equation or section (Ctrl+Shift+C)',
          run: () => void xref(),
        },
      ],
    },
    { name: 'Review', rank: 0, items: [tracker] },
    {
      name: 'Editing',
      items: [{ label: 'Find', big: true, icon: I.Search, tip: 'Find and replace (Ctrl+F)', run: () => openFind() }],
    },
    exportGroup,
  ],
});
