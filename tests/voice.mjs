// Spoken comments with a made-up microphone (Chrome's own, which beeps). node tests/voice.mjs [out-dir]
import { fileDo } from './file-menu.mjs';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { serve, launch, built, b64 } from './e2e.mjs';
const out = process.argv[2] || '.',
  s = serve(),
  { browser, page, errors } = await launch(s.url, [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ]);
page.setDefaultTimeout(15000);
await built(page);
let failed = 0;
const ok = (n, v, x = '') => {
    if (!v) failed++;
    console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
  },
  W = (t) => page.waitForTimeout(t);
const notes = () => page.evaluate(() => __app.view.state.doc.attrs.voice),
  box = (sel, t) => page.locator(sel).filter({ hasText: t }).first().boundingBox(),
  record = async () => {
    if (!(await page.isVisible('.pane:not([hidden]) button[aria-label="Record comments"]')))
      await page.click('.tab:has-text("Review")');
    await page.click('.pane:not([hidden]) button[aria-label="Record comments"]');
    await page.waitForSelector('.recbar');
  };
const marked = () =>
  page.evaluate(() => [
    document.querySelector('.voice-at')?.textContent.slice(0, 40) ?? '',
    [...document.querySelectorAll('.voice-mark, .voice-word')].map((e) => e.textContent).join(''),
  ]);
const file = async () => b64(page, `__app.toZip().then((b)=>b.arrayBuffer())`),
  open = async (buf, name) => {
    const f = path.join(out, name);
    writeFileSync(f, buf);
    await page.evaluate(
      async ([b, n]) => {
        const d = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
        await __app.open(new File([d], n));
      },
      [buf.toString('base64'), name],
    );
  };

// ---- speak
await page.evaluate(() => localStorage.setItem('author', 'Prof. Li'));
await record();
const p1 = await box('.doc p', 'This paragraph starts');
await page.mouse.move(p1.x + 60, p1.y + 10);
await W(1500);
await page.mouse.move(p1.x + 90, p1.y + 30);
await page.mouse.dblclick(p1.x + 90, p1.y + 30);
await W(300);
const word = await page.evaluate(() => getSelection().toString().trim());
await W(2700);
await page.screenshot({ path: path.join(out, 'voice-record.png') });
ok(
  'the bar says where the speaker is',
  /^At: This paragraph/.test(await page.textContent('.rat')),
  await page.textContent('.rat'),
);
await page.click('.recbar button[aria-label="Pause"]');
await W(1500);
const t0 = await page.textContent('.rt');
await page.click('.recbar button[aria-label="Go on"]');
const fig = page.locator('.doc .fig, .doc figure').first();
await fig.scrollIntoViewIfNeeded();
const fb = await fig.boundingBox();
await page.mouse.click(fb.x + fb.width / 2, fb.y + 40);
await W(2800);
const pdf = await page.locator('.pdfpane .pdfpage').first().boundingBox();
await page.mouse.move(pdf.x + pdf.width * 0.25, pdf.y + pdf.height * 0.62);
await W(600);
await page.mouse.click(pdf.x + pdf.width * 0.25, pdf.y + pdf.height * 0.62);
await W(2000);
await page.click('.recbar button:has-text("Done")');
await page.waitForSelector('.vcard');
const [n] = await notes();
console.log('   ', word, t0, JSON.stringify(n).slice(0, 900));
ok('one recording, with name and length without the pause', n?.by === 'Prof. Li' && n.secs > 8 && n.secs < 14, n?.secs);
ok(
  'the selected word is in the track',
  n.track.some((t) => t[4] === 1 && t[3] - t[2] === word.length),
  n.track,
);
ok(
  'a figure can be pointed at',
  n.track.some((t) => t[2] === -1 && /\.\w+$/.test(n.places[t[1]].x)),
  n.places,
);
ok('the LaTeX page counts too', n.track.at(-1)[4] === 1 && n.track.at(-1)[0] > 7, n.track.at(-1));
await page.screenshot({ path: path.join(out, 'voice-panel.png') });

