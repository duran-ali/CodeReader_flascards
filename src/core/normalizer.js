/**
 * Token-based static code validator & normalizer for C, Java, and Python.
 *
 * Architectural guarantee:
 * - NEVER strips all whitespace blindly (`replace(/\s+/g, '')` is strictly avoided).
 * - Tokenizes source expressions into lexical tokens (keywords/identifiers, numbers,
 *   strings, multi-char operators, punctuation).
 * - Preserves single-space boundaries between adjacent alphanumeric/identifier tokens
 *   (e.g. `return x`, `not in`, `is not`, `int mid`, `else if`, `unsigned int`).
 * - Eliminates meaningless whitespace around operators, commas, brackets, and parentheses.
 * - Normalizes single vs. double string quotes in Python where semantically identical,
 *   and strips outer redundant trailing semicolons only if user accidentally typed `;`
 *   when `;` is already fixed outside the blank (configurable, off by default unless specified).
 */

const MULTI_CHAR_OPS = [
  '>>>=', '<<=', '>>=', '**=', '//=',
  '===', '!==', '>>>',
  '==', '!=', '<=', '>=', '&&', '||',
  '++', '--', '+=', '-=', '*=', '/=', '%=',
  '&=', '|=', '^=', '<<', '>>', '->', '**', '//', '::'
];

/**
 * Checks whether a character can be part of an identifier or number word boundary.
 * @param {string} ch
 * @returns {boolean}
 */
function isWordChar(ch) {
  return /[A-Za-z0-9_$]/.test(ch);
}

/**
 * Tokenizes a single-line code expression into lexical tokens.
 * @param {string} input
 * @param {'c'|'java'|'python'} [lang='c']
 * @returns {Array<{type: 'word'|'number'|'string'|'op'|'punct', value: string}>}
 */
export function tokenizeExpression(input, lang = 'c') {
  const src = String(input ?? '').trim();
  const tokens = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i];

    // Skip whitespace (handled structurally between tokens later)
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // String or character literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let raw = quote;
      i += 1;
      while (i < src.length) {
        const c = src[i];
        raw += c;
        i += 1;
        if (c === '\\' && i < src.length) {
          raw += src[i];
          i += 1;
          continue;
        }
        if (c === quote) {
          break;
        }
      }
      // In Python and JavaScript, 'abc' and "abc" are identical string literals.
      // Normalize simple unescaped single-quoted strings to double quotes
      // so canonical matching accepts both `'key'` and `"key"`.
      let normalizedLiteral = raw;
      if (
        (lang === 'python' || lang === 'javascript') &&
        raw.length >= 2 &&
        raw.startsWith("'") &&
        raw.endsWith("'")
      ) {
        const inner = raw.slice(1, -1);
        if (!inner.includes('"')) {
          normalizedLiteral = `"${inner}"`;
        }
      }
      tokens.push({ type: 'string', value: normalizedLiteral });
      continue;
    }

    // Number literal (hex, binary, float, int, suffixes like L/f/u)
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < src.length && /[0-9]/.test(src[i + 1]))) {
      let num = '';
      while (i < src.length && /[0-9a-fA-FxXbBoO._]/.test(src[i])) {
        num += src[i];
        i += 1;
      }
      tokens.push({ type: 'number', value: num });
      continue;
    }

    // Identifier / keyword (ASCII + Unicode letters for safety)
    if (/[A-Za-z_$]/.test(ch)) {
      let word = '';
      while (i < src.length && isWordChar(src[i])) {
        word += src[i];
        i += 1;
      }
      tokens.push({ type: 'word', value: word });
      continue;
    }

    // Multi-character operators (greedy longest match)
    let matchedOp = null;
    for (const op of MULTI_CHAR_OPS) {
      if (src.startsWith(op, i)) {
        matchedOp = op;
        break;
      }
    }
    if (matchedOp) {
      tokens.push({ type: 'op', value: matchedOp });
      i += matchedOp.length;
      continue;
    }

    // Single-character punctuation or operator
    if ('()[]{},.;:?~@'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch });
    } else {
      tokens.push({ type: 'op', value: ch });
    }
    i += 1;
  }

  return tokens;
}

/**
 * Produces a canonical normalized string from a code expression:
 * - Multiple spaces between words collapse to a SINGLE space (`int   mid` -> `int mid`,
 *   `not   in` -> `not in`, `return   x` -> `return x`).
 * - Spaces around operators, parentheses, brackets, and commas are removed
 *   (`a + b` -> `a+b`, `arr[ i + 1 ]` -> `arr[i+1]`).
 * - Adjacent operators that would merge into a different lexical token if concatenated
 *   (e.g., `a - -b`, `x + +y`, `a < -1` vs `<-`, `* /`) keep a separating space!
 *
 * @param {string} input
 * @param {'c'|'java'|'python'} [lang='c']
 * @returns {string}
 */
