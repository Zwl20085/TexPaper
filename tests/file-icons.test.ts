// The installer silently takes the program's own icon when the picture of a file type is missing.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const desktop = path.resolve(import.meta.dirname, '../desktop');
const types = [
  ...readFileSync(path.join(desktop, 'electron-builder.yml'), 'utf8').matchAll(/\{ ext: (\w+),.*?icon: ([\w/-]+)/g),
].map((m) => ({ ext: m[1], icon: m[2] }));

test('[IC1] each file type has its icon in every size Explorer asks for', () => {
  expect(types.map((t) => t.ext)).toEqual(['texpaper', 'paperbackup', 'texhistory']);
  for (const { icon } of types) {
    const ico = readFileSync(path.join(desktop, `${icon}.ico`));
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.readUInt8(6 + 16 * i) || 256);
    expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
    expect(existsSync(path.join(desktop, `${icon}.icns`))).toBe(true);
  }
});

test('a paper does not look like its backup', () => {
  const [paper, backup, history] = types.map((t) => t.icon);
  expect(paper).not.toBe(backup);
  expect(history).toBe(backup);
});
