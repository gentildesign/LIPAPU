// Puts every text of the dictionary behind T(): node tools/i18n-wrap.mjs [--write]
// Without --write it only reports what is still untranslated, which dictionary entries are unused and where a text is compared.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseAst } from 'rolldown/parseAst';

const root = join(import.meta.dirname, '..', 'src'), write = process.argv.includes('--write');
const { FR } = await import(pathToFileURL(join(root, 'core/fr.ts')).href);
const files = [], walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f) && !/^(fr|i18n|viewer|showroom|Scatter|signs)\.tsx?$/.test(f)) files.push(p); } };
walk(root);
const q = (s) => (s.includes("'") ? JSON.stringify(s) : `'${s}'`), used = new Set(), left = [], cmp = [];
const words = (s) => /[A-Za-zÀ-ÿ]{3,}/.test(s) && (/[A-Z][a-z]|[a-z]{2,} [a-z]{2,}|^[A-Z][A-Z -]{2,}$/.test(s));
const noise = /^(@|\.|#|https?:|\/)|^[a-z]+[A-Z]\w*$|^(Key|Digit|Arrow|Numpad|Page|Control|Shift|Alt|Meta|Bracket)[A-Z]|px |rgba?\(|gl_|uniform|vec[234]|^\w+(Texture|Matrix|Uniform)\b/;

for (const f of files) {
  const src = readFileSync(f, 'utf8'), ast = parseAst(src, { lang: 'tsx' }, f), edits = [], name = relative(root, f).replaceAll('\\', '/');
  const put = (n, text) => edits.push([n.start, n.end, text]);
  const go = (n, parents) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const c of n) go(c, parents); return; }
    if (!n.type) return;
    const p = parents[parents.length - 1];
    if (/^(ImportDeclaration|ExportAllDeclaration|TSLiteralType|TSTypeAliasDeclaration|TSInterfaceDeclaration|TSTypeAnnotation|TSTypeParameterInstantiation)$/.test(n.type)) return;
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'T') { const a = n.arguments[0]; if (a?.type === 'Literal') { used.add(a.value); if (!(a.value in FR)) left.push(`${name}: T(${a.value})`); } for (const c of n.arguments.slice(1)) go(c, [...parents, n]); return; }
    if (n.type === 'Literal' && typeof n.value === 'string') {
      const key = p?.type === 'Property' && p.key === n && !p.computed, comp = p?.type === 'BinaryExpression' && p.operator !== '+' || p?.type === 'SwitchCase';
      if (n.value in FR) { if (key) return; if (comp) { cmp.push(`${name}: ${src.slice(p.start, p.end).slice(0, 110)}`); return; } used.add(n.value); put(n, p?.type === 'JSXAttribute' ? `{T(${q(n.value)})}` : `T(${q(n.value)})`); } else if (!key && !comp && words(n.value) && !noise.test(n.value)) left.push(`${name}: ${n.value.slice(0, 150)}`);
      return;
    }
    if (n.type === 'JSXText') {
      const s = n.value.replace(/\s+/g, ' ').trim();
      if (s in FR) { used.add(s); const a = src.slice(n.start, n.end), i = a.search(/\S/), e = a.trimEnd().length; edits.push([n.start + i, n.start + e, `{T(${q(s)})}`]); } else if (words(s) || /[a-z]{3,}/.test(s)) left.push(`${name}: <${s.slice(0, 150)}>`);
      return;
    }
    if (n.type === 'TemplateLiteral') {
      const k = n.quasis.map((e, i) => e.value.cooked + (i < n.expressions.length ? `{${i}}` : '')).join('');
      if (k in FR && !(p?.type === 'TaggedTemplateExpression')) {
        used.add(k);
        // The expressions are wrapped first, on their own, then placed after the text
        const mark = edits.length;
        for (const e of n.expressions) go(e, [...parents, n]);
        const inner = edits.splice(mark), piece = (e) => { let o = src.slice(e.start, e.end); for (const [a, b, t] of inner.filter((x) => x[0] >= e.start && x[1] <= e.end).sort((x, y) => y[0] - x[0])) o = o.slice(0, a - e.start) + t + o.slice(b - e.start); return o; };
        put(n, `T(${q(k)}${n.expressions.map((e) => ', ' + piece(e)).join('')})`);
        return;
      }
      if (words(k) && !noise.test(k) && k.length < 300) left.push(`${name}: \`${k.slice(0, 150)}\``);
    }
    for (const c of Object.keys(n)) if (c !== 'type' && c !== 'parent' && c !== 'typeAnnotation' && c !== 'typeArguments') go(n[c], [...parents, n]);
  };
  go(ast.body, []);
  if (!edits.length) continue;
  let out = src;
  for (const [a, b, t] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + t + out.slice(b);
  if (!/import \{[^}]*\bT\b[^}]*\} from '@\/core\/i18n'/.test(out)) { const L = out.split('\n'), i = L.findIndex((l) => /^import .*from '@\//.test(l)), at = i >= 0 ? i : Math.max(0, L.findIndex((l) => l.startsWith('import'))); L.splice(at, 0, "import { T } from '@/core/i18n';"); out = L.join('\n'); }
  if (write) writeFileSync(f, out);
  console.log(`${name}: ${edits.length}`);
}
console.log('\n-- compared', cmp.length); console.log(cmp.join('\n'));
const un = Object.keys(FR).filter((k) => !used.has(k)); console.log('\n-- unused', un.length); console.log(un.join('\n'));
const L = [...new Set(left)]; console.log('\n-- untranslated', L.length); console.log(L.join('\n'));
