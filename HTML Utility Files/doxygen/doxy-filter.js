/**
 * @file doxy-filter.js
 * @brief Doxygen input filter: presents the project's JavaScript, CSS and HTML to Doxygen as C++.
 *
 * Doxygen has no JavaScript parser, so the Doxyfile runs every source through this filter
 * (`FILTER_PATTERNS`) and reads the output as C++ (`EXTENSION_MAPPING`). The filter prints one output line
 * per input line, so Doxygen's line numbers and source links still point at the real file. Usage:
 * `node doxy-filter.js <file>` (Doxygen calls it; the output goes to stdout).
 *
 * @par JavaScript (.js)
 * Only the top level is documented: column 0, or column 2 inside an IIFE wrapper such as app.js's. There:
 * - doc comments (`/ * * … * /`, `///`, trailing `/ * * < … * /`) are kept as they are;
 * - `function name(a, b = 1)` and `const name = (a) => …` become `function name(var a, var b = 1);`
 *   (C++ needs a type in front of each parameter name; `var` reads as "any value"). A destructured
 *   parameter `{ a, b } = {}` becomes `var opts`, a rest parameter `...xs` stays `var ...xs`;
 * - `const` / `let` / `var` declarations become `const NAME = value;`, keeping the initial value only when
 *   it is a plain literal (number, string, boolean, null);
 * - a section rule `// ---------- Title ----------` opens a Doxygen member group named Title (`@name`,
 *   `@{` … `@}`), so the docs list members under the same headings as the source;
 * - everything else (function bodies, plain `//` comments, statements) becomes an empty line.
 *
 * @par CSS (.css) and HTML (.html)
 * Only the doc comments are kept: `/ * * … * /` blocks in CSS, and `<!-- … -->` comments that contain
 * `@file` or `@page` in HTML (turned into `/ * * … * /`; lines of only `=` are dropped, since Markdown would
 * read them as a heading underline). Everything else becomes an empty line.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const lines = src.split(/\r?\n/);
const ext = path.extname(file).toLowerCase();

/** Index just past the bracket group that opens at `s[i]`, skipping strings; -1 if it isn't closed. */
function closeOf(s, i) {
  const open = s[i], close = { '(': ')', '[': ']', '{': '}' }[open];
  let depth = 0, q = null;
  for (let k = i; k < s.length; k++) {
    const ch = s[k];
    if (q) { if (ch === '\\') k++; else if (ch === q) q = null; continue; }
    if (ch === '\'' || ch === '"' || ch === '`') q = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') { depth--; if (depth === 0) return ch === close ? k + 1 : -1; }
  }
  return -1;
}

/** Split on commas that are outside brackets and strings. */
function splitTop(s) {
  const parts = []; let depth = 0, q = null, start = 0;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (q) { if (ch === '\\') k++; else if (ch === q) q = null; continue; }
    if (ch === '\'' || ch === '"' || ch === '`') q = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) { parts.push(s.slice(start, k)); start = k + 1; }
  }
  parts.push(s.slice(start));
  return parts.map(p => p.trim()).filter(Boolean);
}

const LITERAL = /^(-?\d[\d_.]*(e-?\d+)?|'[^'\\]*'|"[^"\\]*"|true|false|null)$/;

/** JS parameter list text -> C++-shaped parameter list. */
function params(list) {
  let n = 0;
  return splitTop(list).map(p => {
    if (p[0] === '{' || p[0] === '[') return n++ ? `var opts${n}` : 'var opts';
    const eq = p.indexOf('=');
    if (eq < 0) return `var ${p}`;
    const name = p.slice(0, eq).trim(), def = p.slice(eq + 1).trim();
    return LITERAL.test(def) || def === '{}' || def === '[]' ? `var ${name} = ${def}` : `var ${name}`;
  }).join(', ');
}

/** The doc comment trailing a declaration line, if any (the "after the member" form). */
const trailingDoc = l => { const k = l.lastIndexOf('/**<'); return k >= 0 && l.trimEnd().endsWith('*/') ? ' ' + l.slice(k).trim() : ''; };

