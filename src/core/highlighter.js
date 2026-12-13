/**
 * Safe DOM-based Syntax Highlighter & Skeleton Line Parser.
 *
 * Security & Rendering Contract:
 * - NEVER uses `innerHTML` for code blocks or user inputs.
 * - Preserves `<`, `>`, `&`, `"`, `'` literally via `document.createTextNode` / `span.textContent`
 *   (critical for `#include <stdio.h>`, `List<Integer>`, `a && b`, `i <= n`).
 * - Supports C, Java, and Python keywords, types, preprocessor directives, comments, strings, and numbers.
 * - Parses Assisted Coding skeleton templates containing `{{BLANK_ID}}` placeholders into
 *   line-by-line segments so fixed indentation, operators, and trailing `;` remain outside `<input>`.
 */

const KEYWORDS = {
  c: new Set([
    'if', 'else', 'while', 'for', 'do', 'switch', 'case', 'default',
    'break', 'continue', 'return', 'sizeof', 'typedef', 'struct', 'enum', 'const', 'NULL'
  ]),
  cpp: new Set([
    'if', 'else', 'while', 'for', 'do', 'switch', 'case', 'default',
    'break', 'continue', 'return', 'sizeof', 'typedef', 'struct', 'class', 'public', 'private',
    'const', 'auto', 'nullptr', 'true', 'false', 'using', 'namespace', 'template', 'typename', 'new', 'delete'
  ]),
  java: new Set([
    'if', 'else', 'while', 'for', 'do', 'switch', 'case', 'default',
    'break', 'continue', 'return', 'new', 'class', 'public', 'private', 'protected',
    'static', 'final', 'this', 'null', 'true', 'false', 'import', 'throw', 'throws'
  ]),
  python: new Set([
    'def', 'class', 'if', 'elif', 'else', 'while', 'for', 'in', 'not', 'and', 'or', 'is',
    'break', 'continue', 'return', 'None', 'True', 'False', 'pass', 'import', 'from', 'as', 'lambda'
  ]),
  javascript: new Set([
    'function', 'const', 'let', 'var', 'if', 'else', 'while', 'for', 'do', 'of', 'in',
    'switch', 'case', 'default', 'break', 'continue', 'return', 'new', 'class', 'constructor',
    'this', 'null', 'undefined', 'true', 'false', 'typeof', 'instanceof', 'throw'
  ])
};

const TYPES = {
  c: new Set([
    'void', 'int', 'long', 'short', 'char', 'float', 'double', 'unsigned', 'signed', 'size_t', 'bool'
  ]),
  cpp: new Set([
    'void', 'int', 'long', 'short', 'char', 'float', 'double', 'unsigned', 'signed', 'size_t', 'bool',
    'std', 'vector', 'string', 'queue', 'deque', 'stack', 'priority_queue', 'unordered_map',
    'unordered_set', 'map', 'set', 'pair', 'numeric_limits', 'INT_MAX', 'INT_MIN'
  ]),
  java: new Set([
    'void', 'int', 'long', 'short', 'byte', 'char', 'float', 'double', 'boolean',
    'Integer', 'String', 'List', 'ArrayList', 'LinkedList', 'Queue', 'Deque', 'ArrayDeque',
    'Map', 'HashMap', 'Set', 'HashSet', 'Arrays', 'Collections', 'Math', 'Object', 'PriorityQueue'
  ]),
  python: new Set([
    'len', 'range', 'enumerate', 'list', 'dict', 'set', 'tuple', 'int', 'float', 'str', 'bool',
    'min', 'max', 'abs', 'sum', 'sorted', 'reversed', 'deque', 'heapq'
  ]),
  javascript: new Set([
    'Array', 'Map', 'Set', 'Math', 'Number', 'String', 'Object', 'Infinity', 'NaN', 'BigInt'
  ])
};

/**
 * Splits a single line of code (with no placeholders) into typed syntax tokens for safe DOM rendering.
 * Every character of `line` is preserved verbatim in concatenation of returned token values.
 *
 * @param {string} line
 * @param {'c'|'java'|'python'} lang
 * @returns {Array<{kind: 'plain'|'keyword'|'type'|'string'|'comment'|'number'|'preproc'|'func', text: string}>}
 */
