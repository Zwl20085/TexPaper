/** Track Changes in the window. */
import * as I from 'lucide';
import { EditorState } from 'prosemirror-state';
import { layoutOf } from '../model/layout';
import * as T from '../model/track';
import { confirmDialog, textDialog } from '../ui/dialogs';
import { toast } from '../ui/dom';
import { hiddenInfo, trackInfo, trackPill } from './bars';
import { page } from './frame';
import { run, view } from './state';

export const hasChanges = (s: EditorState) => T.trackKey.getState(s)!.find().length > 0;

export async function askName() {
  const n = await textDialog('Name on your changes', T.me(), {
    hint: 'Shown on every change you make while Track Changes is on, here and in Word.',
  });
  if (n !== null) {
    T.author.name = n.replace(/\s+/g, ' ');
    toast(`Your changes are marked as ${T.me()}.`);
  }
  view.focus();
}

export function toggleTracking() {
  const on = !T.isTracking(view.state);
  view.dispatch(T.setLayout(view.state, on ? { track: true, markup: 'show' } : { track: false }));
  view.focus();
  toast(
    on
      ? 'Track Changes is on. What you add is underlined in colour, what you delete is struck through.'
      : hasChanges(view.state)
        ? 'Track Changes is off. The changes marked so far stay until you accept or reject them.'
        : 'Track Changes is off.',
    5000,
  );
}

/** Back from “Final, no markup” to all markup. */
export function showMarkup() {
  view.dispatch(T.setLayout(view.state, { markup: 'show' }));
  view.focus();
}

export const tracker = {
  label: 'Track Changes',
  big: true,
  icon: I.FilePenLine,
  cls: 'track',
  tip: 'Mark every insertion and deletion (Ctrl+Alt+T)',
  active: T.isTracking,
  run: toggleTracking,
};

export async function settleAll(yes: boolean) {
  const n = T.changes(view.state.doc).length;
  if (
    await confirmDialog(
      yes ? 'Accept all changes' : 'Reject all changes',
      `${yes ? 'Accept' : 'Reject'} ${n} change${n === 1 ? '' : 's'} in the whole paper? Undo brings them back.`,
      yes ? 'Accept all' : 'Reject all',
    )
  )
    run(T.decideAll(yes));
}

export function trackUi() {
  const l = layoutOf(view.state.doc);
  trackInfo.textContent = `Track Changes: ${l.track ? 'on' : 'off'}`;
  trackPill.lastElementChild!.textContent = trackInfo.textContent;
  for (const b of [trackPill, trackInfo]) {
    b.classList.toggle('on', l.track);
    b.setAttribute('aria-pressed', String(l.track));
  }
  hiddenInfo.hidden = !T.hidesText(view.state.doc);
  page.classList.toggle('final', l.markup === 'final');
}