// ---- send and listen
const f1 = await file();
console.log('    file', f1.length);
await page.evaluate(() => document.querySelector('.helper .x')?.click());
await open(f1, 'From supervisor.texpaper');
await page.waitForSelector('.vcard');
ok(
  'opening a paper with comments shows them',
  /1 spoken comment$/.test(await page.textContent('.top .pill[title^="Listen to the spoken"]')) &&
    (await page.locator('.vstop').count()) >= 3,
  await page.locator('.vstop').allTextContents(),
);
await page.click('.vp button[aria-label="Play"]');
await W(500);
ok('it plays', await page.evaluate(() => !!document.querySelector('.vp button[aria-label="Pause"]')));
await page
  .locator('.vstop', { hasText: `“${word}”` })
  .first()
  .click();
await W(700);
const m1 = await marked();
ok('the page shows what was pointed at', m1[0].startsWith('This paragraph') && m1[1].includes(word), m1);
await page.screenshot({ path: path.join(out, 'voice-listen.png') });
const seen = await page.evaluate((k) => {
  const a = __app.voice.audio;
  return [a.currentTime, a.duration, k];
}, n.secs);
ok('winding to a place works', seen[0] > n.track.find((t) => t[4])[0] && Math.abs(seen[1] - n.secs) < 1.5, seen);
await page.locator('.vstop').last().click();
await W(900);
ok(
  'the page follows to the last place',
  await page.evaluate(() => {
    const r = document.querySelector('.voice-at')?.getBoundingClientRect(),
      c = document.querySelector('.canvas').getBoundingClientRect();
    return !!r && r.bottom > c.top && r.top < c.bottom;
  }),
  await marked(),
);
await page.waitForFunction(() => !document.querySelector('.voice-at'), null, { timeout: 15000 });
ok('the marks go when it ends', true);

// ---- the student edits
await page.evaluate(() => {
  const v = __app.view,
    S = __app.schema;
  let at = -1;
  v.state.doc.forEach((x, o) => {
    if (at < 0 && x.type.name === 'paragraph') at = o;
  });
  v.dispatch(v.state.tr.insert(at, S.nodes.paragraph.create(null, S.text('Something new comes first.'))));
});
await W(500);
await page
  .locator('.vstop', { hasText: `“${word}”` })
  .first()
  .click();
await W(500);
ok('places move with the text', (await marked())[1].includes(word), await marked());
await page.keyboard.press('Control+z');
ok('undo keeps the recording', (await notes()).length === 1);
await W(900);
await page.reload();
await page.waitForSelector('body[data-ready]');
await page.click('.top .pill[title^="Listen to the spoken"]');
await page.click('.vp button[aria-label="Play"]');
await W(600);
ok('it plays after a restart', await page.evaluate(() => __app.voice.audio.currentTime > 0.1));
await page.click('.vp button[aria-label="Pause"]');

// ---- accidents
await record();
await W(1500);
await W(9500);
page.once('dialog', (d) => void d.accept());
await page.reload();
await page.waitForSelector('body[data-ready]');
await page.locator('.toast', { hasText: 'was cut off' }).waitFor();
await page.click('.toast button:has-text("Keep it")');
await page.waitForFunction(() => __app.view.state.doc.attrs.voice.length === 2);
ok('a cut-off recording comes back', (await notes())[1].secs > 8, (await notes())[1].secs);
const idOf = () => page.evaluate(() => localStorage.getItem('paper'));
const old = await idOf();
await record();
await W(1600);
await fileDo(page, 'New');
await page.waitForFunction((o) => localStorage.getItem('paper') !== o, old);
await W(500);
ok('a new paper starts without it', (await notes()).length === 0 && !(await page.$('.recbar')));
await fileDo(page, 'From supervisor');
await page.waitForFunction((o) => localStorage.getItem('paper') === o, old);
await W(300);
ok('the recording went into the paper it was made for', (await notes()).length === 3, (await notes()).length);
await record();
await W(1200);
await page.click('.recbar button[aria-label="Throw this recording away"]');
await page.waitForSelector('.recbar', { state: 'detached' });
ok('thrown away', (await notes()).length === 3);
await page.click('.top .pill[title^="Listen to the spoken"]');
await page.click('.vcard button[aria-label="Delete this recording"] >> nth=0');
await page.click('dialog .primary');
await W(200);
ok('deleted', (await notes()).length === 2 && (await page.locator('.vcard').count()) === 2);
await page.evaluate(() => {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
});
await page.click('.pane:not([hidden]) button[aria-label="Record comments"]');
await page.locator('.toast', { hasText: 'not allowed' }).waitFor();
ok('no microphone allowed: it says what to do', true);
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
