/** The References tab of the ribbon. */
import * as I from 'lucide';
import { type Tab } from '../../ui/ribbon';
import { toCaption } from '../figures';
import { info } from '../pagesetup';
import { addRefs, cite, xref } from '../references';

export const referencesTab = (): Tab => ({
  id: 'refs',
  name: 'References',
  groups: [
    {
      name: 'Citations',
      items: [
        {
          label: 'Insert citation',
          big: true,
          icon: I.Quote,
          tip: 'Citation (Ctrl+Shift+C)',
          run: () => void cite(),
        },
        {
          label: 'Add references',
          big: true,
          icon: I.BookPlus,
          tip: 'Paste several at once: BibTeX, RIS, or references copied from a paper or Google Scholar',
          run: () => void addRefs(),
        },
      ],
    },
    {
      name: 'Captions',
      items: [
        {
          label: 'Caption',
          big: true,
          icon: I.Captions,
          tip: 'Go to the caption of the figure or table here',
          run: toCaption,
        },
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
      name: 'Paper',
      items: [
        {
          label: 'Paper details',
          big: true,
          icon: I.Settings2,
          tip: 'Journal name and page headers',
          run: () => void info(),
        },
      ],
    },
  ],
});
