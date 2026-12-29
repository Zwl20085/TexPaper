import { describe, expect, it } from 'vitest';
import { known, makeName, nextVersion, readName, tidy, tidyInitials } from '../src/files/academic';
import { openFile, toZip } from '../src/files/storage';
import { Assets } from '../src/files/assets';
import { blankDoc } from '../src/model/schema';

describe('Academic Save', () => {
  it('makes the name the group uses', () => {
    expect(makeName(new Date(2026, 0, 5), 'PMSM loss model', 3, 'ZWT')).toBe('260105-PMSM loss model-v3-ZWT');
  });
  it('reads names, also those changed by a mail program or Windows', () => {
    for (const [n, title, v] of [
      ['261229-PMSM loss-v3-ZWT', 'PMSM loss', 3],
      ['261229-PMSM-loss-v12-ZWT', 'PMSM-loss', 12],
      ['20261229-PMSM loss-v0', 'PMSM loss', 0],
      ['261229-PMSM loss-v3-ZWT (1)', 'PMSM loss', 3],
      ['261229-PMSM loss-v3-ZWT - Copy', 'PMSM loss', 3],
      ['261229-电机损耗-V2-张', '电机损耗', 2],
      ['261229-A-v1-B-v2-ZWT', 'A-v1-B', 2],
    ] as const)
      expect(readName(n), n).toEqual({ title, v });
    for (const n of [
      'Untitled paper',
      'PMSM loss-v3',
      '261229-PMSM loss',
      '261229-PMSM loss-v3.1-ZWT',
      '261229--v3-ZWT',
      '1234-x-v1',
      '',
    ])
      expect(readName(n), n).toBeNull();
  });
  it('counts on for the same title and starts at zero for another', () => {
    expect(nextVersion(null, 'A')).toBe(0);
    expect(nextVersion({ title: 'Loss model', v: 3 }, ' loss  Model')).toBe(4);
    expect(nextVersion({ title: 'Loss model', v: 3 }, 'Torque')).toBe(0);
  });
  it('knows the paper from its file name and from what it carries', () => {
    expect(known('Backup for Li', '261229-Loss-v4')).toEqual({ title: 'Loss', v: 4 });
    expect(known('261229-Loss-v6-LI', '261229-Loss-v4')).toEqual({ title: 'Loss', v: 6 });
    expect(known('261229-Loss-v2-LI', '261229-Loss-v4')).toEqual({ title: 'Loss', v: 4 });
    expect(known('261230-Torque-v0-LI', '261229-Loss-v4')).toEqual({ title: 'Torque', v: 0 });
    expect(known('Untitled paper', '')).toBeNull();
  });
  it('leaves out what no file name can hold', () => {
    expect(tidy(' a/b: c?*. ')).toBe('a b c');
    expect(tidy('..')).toBe('');
    expect(tidyInitials(' Z-W T/')).toBe('ZWT');
    expect(readName(makeName(new Date(), tidy('x - v2 - y'), 7, 'ZWT'))).toEqual({ title: 'x - v2 - y', v: 7 });
  });
  it('goes with the paper in its file, without the initials', async () => {
    const d = blankDoc(),
      doc = d.type.create(
        { ...d.attrs, layout: { named: makeName(new Date(2026, 11, 29), '电机 loss', 5) } },
        d.content,
      ),
      back = await openFile(new File([await toZip(doc, new Assets())], 'x.texpaper'), new Assets());
    expect(back.doc.attrs.layout.named).toBe('261229-电机 loss-v5');
  });
});
