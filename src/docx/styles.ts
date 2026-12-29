/** Style names, sizes and spacing follow the IEEE Transactions Word template. */
export const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const style = (
  id: string,
  name: string,
  ppr: string,
  rpr: string,
  o: { based?: string; next?: string; q?: boolean; link?: string } = {},
) =>
  `<w:style w:type="paragraph" ${['Title', 'Header', 'Footer', 'FootnoteText', 'ListParagraph', 'TOCHeading'].includes(id) || id.startsWith('Heading') ? '' : 'w:customStyle="1" '}w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${o.based ?? 'Normal'}"/>${o.next ? `<w:next w:val="${o.next}"/>` : ''}${o.q === false ? '' : '<w:qFormat/>'}<w:pPr>${/^(Title|Authors|Heading|TOCHeading|TableTitle|TableText|SubCaption|ReferenceHead)/.test(id) ? ppr.replace('<w:spacing', '<w:suppressAutoHyphens/><w:spacing') : ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
const sp = (before: number, after: number, line = 240, rule = 'auto') =>
  `<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="${rule}"/>`;
const sz = (half: number) => `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`;
const jc = (v: string) => `<w:jc w:val="${v}"/>`;
const numPr = (l: number, id: number) => `<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${id}"/></w:numPr>`;

/** `look` follows the journal: IEEE Transactions, or the sans-serif Industrial Electronics design. */
/** The book's own headings, captions and contents, put in place of the paper's. */
const BOOK_STYLES = (L: number): [string, string][] => {
  const b = '<w:b/><w:bCs/>',
    np = (l: number, id: number) => numPr(l, id),
    toc = (n: number, left: number, x = '') =>
      `<w:style w:type="paragraph" w:styleId="TOC${n}"><w:name w:val="toc ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="39"/><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${BOOK_COL}"/></w:tabs>${sp(n === 1 ? 120 : 0, 0)}<w:ind w:left="${left}" w:right="400"/></w:pPr><w:rPr>${x}</w:rPr></w:style>`;
  return [
    ['Title', style('Title', 'Title', sp(2400, 400) + jc('center'), sz(48), { next: 'Authors' })],
    [
      'Heading1',
      style(
        'Heading1',
        'heading 1',
        '<w:keepNext/>' + np(0, 1) + sp(0, 520) + '<w:outlineLvl w:val="0"/>',
        b + sz(40),
        { next: 'Text' },
      ),
    ],
    ['', style('TOCHeading', 'TOC Heading', '<w:keepNext/>' + sp(0, 520), b + sz(40), { next: 'Text' })],
    [
      'Heading2',
      style(
        'Heading2',
        'heading 2',
        '<w:keepNext/>' + np(1, 1) + sp(280, 120) + '<w:outlineLvl w:val="1"/>',
        b + sz(24),
        { next: 'Text' },
      ),
    ],
    [
      'Heading3',
      style('Heading3', 'heading 3', '<w:keepNext/>' + np(2, 1) + sp(240, 80) + '<w:outlineLvl w:val="2"/>', b, {
        next: 'Text',
      }),
    ],
    [
      'Heading4',
      style(
        'Heading4',
        'heading 4',
        '<w:keepNext/>' + np(3, 1) + sp(200, 80) + '<w:outlineLvl w:val="3"/>',
        b + '<w:i/><w:iCs/>',
        { next: 'Text' },
      ),
    ],
    ['FigureCaption', style('FigureCaption', 'Figure Caption', sp(0, 240) + jc('center'), sz(18), { next: 'Text' })],
    [
      'SubCaption',
      style('SubCaption', 'Sub Caption', '<w:keepNext/>' + sp(0, 40) + jc('center'), sz(18), { next: 'FigureCaption' }),
    ],
    [
      'TableTitle',
      style('TableTitle', 'Table Title', '<w:keepNext/>' + sp(200, 80) + jc('center'), sz(18), { next: 'Text' }),
    ],
    [
      'ReferenceHead',
      style(
        'ReferenceHead',
        'Reference Head',
        '<w:keepNext/>' + sp(280, 120) + '<w:outlineLvl w:val="1"/>',
        b + sz(24),
        { next: 'References' },
      ),
    ],
    ['References', style('References', 'References', numPr(0, 2) + sp(0, 20) + jc('both'), sz(18))],
    ['Biography', style('Biography', 'Biography', sp(120, 200, L) + jc('both'), '')],
    [
      'Header',
      style('Header', 'header', `<w:tabs><w:tab w:val="right" w:pos="${BOOK_COL}"/></w:tabs>`, sz(18), { q: false }),
    ],
    ['Footer', style('Footer', 'footer', jc('center'), sz(18), { q: false })],
    [
      '',
      style(
        'PartTitle',
        'Part Title',
        '<w:keepNext/>' + np(0, 4) + sp(3000, 400) + jc('center') + '<w:outlineLvl w:val="0"/>',
        b + sz(48),
        { next: 'Text' },
      ) +
        toc(1, 0, b) +
        toc(2, 300) +
        toc(3, 700) +
        `<w:style w:type="paragraph" w:styleId="Index1"><w:name w:val="index 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:ind w:left="200" w:hanging="200"/></w:pPr><w:rPr>${sz(18)}</w:rPr></w:style><w:style w:type="paragraph" w:styleId="Index2"><w:name w:val="index 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:ind w:left="400" w:hanging="200"/></w:pPr><w:rPr>${sz(18)}</w:rPr></w:style>`,
    ],
  ];
};
export const BOOK_COL = 7440; // twips: 31 picas
export const STYLES = (look: string, line: number): string => {
  if (look === 'book') {
    let s = STYLES('ieee', line);
    for (const [id, x] of BOOK_STYLES(Math.round(252 * line)))
      s = id
        ? s.replace(new RegExp(`<w:style w:type="paragraph" [^>]*w:styleId="${id}">.*?</w:style>`, 's'), () => x)
        : s.replace('</w:styles>', () => x + '</w:styles>');
    return s;
  }
  const ff = look === 'ieee' ? '' : '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>',
    blue = look === 'tii' ? '<w:color w:val="004393"/>' : '';
  const L = Math.round(252 * line);
  return (
    `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>${sz(20)}<w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>` +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>' +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>' +
    style('Title', 'Title', sp(0, 160) + jc('center'), ff + blue + '<w:kern w:val="28"/>' + sz(48), {
      next: 'Authors',
    }) +
    style('Authors', 'Authors', sp(0, 160) + jc('center'), ff + sz(22), { next: 'Abstract' }) +
    style(
      'Abstract',
      'Abstract',
      sp(0, 0) + '<w:ind w:firstLine="202"/>' + jc('both'),
      ff + '<w:b/><w:bCs/>' + sz(18),
      { next: 'IndexTerms' },
    ) +
    style(
      'IndexTerms',
      'IndexTerms',
      sp(160, 0) + '<w:ind w:firstLine="202"/>' + jc('both'),
      ff + '<w:b/><w:bCs/>' + sz(18),
      { next: 'Heading1' },
    ) +
    style('Text', 'Text', '<w:widowControl w:val="0"/>' + sp(0, 0, L) + '<w:ind w:firstLine="202"/>' + jc('both'), '') +
    style('Nomenclature', 'Nomenclature', sp(0, 20) + jc('left'), '') +
    style(
      'Heading1',
      'heading 1',
      '<w:keepNext/>' + numPr(0, 1) + sp(240, 80) + jc('center') + '<w:outlineLvl w:val="0"/>',
      ff + '<w:smallCaps/>' + blue + '<w:kern w:val="28"/>',
      { next: 'Text' },
    ) +
    style(
      'Heading2',
      'heading 2',
      '<w:keepNext/>' + numPr(1, 1) + sp(120, 60) + '<w:outlineLvl w:val="1"/>',
      ff + '<w:i/><w:iCs/>',
      { next: 'Text' },
    ) +
    style(
      'Heading3',
      'heading 3',
      '<w:keepNext/>' + numPr(2, 1) + sp(0, 0) + jc('both') + '<w:outlineLvl w:val="2"/>',
      '<w:i/><w:iCs/>',
      { next: 'Text' },
    ) +
    style(
      'Heading4',
      'heading 4',
      '<w:keepNext/>' + numPr(3, 1) + sp(0, 0) + jc('both') + '<w:outlineLvl w:val="3"/>',
      '<w:i/><w:iCs/>',
      { next: 'Text' },
    ) +
    style('Equation', 'Equation', '<w:widowControl w:val="0"/>' + sp(60, 60) + jc('center'), '', { next: 'Text' }) +
    style('Figure', 'Figure', '<w:keepNext/>' + sp(120, 60) + jc('center'), '', { next: 'FigureCaption' }) +
    style('SubCaption', 'Sub Caption', '<w:keepNext/>' + sp(0, 40) + jc('center'), sz(16), { next: 'FigureCaption' }) +
    style('FigureCaption', 'Figure Caption', sp(0, 200) + jc('both'), ff + sz(16), { next: 'Text' }) +
    style('TableTitle', 'Table Title', '<w:keepNext/>' + sp(120, 80) + jc('center'), ff + sz(16), { next: 'Text' }) +
    style('TableText', 'Table Text', sp(20, 20) + jc('center'), sz(16)) +
    style(
      'ReferenceHead',
      'Reference Head',
      '<w:keepNext/>' + sp(240, 80) + jc('center'),
      ff + '<w:smallCaps/>' + blue + '<w:kern w:val="28"/>',
      { next: 'References' },
    ) +
    style('References', 'References', numPr(0, 2) + sp(0, 0) + jc('both'), sz(16)) +
    style('Biography', 'Biography', sp(120, 200) + jc('both'), ff + sz(16)) +
    style('ListParagraph', 'List Paragraph', sp(0, 0, L) + jc('both'), '') +
    style('FootnoteText', 'footnote text', sp(0, 0) + '<w:ind w:firstLine="202"/>' + jc('both'), ff + sz(16)) +
    style('Header', 'header', '<w:tabs><w:tab w:val="right" w:pos="10368"/></w:tabs>', ff + sz(14), { q: false }) +
    style('Footer', 'footer', jc('center'), ff + sz(14), { q: false }) +
    '</w:styles>'
  );
};

