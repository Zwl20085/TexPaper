/** The Insert tab of the ribbon. */
import { isBook } from '../../model/layout';
import * as I from 'lucide';
import * as C from '../../editor/commands';
import { type Tab } from '../../ui/ribbon';
import { biography, goAuthors } from '../boxes';
import { equation, latexCode } from '../equations';
import { figure, pictureGrid } from '../figures';
import { cite, footnote, xref } from '../references';
import { run } from '../state';
import { nomenclature } from '../tables';
import { gridPicker, symbols, tablePicker } from '../textformat';

export const insertTab = (): Tab => ({
  id: 'insert',
  name: 'Insert',
  groups: [
    {
      name: 'Pages',
      items: [
        {
          label: 'Page break',
          text: 'Page break',
          icon: I.SeparatorHorizontal,
          tip: 'Page break (Ctrl+Enter)',
          run: () => run(C.breakHere('\\clearpage')),
        },
        {
          label: 'Column break',
          when: (s) => !isBook(s.doc),
          text: 'Column break',
          icon: I.Columns2,
          tip: 'Column break (Ctrl+Shift+Enter)',
          run: () => run(C.breakHere('\\newpage')),
        },
      ],
    },
    {
      name: 'Tables',
      items: [
        {
          label: 'Table',
          big: true,
          icon: I.Table,
          tip: 'Table with a numbered caption (Ctrl+/ then T)',
          run: tablePicker,
        },
        {
          label: 'Nomenclature',
          big: true,
          icon: I.BookA,
          tip: 'List of symbols and their meanings, before the introduction. In a table, or with several lines selected, it turns those into the list.',
          run: nomenclature,
        },
      ],
    },
    {
      name: 'Figures',
      items: [
        {
          label: 'Figure',
          big: true,
          icon: I.Image,
          tip: 'PNG, JPG, TIFF, SVG, EMF, WMF or PDF (Ctrl+/ then F)',
          run: () => void figure(),
        },
        {
          label: 'Picture grid',
          big: true,
          icon: I.LayoutGrid,
          tip: 'One figure with several pictures in rows and columns, each with its own caption (a), (b), … (Ctrl+/ then G)',
          run: (a: HTMLElement) => gridPicker(a, pictureGrid),
        },
      ],
    },
    {
      name: 'Math',
      items: [
        {
          label: 'Equation',
          big: true,
          icon: I.Sigma,
          tip: 'Numbered equation (Ctrl+Shift+E)',
          run: () => void equation(true),
        },
        {
          label: 'In-text math',
          big: true,
          icon: I.Radical,
          tip: 'Math in a sentence (Alt+=)',
          run: () => void equation(false),
        },
        {
          label: 'Symbol',
          big: true,
          icon: I.Omega,
          tip: 'Greek, math, arrows, circled numbers and more',
          run: () => void symbols(),
        },
      ],
    },
    {
      name: 'Links',
      items: [
        { label: 'Citation', big: true, icon: I.Quote, tip: 'Citation (Ctrl+Shift+C)', run: () => void cite() },
        {
          label: 'Cross-reference',
          big: true,
          icon: I.Link,
          tip: 'Cross-reference (Ctrl+Shift+C)',
          run: () => void xref(),
        },
      ],
    },
    {
      name: 'Other',
      items: [
        { label: 'Footnote', text: 'Footnote', icon: I.Superscript, tip: 'Footnote (Ctrl+/ then N)', run: footnote },
        {
          label: 'Authors',
          text: 'Authors',
          icon: I.Users,
          tip: 'Names and IEEE membership of the authors',
          run: goAuthors,
        },
        { label: 'Author biography', text: 'Author biography', icon: I.CircleUser, run: () => void biography() },
        { label: 'LaTeX code', text: 'LaTeX code', icon: I.Code, tip: 'LaTeX code (Ctrl+/ then L)', run: latexCode },
      ],
    },
  ],
});