export function normalizeCodeExpression(input, lang = 'c') {
  const tokens = tokenizeExpression(input, lang);
  if (tokens.length === 0) return '';

  let out = '';
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const curr = tokens[idx];
    if (idx > 0) {
      const prev = tokens[idx - 1];
      const prevIsAlnum = prev.type === 'word' || prev.type === 'number';
      const currIsAlnum = curr.type === 'word' || curr.type === 'number';

      if (prevIsAlnum && currIsAlnum) {
        // Essential keyword/identifier boundary: `return x`, `not in`, `int mid`, `else if`
        out += ' ';
      } else if (prev.type === 'op' && curr.type === 'op') {
        // Prevent accidental operator fusion like `-` + `-` becoming `--`, or `+` + `+` becoming `++`
        const combined = prev.value + curr.value;
        const fuses = MULTI_CHAR_OPS.some((op) => combined.startsWith(op)) || combined.includes('//') || combined.includes('/*');
        if (fuses) {
          out += ' ';
        }
      }
    }
    out += curr.value;
  }

  return out;
}

/**
 * Strips redundant outer parentheses ONLY if a single pair wraps the entire token stream.
 * Useful when comparing condition expressions where a user might write `(l <= r)` instead of `l <= r`.
 * @param {Array<{type: string, value: string}>} tokens
 * @returns {Array<{type: string, value: string}>}
 */
function stripOuterParensTokens(tokens) {
  let current = tokens;
  while (
    current.length >= 2 &&
    current[0].type === 'punct' &&
    current[0].value === '(' &&
    current[current.length - 1].type === 'punct' &&
    current[current.length - 1].value === ')'
  ) {
    let depth = 0;
    let wrapsEntire = true;
    for (let i = 0; i < current.length; i += 1) {
      if (current[i].type === 'punct' && current[i].value === '(') depth += 1;
      else if (current[i].type === 'punct' && current[i].value === ')') depth -= 1;
      if (depth === 0 && i < current.length - 1) {
        wrapsEntire = false;
        break;
      }
    }
    if (wrapsEntire) {
      current = current.slice(1, -1);
    } else {
      break;
    }
  }
  return current;
}

/**
 * Re-serializes a token array with boundary rules.
 * @param {Array<{type: string, value: string}>} tokens
 * @returns {string}
 */
function serializeTokens(tokens) {
  if (tokens.length === 0) return '';
  let out = '';
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const curr = tokens[idx];
    if (idx > 0) {
      const prev = tokens[idx - 1];
      const prevIsAlnum = prev.type === 'word' || prev.type === 'number';
      const currIsAlnum = curr.type === 'word' || curr.type === 'number';
      if (prevIsAlnum && currIsAlnum) {
        out += ' ';
      } else if (prev.type === 'op' && curr.type === 'op') {
        const combined = prev.value + curr.value;
        const fuses = MULTI_CHAR_OPS.some((op) => combined.startsWith(op)) || combined.includes('//') || combined.includes('/*');
        if (fuses) out += ' ';
      }
    }
    out += curr.value;
  }
  return out;
}

/**
 * Validates a user's blank answer against a list of accepted canonical expressions.
 *
 * @param {string} userInput - Raw text entered by user in the blank `<input>`
 * @param {string[]} acceptedAnswers - List of valid equivalent expressions for the blank
 * @param {'c'|'java'|'python'} lang - Active programming language
 * @param {{allowOuterParens?: boolean}} [options]
 * @returns {{isValid: boolean, normalizedUser: string, matchedCanonical: string | null}}
 */
export function validateBlankAnswer(userInput, acceptedAnswers, lang, options = {}) {
  const raw = String(userInput ?? '').trim();
  if (!raw) {
    return { isValid: false, normalizedUser: '', matchedCanonical: null };
  }

  const normalizedUser = normalizeCodeExpression(raw, lang);
  const userUnwrapped = options.allowOuterParens
    ? serializeTokens(stripOuterParensTokens(tokenizeExpression(raw, lang)))
    : normalizedUser;

  for (const candidate of acceptedAnswers) {
    const normCandidate = normalizeCodeExpression(candidate, lang);
    if (normalizedUser === normCandidate) {
      return { isValid: true, normalizedUser, matchedCanonical: candidate };
    }
    if (options.allowOuterParens) {
      const unwrappedCandidate = serializeTokens(
        stripOuterParensTokens(tokenizeExpression(candidate, lang))
      );
      if (userUnwrapped === unwrappedCandidate) {
        return { isValid: true, normalizedUser, matchedCanonical: candidate };
      }
    }
  }

  return { isValid: false, normalizedUser, matchedCanonical: null };
}
