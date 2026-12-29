/** The Review tab of the ribbon. */
import * as I from 'lucide';
import { EditorState } from 'prosemirror-state';
import * as S from '../../editor/spell';
import { layoutOf } from '../../model/layout';
import * as T from '../../model/track';
import { type Tab } from '../../ui/ribbon';
import { ribbon } from '../ribbon';
import { spellNext } from '../spelling';
import { run, view } from '../state';
import { askName, hasChanges, settleAll, tracker } from '../tracking';
import { onPage } from '../views';
import { voice } from '../voice';

export const reviewTab = (): Tab => ({
  id: 'review',
  name: 'Review',
  groups: [
    {
      name: 'Spelling',
      items: [
        {
          label: 'Next spelling error',
          big: true,
          icon: I.SpellCheck,
          tip: 'Go to the next misspelled word (F7). Right-click a word with a red line for suggestions.',
          run: spellNext,
        },
        {
          label: 'Check spelling',
          text: 'Check while typing',
          icon: I.Check,
          tip: 'Red lines under misspelled words',
          active: () => S.opts.on,
          run: () => {
            S.opts.on = !S.opts.on;
            void S.refresh(view);
            ribbon.update(view.state);
          },
        },
        {
          label: 'AutoCorrect',
          text: 'AutoCorrect',
          icon: I.WandSparkles,
          tip: 'Corrects common slips while you type: small letters at the start of a sentence, a space before a comma, “teh”, “10 khz”. Ctrl+Z takes one back.',
          active: () => S.opts.auto,
          run: () => {
            S.opts.auto = !S.opts.auto;
            ribbon.update(view.state);
          },
        },
        {
          inline: true,
          select: [
            ['us', 'English (US)'],
            ['gb', 'English (UK)'],
          ],
          label: 'Spelling language',
          value: () => S.opts.lang,
          run: (v: string) => {
            S.opts.lang = v as 'us';
            void S.refresh(view);
          },
        },
      ],
    },
    {
      name: 'Voice',
      items: [
        {
          label: 'Record comments',
          big: true,
          icon: I.Mic,
          tip: 'Speak your comments while you read. The sound, and what you point at, go into this paper.',
          active: () => voice.recording,
          run: () => void voice.toggle(),
        },
        {
          label: 'Listen',
          big: true,
          icon: I.Headphones,
          tip: 'Play the spoken comments. The page follows the speaker.',
          run: () => voice.open(),
        },
      ],
    },
    {
      name: 'Tracking',
      items: [
        tracker,
        onPage,
        {
          label: 'Your name',
          text: 'Change your name',
          icon: I.CircleUser,
          tip: 'The name shown on your changes',
          run: () => void askName(),
        },
        {
          inline: true,
          select: [
            ['show', 'All markup'],
            ['final', 'Final, no markup'],
          ],
          label: 'Markup shown',
          value: (s: EditorState) => layoutOf(s.doc).markup,
          run: (v: string) =>
            run((s, d) => {
              d?.(T.setLayout(s, { markup: v }));
              return true;
            }),
        },
      ],
    },
    {
      name: 'Changes',
      items: [
        { label: 'Previous', big: true, icon: I.ChevronUp, enabled: hasChanges, run: () => run(T.goChange(-1)) },
        { label: 'Next', big: true, icon: I.ChevronDown, enabled: hasChanges, run: () => run(T.goChange(1)) },
        {
          label: 'Accept',
          big: true,
          icon: I.Check,
          tip: 'Accept this change and go to the next',
          enabled: hasChanges,
          run: () => run(T.decide(true)),
        },
        {
          label: 'Reject',
          big: true,
          icon: I.X,
          tip: 'Reject this change and go to the next',
          enabled: hasChanges,
          run: () => run(T.decide(false)),
        },
        {
          label: 'Accept all',
          text: 'Accept all changes',
          icon: I.CheckCheck,
          enabled: hasChanges,
          run: () => void settleAll(true),
        },
        {
          label: 'Reject all',
          text: 'Reject all changes',
          icon: I.Undo,
          enabled: hasChanges,
          run: () => void settleAll(false),
        },
      ],
    },
  ],
});