export function tokenizeHighlightLine(line, lang) {
  const tokens = [];
  const src = String(line ?? '');
  if (src.length === 0) return tokens;

  let i = 0;

  // C / C++ preprocessor directive at start of line (e.g. `#include <vector>`)
  if ((lang === 'c' || lang === 'cpp') && /^\s*#/.test(src)) {
    tokens.push({ kind: 'preproc', text: src });
    return tokens;
  }

  const kwSet = KEYWORDS[lang] || KEYWORDS.c;
  const typeSet = TYPES[lang] || TYPES.c;

  while (i < src.length) {
    const ch = src[i];

    // Whitespace
    if (/\s/.test(ch)) {
      let ws = '';
      while (i < src.length && /\s/.test(src[i])) {
        ws += src[i];
        i += 1;
      }
      tokens.push({ kind: 'plain', text: ws });
      continue;
    }

    // Single-line comments (`//` in C/Java, `#` in Python)
    if ((lang !== 'python' && src.startsWith('//', i)) || (lang === 'python' && ch === '#')) {
      tokens.push({ kind: 'comment', text: src.slice(i) });
      break;
    }

    // Inline `/* ... */` comment in C/Java
    if (lang !== 'python' && src.startsWith('/*', i)) {
      const endIdx = src.indexOf('*/', i + 2);
      if (endIdx === -1) {
        tokens.push({ kind: 'comment', text: src.slice(i) });
        break;
      } else {
        tokens.push({ kind: 'comment', text: src.slice(i, endIdx + 2) });
        i = endIdx + 2;
        continue;
      }
    }

    // String / char literal
    if (ch === '"' || ch === "'") {
      const q = ch;
      let lit = q;
      i += 1;
      while (i < src.length) {
        const c = src[i];
        lit += c;
        i += 1;
        if (c === '\\' && i < src.length) {
          lit += src[i];
          i += 1;
          continue;
        }
        if (c === q) break;
      }
      tokens.push({ kind: 'string', text: lit });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      let num = '';
      while (i < src.length && /[0-9a-fA-FxXbB._]/.test(src[i])) {
        num += src[i];
        i += 1;
      }
      tokens.push({ kind: 'number', text: num });
      continue;
    }

    // Identifiers / keywords / types / function calls
    if (/[A-Za-z_$]/.test(ch)) {
      let word = '';
      while (i < src.length && /[A-Za-z0-9_$]/.test(src[i])) {
        word += src[i];
        i += 1;
      }
      let kind = 'plain';
      if (kwSet.has(word)) {
        kind = 'keyword';
      } else if (typeSet.has(word)) {
        kind = 'type';
      } else if (i < src.length && src[i] === '(') {
        kind = 'func';
      }
      tokens.push({ kind, text: word });
      continue;
    }

    // Operators & punctuation
    let punct = ch;
    i += 1;
    tokens.push({ kind: 'plain', text: punct });
  }

  return tokens;
}

/**
 * Parses a multi-line skeleton template containing `{{blankId}}` markers into structured lines.
 * Each line is an array of segments:
 *   - `{ type: 'code', text: string }`
 *   - `{ type: 'blank', blankId: string }`
 *
 * @param {string} template
 * @returns {Array<Array<{type: 'code', text: string} | {type: 'blank', blankId: string}>>}
 */
export function parseSkeletonLines(template) {
  const rawLines = String(template ?? '').replace(/\r\n/g, '\n').split('\n');
  const markerRegex = /\{\{([A-Za-z0-9_-]+)\}\}/g;

  return rawLines.map((line) => {
    const segments = [];
    let lastIndex = 0;
    markerRegex.lastIndex = 0;
    let match = markerRegex.exec(line);

    while (match !== null) {
      if (match.index > lastIndex) {
        segments.push({ type: 'code', text: line.slice(lastIndex, match.index) });
      }
      segments.push({ type: 'blank', blankId: match[1] });
      lastIndex = match.index + match[0].length;
      match = markerRegex.exec(line);
    }

    if (lastIndex < line.length) {
      segments.push({ type: 'code', text: line.slice(lastIndex) });
    }

    if (segments.length === 0) {
      segments.push({ type: 'code', text: '' });
    }

    return segments;
  });
}

/**
 * Reconstructs full source code by substituting `{{blankId}}` placeholders with each blank's
 * primary canonical answer (`blanks[blankId].canonical[0]`).
 * Used by the validation script to verify syntactic validity of skeleton + answers!
 *
 * @param {string} template
 * @param {Record<string, {canonical: string[]}>} blanksMap
 * @returns {string}
 */
export function assembleCompletedCode(template, blanksMap) {
  return String(template ?? '').replace(/\{\{([A-Za-z0-9_-]+)\}\}/g, (_, blankId) => {
    const entry = blanksMap?.[blankId];
    if (!entry || !Array.isArray(entry.canonical) || entry.canonical.length === 0) {
      throw new Error(`Missing canonical answer for blank '{{${blankId}}}'`);
    }
    return entry.canonical[0];
  });
}

/**
 * Appends highlighted `<span>` / TextNodes for a code fragment into a target DOM container
 * without ever touching `innerHTML`.
 *
 * @param {HTMLElement | DocumentFragment} container
 * @param {string} codeFragment
 * @param {'c'|'java'|'python'} lang
 * @param {Document} [doc=document]
 */
export function appendHighlightedNodes(container, codeFragment, lang, doc = document) {
  const tokens = tokenizeHighlightLine(codeFragment, lang);
  for (const tok of tokens) {
    if (tok.kind === 'plain') {
      container.appendChild(doc.createTextNode(tok.text));
    } else {
      const span = doc.createElement('span');
      span.className = `tok-${tok.kind}`;
      span.textContent = tok.text;
      container.appendChild(span);
    }
  }
}
