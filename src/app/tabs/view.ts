/** The View tab of the ribbon. */
import * as I from 'lucide';
import { isBook } from '../../model/layout';
import { logDialog } from '../../ui/dialogs';
import { narrow, noPane } from '../../ui/phone';
import { type Tab } from '../../ui/ribbon';
import { shortcutsDialog } from '../../ui/shortcuts';
import { build } from '../building';
import { view } from '../state';
import { marksBtn } from '../textformat';
import { alone, applyView, inPane, oneColumn, second, setAlone, showPages, twoScreens, view$, zoom } from '../views';

export const viewTab = (): Tab => ({
  id: 'view',
  name: 'View',
  groups: [
    {
      name: 'Views',
      items: [
        {
          label: 'Two columns',
          big: true,
          icon: I.Columns2,
          enabled: () => CSS.supports('column-wrap', 'wrap') && !narrow.matches,
          when: (s) => !isBook(s.doc),
          active: () => !oneColumn(),
          run: () => {
            view$.web = false;
            applyView();
          },
        },
        {
          label: 'Pages',
          big: true,
          icon: I.File,
          enabled: () => CSS.supports('column-wrap', 'wrap') && !narrow.matches,
          when: (s) => isBook(s.doc),
          active: () => !oneColumn(),
          run: () => {
            view$.web = false;
            applyView();
          },
        },
        {
          label: 'One column',
          big: true,
          icon: I.AlignJustify,
          active: oneColumn,
          run: () => {
            view$.web = true;
            applyView();
          },
        },
      ],
    },
    {
      name: 'Show',
      items: [
        { ...marksBtn, label: 'Spaces and ¶', big: true },
        {
          label: 'Navigation',
          big: true,
          icon: I.PanelLeft,
          active: () => view$.nav,
          run: () => {
            view$.nav = !view$.nav;
            applyView();
          },
        },
        {
          label: 'LaTeX page',
          big: true,
          icon: I.PanelRight,
          active: () => (noPane.matches ? alone : inPane()),
          run: () => {
            if (noPane.matches) return setAlone(!alone);
            view$.pdf = !inPane();
            if (second.open) second.close();
            else {
              applyView();
              void showPages();
            }
          },
        },
        {
          label: 'Second screen',
          big: true,
          icon: I.MonitorUp,
          tip: 'The LaTeX pages in a window of their own, for a second screen. The text gets this whole window.',
          active: () => second.open,
          run: twoScreens,
        },
      ],
    },
    {
      name: 'Zoom',
      items: [
        { label: 'Zoom out', big: true, icon: I.ZoomOut, run: () => zoom(-0.1) },
        { label: 'Zoom in', big: true, icon: I.ZoomIn, run: () => zoom(0.1) },
      ],
    },
    {
      name: 'Source',
      items: [
        {
          label: 'LaTeX log',
          big: true,
          icon: I.ScrollText,
          run: () => void logDialog(build?.log ?? 'Not built yet.'),
        },
      ],
    },
    {
      name: 'Help',
      items: [
        {
          label: 'Shortcuts',
          big: true,
          icon: I.Keyboard,
          tip: 'All keyboard shortcuts',
          run: () => void shortcutsDialog().then(() => view.focus()),
        },
      ],
    },
  ],
});
