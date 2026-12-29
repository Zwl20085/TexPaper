import './env';
import { readFileSync } from 'node:fs';
import { Problem } from './fail';
import { checkArgs, serve } from './mcp';
import { OPS, type Op } from './ops';

const NAME = 'texpaper',
  flag = (k: string) => `--${k.replace(/_/g, '-')}`;
const usage = (o: Op) =>
  `${NAME} ${o.name.replace(/_/g, '-')} ${Object.entries(o.params)
    .filter(([, p]) => p.bare)
    .map(([k, p]) => `<${k}${p.type === 'strings' ? '…' : ''}>`)
    .join(' ')}`;
const help = (o?: Op) =>
  o
    ? `${o.about}\n\n  ${usage(o)}\n\n${Object.entries(o.params)
        .map(
          ([k, p]) =>
            `  ${(p.bare ? `<${k}>` : p.type === 'boolean' ? flag(k) : `${flag(k)} …`).padEnd(16)} ${p.about}${p.one ? ` (${p.one.join(', ')})` : ''}${p.need && !p.bare ? '. Needed' : ''}`,
        )
        .join('\n')}`
    : `TexPaper ${__BUILD__}: read, change, check and export IEEE papers from a terminal or an AI agent.\n\n${OPS.map((o) => `  ${o.name.replace(/_/g, '-').padEnd(16)} ${o.about.split(/(?<=\.) /)[0]}`).join('\n')}\n  ${'mcp'.padEnd(16)} Serve the same commands to an AI agent over the Model Context Protocol.\n\n  ${NAME} help <command> explains one of them. A value of - is read from standard input.\n  Changes are recorded as tracked changes; --no-track turns that off, --author sets the name.`;
function parse(o: Op, argv: string[]) {
  const a: Record<string, unknown> = {},
    bare = Object.entries(o.params).filter(([, p]) => p.bare);
  let at = 0,
    only = false;
  const stdin = (v: string) => (v === '-' ? readFileSync(0, 'utf8') : v);
  const put = (k: string, v: string) => {
    const p = o.params[k];
    if (p.type === 'strings') (a[k] ??= [] as string[]) && (a[k] as string[]).push(v);
    else a[k] = p.type === 'number' ? Number(v) : stdin(v);
  };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '--' && !only) {
      only = true;
      continue;
    }
    if (!only && s.startsWith('--')) {
      let [k, v] = s.slice(2).split(/=([\s\S]*)/) as [string, string | undefined];
      let on = true;
      if (k.startsWith('no-') && !(k.replace(/-/g, '_') in o.params)) {
        k = k.slice(3);
        on = false;
      }
      k = k.replace(/-/g, '_');
      const p = o.params[k];
      if (!p) throw new Problem(`${o.name} has no ${s.split('=')[0]}.\n\n${help(o)}`);
      if (p.type === 'boolean') {
        a[k] = v === undefined ? on : v !== 'false';
        continue;
      }
      v ??= argv[++i];
      if (v === undefined) throw new Problem(`${s} needs a value.`);
      put(k, v);
      continue;
    }
    const b = bare[at];
    if (!b) throw new Problem(`“${s}” is one word too many. Put texts with spaces in quotes.\n\n${help(o)}`);
    put(b[0], s);
    if (b[1].type !== 'strings') at++;
  }
  return a;
}
async function main(argv: string[]) {
  const author = process.env.TEXPAPER_AUTHOR ?? '',
    cmd = (argv[0] ?? 'help').replace(/-/g, '_');
  if (cmd === 'mcp') return serve(__BUILD__, author);
  const find = (n = '') => OPS.find((o) => o.name === n.replace(/-/g, '_'));
  if (['help', '__help', '_h'].includes(cmd)) return void console.log(help(find(argv[1])));
  if (cmd === '__version') return void console.log(__BUILD__);
  const o = find(cmd);
  if (!o) throw new Problem(`There is no command ${argv[0]}.\n\n${help()}`);
  if (argv.includes('--help')) return void console.log(help(o));
  const a = parse(o, argv.slice(1));
  checkArgs(o, a);
  console.log(await o.run(a, author || 'AI agent'));
}
main(process.argv.slice(2)).then(
  () => {
    process.exitCode ??= 0;
  },
  (e) => {
    console.error(e instanceof Problem ? e.message : `TexPaper failed: ${(e as Error)?.stack ?? e}`);
    process.exitCode = 1;
  },
);
