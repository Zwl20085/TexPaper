// Draws the icons that papers, backups and old versions have in Explorer and Finder into desktop/build.
// Run after changing a colour or a shape here: node scripts/build-file-icons.mjs
// Give a changed icon a new name: Windows goes on showing the old picture of a file name it knows.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const out = path.resolve(import.meta.dirname, '../desktop/build');
// A full page of colour, since a white page looks like every other file. No common file type is magenta;
// backups and old versions are grey, so the paper stands out beside them.
const icons = {
  'file-paper': { page: '#D81B84', fold: '#FFC2E2', letter: '#FFFFFF' },
  'file-backup': { page: '#737C8C', fold: '#D5DAE2', letter: '#FFFFFF' },
};

/** The icon at one size. All edges fall on whole pixels, which keeps the smallest sizes sharp. */
function draw(size, { page, fold, letter }) {
  const px = (n) => Math.max(1, Math.round((n * size) / 16)),
    left = px(1),
    right = size - left,
    corner = px(4),
    r = px(1);
  // The T has the same middle as the page, so its bar and stem are both even or both odd, as the size is.
  const even = (n) => 2 * Math.round(((n * size) / 16 - (size % 2)) / 2) + (size % 2);
  const bar = even(10),
    stem = even(size < 48 ? 4 : 3),
    top = px(5),
    bottom = px(14),
    thick = px(3),
    x = (size - bar) / 2,
    s = (size - stem) / 2;
  let t = `M${x} ${top}h${bar}v${thick}H${s + stem}V${bottom}H${s}V${top + thick}H${x}Z`;
  // From 48 pixels on there is room for the T of the program's own icon, with its serifs.
  if (size >= 48) {
    const k = bar / 26;
    t = `M0 0H26V9H22.5L20.5 5H16.5V21L20 22.5V25H6V22.5L9.5 21V5H5.5L3.5 9H0Z`;
    t = `${t}" transform="translate(${x} ${top}) scale(${k})`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" style="display:block">
    <path fill="${page}" d="M${left + r} 0H${right - corner}L${right} ${corner}V${size - r}Q${right} ${size} ${right - r} ${size}H${left + r}Q${left} ${size} ${left} ${size - r}V${r}Q${left} 0 ${left + r} 0Z"/>
    <path fill="${fold}" d="M${right - corner} 0L${right} ${corner}H${right - corner}Z"/>
    <path fill="${letter}" d="${t}"/></svg>`;
}

/** An .ico of PNG pictures. */
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pictures.length, 4);
  let at = head.length;
  pictures.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size % 256, e);
    head.writeUInt8(size % 256, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(png.length, e + 8);
    head.writeUInt32LE(at, e + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.png)]);
}

/** An .icns of PNG pictures, each under the type that stands for its size. */
function icns(pictures) {
  const parts = pictures.map(({ type, png }) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'latin1');
  head.writeUInt32BE(8 + parts.reduce((n, p) => n + p.length, 0), 4);
  return Buffer.concat([head, ...parts]);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const tab = await browser.newPage();
for (const [name, colours] of Object.entries(icons)) {
  const picture = async (size) => {
    await tab.setViewportSize({ width: size, height: size });
    await tab.setContent(`<body style="margin:0;background:transparent">${draw(size, colours)}</body>`);
    return tab.screenshot({ omitBackground: true });
  };
  const windows = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) windows.push({ size, png: await picture(size) });
  writeFileSync(path.join(out, `${name}.ico`), ico(windows));
  const mac = [];
  for (const [type, size] of Object.entries({ ic11: 32, ic07: 128, ic08: 256, ic09: 512 }))
    mac.push({ type, png: await picture(size) });
  writeFileSync(path.join(out, `${name}.icns`), icns(mac));
}
await browser.close();
