/** The ribbon. Each tab has its file in tabs/. */
import { bookTab } from '../ui/booktab';
import { h } from '../ui/dom';
import { Ribbon, type Tab } from '../ui/ribbon';
import { assistTab } from './assist';
import { compileAll } from './building';
import { canDelete, canMove, deleteChapter, drawNext, moveChapter, newChapter } from './chapters';
import { sheets } from './pagesetup';
import { fileMenu } from './papers';
import { indexEntry } from './references';
import { num, run, view } from './state';
import { markOutline } from './storing';
import { equationTab } from './tabs/equation';
import { figureTab } from './tabs/figure';
import { homeTab } from './tabs/home';
import { insertTab } from './tabs/insert';
import { layoutTab } from './tabs/layout';
import { nomenclatureTab } from './tabs/nomenclature';
import { referencesTab } from './tabs/references';
import { reviewTab } from './tabs/review';
import { tableTab } from './tabs/table';
import { viewTab } from './tabs/view';
import { trackUi } from './tracking';

export let ribbon: Ribbon;

export function makeRibbon() {
  const tabs: Tab[] = [
    homeTab(),
    insertTab(),
    layoutTab(),
    referencesTab(),
    reviewTab(),
    bookTab({
      run,
      view: () => view,
      num,
      wholeBook: () => void compileAll(),
      index: () => void indexEntry(),
      add: () => newChapter(),
      shift: (d) => moveChapter(d),
      canShift: (d) => canMove(d),
      remove: () => void deleteChapter(),
      canRemove: () => canDelete(),
    }),
    viewTab(),
    assistTab(),
    nomenclatureTab(),
    figureTab(),
    tableTab(),
    equationTab(),
  ];
  ribbon = new Ribbon(tabs, fileMenu, h('span'));
}

let uiT = 0;

export function lazyUi() {
  if (!uiT)
    uiT = requestAnimationFrame(() => {
      uiT = 0;
      ribbon.update(view.state);
      trackUi();
      sheets.update();
      drawNext();
      markOutline();
    });
}