/** One top-level JS declaration line -> its C++ stand-in, or '' when it isn't a declaration. */
function declaration(code, full) {
  let m = /^(async\s+)?function\s*\*?\s*([\w$]+)\s*\(/.exec(code);
  if (m) {
    const open = m[0].length - 1, end = closeOf(full, full.indexOf(code) + open);
    const list = end < 0 ? code.slice(open + 1) : full.slice(full.indexOf(code) + open + 1, end - 1);
    return `${m[1] ? 'async ' : ''}function ${m[2]}(${params(list)});`;
  }
  m = /^(const|let|var)\s+([\w$]+)\s*=\s*(async\s+)?/.exec(code);
  if (m) {
    const rest = code.slice(m[0].length), name = m[2], async = m[3] ? 'async ' : '';
    let fn = null;
    if (rest[0] === '(') {
      const end = closeOf(rest, 0);
      if (end > 0 && /^\s*=>/.test(rest.slice(end))) fn = rest.slice(1, end - 1);
      else if (end < 0 && !rest.startsWith('((')) fn = rest.slice(1); // parameter list continues on the next line
    } else if ((m = /^([\w$]+)\s*=>/.exec(rest))) fn = m[1];
    else if ((m = /^function\s*\*?\s*[\w$]*\s*\(/.exec(rest))) {
      const end = closeOf(rest, m[0].length - 1);
      fn = end > 0 ? rest.slice(m[0].length, end - 1) : rest.slice(m[0].length);
    }
    if (fn != null) return `${async}function ${name}(${params(fn)});`;
  }
  m = /^(const|let|var)\s+(.*)$/.exec(code);
  if (m) {
    if (/^[{[]/.test(m[2])) return ''; // destructuring: nothing to name
    let body = m[2].replace(/\s*\/\*\*<.*$/, '').replace(/\s*\/\/.*$/, '').trim();
    const complete = body.endsWith(';');
    if (complete) body = body.slice(0, -1);
    const decl = splitTop(body).map(d => {
      const k = /^([\w$]+)\s*(=\s*(.*))?$/s.exec(d);
      if (!k) return null;
      return k[3] != null && complete && LITERAL.test(k[3].trim()) ? `${k[1]} = ${k[3].trim()}` : k[1];
    });
    const names = complete ? decl.filter(Boolean) : [decl[0]].filter(Boolean);
    return names.length ? `${m[1]} ${names.join(', ')};` : '';
  }
  return '';
}

function filterJs() {
  const base = /^\(\s*\(\s*\)\s*=>\s*\{/m.test(src) ? 2 : 0; // app.js: one IIFE around everything
  const pad = ' '.repeat(base);
  const atBase = l => l.startsWith(pad) && l[base] !== ' ' && l[base] !== undefined;
  const out = [];
  let doc = false, other = false, group = false;
  for (const l of lines) {
    const t = l.trim();
    if (doc) { out.push(l); if (t.includes('*/')) doc = false; continue; }
    if (other) { out.push(''); if (t.includes('*/')) other = false; continue; }
    // Doc comments at the top level or further out (app.js's file header sits at column 0, outside its IIFE).
    const outer = l.length - l.trimStart().length <= base;
    if (outer && t.startsWith('/**') && !t.startsWith('/**/')) {
      out.push(l); if (!t.slice(3).includes('*/')) doc = true; continue;
    }
    if (t.startsWith('/*')) { out.push(''); if (!t.slice(2).includes('*/')) other = true; continue; }
    if (atBase(l) && t.startsWith('///')) { out.push(l); continue; }
    const rule = atBase(l) && /^\/\/\s*-{3,}\s*(.+?)\s*-{3,}\s*$/.exec(t);
    if (rule) {
      out.push(`${group ? '/** @} */ ' : ''}/** @name ${rule[1]} */ /** @{ */`);
      group = true; continue;
    }
    out.push(atBase(l) ? declaration(t, l) + trailingDoc(l) : '');
  }
  if (group) out[out.length - 1] += ' /** @} */';
  return out;
}

function filterCss() {
  let doc = false;
  return lines.map(l => {
    const t = l.trim();
    if (doc) { if (t.includes('*/')) doc = false; return l; }
    if (t.startsWith('/**')) { if (!t.slice(3).includes('*/')) doc = true; return l; }
    return '';
  });
}

function filterHtml() {
  const out = lines.map(() => '');
  for (let i = 0; i < lines.length; i++) {
    const k = lines[i].indexOf('<!--');
    if (k < 0) continue;
    let j = i; while (j < lines.length && !lines[j].includes('-->')) j++;
    const block = lines.slice(i, j + 1);
    if (!/@(file|page)\b/.test(block.join('\n'))) { i = j; continue; }
    // Drop "=====" banner runs, and dedent: the comment's own indentation would read as a Markdown code block.
    const body = block.map((l, n) => {
      let s = l;
      if (n === 0) s = s.slice(0, k) + '/**' + s.slice(k + 4);
      if (n === block.length - 1) s = s.replace('-->', '*/');
      return s.replace(/={5,}/g, '').trimEnd();
    });
    const indent = Math.min(...body.slice(1).filter(s => s.trim()).map(s => s.match(/^ */)[0].length));
    body.forEach((s, n) => { out[i + n] = n && Number.isFinite(indent) ? s.slice(Math.min(indent, s.match(/^ */)[0].length)) : s; });
    i = j;
  }
  return out;
}

const out = ext === '.js' ? filterJs() : ext === '.css' ? filterCss() : ext === '.html' ? filterHtml() : lines;
if (out.length !== lines.length) throw new Error(`doxy-filter: ${file}: line count changed`);
process.stdout.write(out.join('\n') + '\n');
