// How a test reaches what stands behind the File tab. `name` is what the thing is called; anything else is looked for among the recent papers.
const AT = [
  [/^New$/, 'new', 'blank'],
  [/^New book/, 'new', 'book'],
  [/sample paper/i, 'new', 'sample'],
  [/^Open…/, 'open', 'browse'],
  [/^Save$/, 'save'],
  [/^Save as/i, 'saveas', 'write', 'texpaper'],
  [/^Export to Word/, 'saveas', 'write', 'docx'],
  [/^Export to PDF/, 'saveas', 'write', 'pdf'],
  [/^Export LaTeX project/, 'saveas', 'write', 'zip'],
  [/^Export LaTeX text/, 'saveas', 'write', 'tex'],
  [/^Version history/, 'info', 'versions'],
  [/^Backup file/, 'info', 'backup'],
  [/^Paper details/, 'info', 'details'],
  [/^Connect an AI agent/, 'info', 'agent'],
  [/^Check/, 'info', 'check'],
  [/^All/, 'open'],
  [/^(TPEL|TIE|TII|TIA|TTE|TMECH|TEC)$/, 'new'],
];
/** Opens the File screen, at one of its places if named. */
export async function fileAt(page, place = '') {
  await page.click('.tab.file');
  await page.waitForSelector('.fs');
  if (place) await page.click(`.fnav [data-go="${place}"]`);
}
export async function fileDo(page, name) {
  const hit = AT.find(([re]) => re.test(name));
  await fileAt(page, hit?.[1]);
  if (!hit) return page.locator('.fs .recent .rp', { hasText: name }).first().click();
  if (hit[3]) await page.click(`.fkind:has([value="${hit[3]}"])`);
  const act = hit[2] ?? (hit[1] === 'new' ? name.toLowerCase() : '');
  if (act) await page.click(`.fs [data-act="${act}"]`);
}
