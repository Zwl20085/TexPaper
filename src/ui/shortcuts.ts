import { h, modal, primary } from './dom';

const LIST: [string, [string, string][]][] = [
  [
    'Insert',
    [
      ['Ctrl+Shift+C', 'Reference at the cursor: literature, figure, table, equation or section'],
      ['Ctrl+/', 'Something new at the cursor: table, figure, equation, heading, footnote and more'],
      ['Ctrl+Shift+E', 'Equation on a line of its own'],
      ['Alt+=', 'Math in the sentence'],
      ['Ctrl+Shift+R', 'Box for a cross-reference'],
      ['Alt+Enter', 'Box for the author line, reference or citation at the cursor'],
      ['Ctrl+Enter', 'Page break'],
      ['Ctrl+Shift+Enter', 'Column break'],
      ['Ctrl+Shift+Space', 'Space that never breaks a line'],
    ],
  ],
  [
    'Headings and paragraphs',
    [
      ['Ctrl+Alt+1', 'Section heading, in a book a chapter (2 and 3 for the levels below)'],
      ['Ctrl+Alt+0', 'Body text'],
      ['Ctrl+Shift+L', 'Bullets'],
      ['Ctrl+L', 'Align left (E centre, R right, J justify)'],
    ],
  ],
  [
    'Letters',
    [
      ['Ctrl+B', 'Bold (I italic, U underline)'],
      ['Ctrl+=', 'Subscript'],
      ['Ctrl+Shift+=', 'Superscript'],
      ['Ctrl+D', 'Font settings'],
      ['Shift+F3', 'Change case'],
      ['Ctrl+Space', 'Clear formatting'],
    ],
  ],
  [
    'Paper',
    [
      ['Ctrl+S', 'Save'],
      ['Ctrl+O', 'Open'],
      ['Ctrl+F', 'Find and replace'],
      ['Ctrl+Z', 'Undo'],
      ['Ctrl+Y', 'Redo'],
      ['Ctrl+Shift+V', 'Paste text only'],
      ['Ctrl+Alt+T', 'Track Changes'],
      ['Ctrl+Alt+P', 'Edit on the finished page'],
      ['Ctrl+Shift+8', 'Show spaces and paragraph marks'],
      ['Ctrl+wheel', 'Make the text larger or smaller'],
      ['F7', 'Next misspelled word'],
    ],
  ],
];
export const shortcutsDialog = () =>
  modal(
    'Keyboard shortcuts',
    (close) => ({
      body: [
        h(
          'p',
          {},
          'In the two menus at the cursor, press the letter of a line, or use the arrow keys and Enter. In a list, type to filter.',
        ),
        h(
          'div',
          { class: 'keylist' },
          ...LIST.map(([t, l]) =>
            h(
              'section',
              {},
              h('h3', {}, t),
              h('dl', {}, ...l.flatMap(([k, d]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, d)])),
            ),
          ),
        ),
      ],
      actions: [primary('Close', close)],
    }),
    'widedlg',
  );