const lvl = (i: number, fmt: string, text: string, left: number, hang: number, extra = '', rpr = '', suff = '') =>
  `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/>${extra}${suff ? `<w:suff w:val="${suff}"/>` : ''}<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:${hang < 0 ? 'firstLine' : 'hanging'}="${Math.abs(hang)}"/></w:pPr>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}</w:lvl>`;
const BOOK_HEADS = (id: number, first: string, link: boolean) => {
  const p = (n: number) => (link ? `<w:pStyle w:val="Heading${n}"/>` : '');
  return `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="multilevel"/>${lvl(0, link ? 'decimal' : 'upperLetter', first + '%1', 0, 0, p(1), '', 'space')}${lvl(1, 'decimal', '%1.%2', 0, 0, p(2), '', 'space')}${lvl(2, 'decimal', '%1.%2.%3', 0, 0, p(3), '', 'space')}${lvl(3, 'decimal', '%1.%2.%3.%4', 0, 0, p(4), '', 'space')}</w:abstractNum>`;
};
export const NUMBERING = (nums: string, book = false): string =>
  book
    ? NUMBERING(nums)
        .replace(/<w:abstractNum w:abstractNumId="1">.*?<\/w:abstractNum>/s, () => BOOK_HEADS(1, '', true))
        .replace(
          /<w:abstractNum w:abstractNumId="5">.*?<\/w:abstractNum>/s,
          () =>
            BOOK_HEADS(5, 'Appendix ', false) +
            `<w:abstractNum w:abstractNumId="6"><w:multiLevelType w:val="singleLevel"/>${lvl(0, 'upperRoman', 'Part %1', 0, 0, '<w:pStyle w:val="PartTitle"/>', '', 'space')}</w:abstractNum>`,
        )
        .replace('<w:num w:numId="3">', '<w:num w:numId="4"><w:abstractNumId w:val="6"/></w:num><w:num w:numId="3">')
    : `${HEAD}<w:numbering ${NS}>` +
      `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${lvl(0, 'upperRoman', '%1.', 0, 0, '<w:pStyle w:val="Heading1"/>', '', 'space')}${lvl(1, 'upperLetter', '%2.', 0, 0, '<w:pStyle w:val="Heading2"/>', '', 'space')}${lvl(2, 'decimal', '%3)', 0, -202, '<w:pStyle w:val="Heading3"/>', '', 'space')}${lvl(3, 'lowerLetter', '%4)', 0, -404, '<w:pStyle w:val="Heading4"/>', '', 'space')}</w:abstractNum>` +
      `<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="singleLevel"/>${lvl(0, 'decimal', '[%1]', 360, 360, '<w:pStyle w:val="References"/>')}</w:abstractNum>` +
      `<w:abstractNum w:abstractNumId="3"><w:multiLevelType w:val="hybridMultilevel"/>${['•', '–', '•'].map((b, i) => lvl(i, 'bullet', b, 360 * (i + 1), 200, '', '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>')).join('')}</w:abstractNum>` +
      `<w:abstractNum w:abstractNumId="4"><w:multiLevelType w:val="hybridMultilevel"/>${lvl(0, 'decimal', '%1)', 360, 240)}${lvl(1, 'lowerLetter', '%2)', 720, 240)}${lvl(2, 'lowerRoman', '%3)', 1080, 240)}</w:abstractNum>` +
      `<w:abstractNum w:abstractNumId="5"><w:multiLevelType w:val="multilevel"/>${lvl(0, 'upperLetter', 'Appendix %1', 0, 0, '', '<w:caps/><w:smallCaps w:val="0"/><w:sz w:val="16"/><w:szCs w:val="16"/>', 'nothing')}${lvl(1, 'upperLetter', '%2.', 0, 0, '', '', 'space')}${lvl(2, 'decimal', '%3)', 0, -202, '', '', 'space')}${lvl(3, 'lowerLetter', '%4)', 0, -404, '', '', 'space')}</w:abstractNum>` +
      `<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="5"/></w:num>${nums}</w:numbering>`;

export const SETTINGS = (tracking: boolean) =>
  `${HEAD}<w:settings ${NS}><w:zoom w:percent="100"/>${tracking ? '<w:trackRevisions/>' : ''}<w:autoHyphenation/><w:hyphenationZone w:val="202"/><w:doNotHyphenateCaps/><w:evenAndOddHeaders/><w:characterSpacingControl w:val="doNotCompress"/><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><m:mathPr><m:mathFont m:val="Cambria Math"/><m:defJc m:val="centerGroup"/></m:mathPr><w:doNotAutoCompressPictures/></w:settings>`;
