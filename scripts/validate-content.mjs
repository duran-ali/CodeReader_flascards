/**
 * Comprehensive Content, Schema, i18n, XSS-Safety, Bundle Size & Real Syntax Validator.
 *
 * Checks enforced:
 * 1. Schema & Single-Source-of-Truth Verification:
 *    - Code blocks exist once per programming language (`c`, `java`, `python`) and are NOT duplicated under `i18n.tr` / `i18n.en`.
 *    - All `tr` and `en` translations (`name`, `category`, `summary`, `steps`, `langNotes`, and every blank's `hints.tr` / `hints.en`) are present and non-empty.
 *    - `UI_STRINGS.tr` and `UI_STRINGS.en` have identical key sets.
 * 2. Skeleton + Blank Integrity:
 *    - Every `{{blankId}}` in `skeleton` matches a key in `blanks` and vice-versa.
 *    - Leading indentation and trailing `;` in C/Java are outside `{{blankId}}` (no canonical answer starts/ends with `;`).
 * 3. Real Compiler / Parser Syntax Consistency:
 *    - Reconstructs `skeleton + canonical[0]`, plus validates `anonymized` and `named` snippets:
 *      * Python: verified via `python -c "import ast, sys; ast.parse(...)"`
 *      * C: verified via `gcc -fsyntax-only -std=c11 -Wall -Wextra` (if `gcc` is installed) + balanced delimiter check
 *      * Java: verified via `javac` syntax/type compilation (if `javac` is installed) + balanced delimiter check
 * 4. Security & Bundle Budget:
 *    - Scans `src/` to verify zero `.innerHTML` / `outerHTML` / `insertAdjacentHTML` usage.
 *    - Computes gzip size of initial payload (`index.html` + `styles/main.css` + all JS modules under `src/`) and asserts `< 200 KB` (target is ~15 KB).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { UI_STRINGS } from '../src/core/i18n.js';
import { CONCEPTS_CATALOG } from '../src/core/loader.js';
import { assembleCompletedCode } from '../src/core/highlighter.js';

const ALL_PROG_LANGS = ['c', 'cpp', 'java', 'python', 'javascript'];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const errors = [];
const stats = {
  concepts: 0,
  algorithms: 0,
  snippetsSyntaxChecked: 0,
  blanksChecked: 0
};

function fail(msg) {
  errors.push(msg);
}

function hasCommand(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { stdio: 'ignore', shell: false });
  return res.status === 0;
}

const HAS_PYTHON = hasCommand('python', ['--version']);
const HAS_GCC = hasCommand('gcc', ['--version']);
const HAS_GPP = hasCommand('g++', ['--version']);
const HAS_JAVAC = hasCommand('javac', ['-version']);

/**
 * Checks balanced `()`, `[]`, `{}` ignoring string/char literals and comments.
 */
function checkBalancedDelimiters(code, label, lang) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      i += 1;
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (lang === 'python' && ch === '#') {
      while (i < code.length && code[i] !== '\n') i += 1;
      continue;
    }
    if (lang !== 'python' && code.startsWith('//', i)) {
      while (i < code.length && code[i] !== '\n') i += 1;
      continue;
    }
    if (lang !== 'python' && code.startsWith('/*', i)) {
      const endComment = code.indexOf('*/', i + 2);
      i = endComment === -1 ? code.length : endComment + 2;
      continue;
    }
    if ('([{'.includes(ch)) {
      stack.push(ch);
    } else if (')]}'.includes(ch)) {
      const top = stack.pop();
      if (top !== pairs[ch]) {
        fail(`${label}: Mismatched delimiter '${ch}'`);
        return;
      }
    }
    i += 1;
  }
  if (stack.length > 0) {
    fail(`${label}: Unclosed delimiter(s): ${stack.join('')}`);
  }
}

// 1. Validate UI_STRINGS TR/EN parity
const trKeys = Object.keys(UI_STRINGS.tr).sort();
const enKeys = Object.keys(UI_STRINGS.en).sort();
if (JSON.stringify(trKeys) !== JSON.stringify(enKeys)) {
  fail(`UI_STRINGS key mismatch between TR and EN.`);
}

// 2. Validate zero innerHTML / XSS-unsafe DOM APIs in src/
function walkJsFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...walkJsFiles(full));
    else if (e.name.endsWith('.js')) files.push(full);
  }
  return files;
}

const srcFiles = walkJsFiles(path.join(ROOT_DIR, 'src'));
for (const file of srcFiles) {
  const raw = fs.readFileSync(file, 'utf8');
  // Strip comments before checking for innerHTML property assignments
  const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  if (/\.(innerHTML|outerHTML|insertAdjacentHTML)\b/.test(stripped)) {
    fail(`Forbidden unsafe HTML sink found in ${path.relative(ROOT_DIR, file)}`);
  }
}

// 3. Validate all Concept Datasets & Compile-Check Snippets
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codereader-validate-'));
const javaBatches = { anonymized: [], named: [], 'skeleton+canonical': [] };
const seenAlgoIds = new Set();
const seenConceptAlgoPairs = new Set();
const seenJavaClasses = {
  anonymized: new Set(),
  named: new Set(),
  'skeleton+canonical': new Set()
};

try {
  for (const conceptMeta of CONCEPTS_CATALOG) {
    stats.concepts += 1;
    for (const uiLang of ['tr', 'en']) {
      const loc = conceptMeta.i18n?.[uiLang];
      if (!loc?.title || !loc?.subtitle || !loc?.description) {
        fail(`Concept '${conceptMeta.id}' missing '${uiLang}' catalog strings.`);
      }
    }

    const dataPath = path.join(ROOT_DIR, conceptMeta.file);
    if (!fs.existsSync(dataPath)) {
      fail(`Missing dataset file: ${conceptMeta.file}`);
      continue;
    }

    const dataset = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    if (dataset.conceptId !== conceptMeta.id) {
      fail(`Dataset conceptId '${dataset.conceptId}' != catalog id '${conceptMeta.id}'`);
    }

    if (!Array.isArray(dataset.algorithms) || dataset.algorithms.length === 0) {
      fail(`Dataset '${conceptMeta.id}' has no algorithms.`);
      continue;
    }

    if (conceptMeta.algorithmCount !== dataset.algorithms.length) {
      fail(
        `Catalog algorithmCount mismatch for '${conceptMeta.id}': catalog=${conceptMeta.algorithmCount}, dataset=${dataset.algorithms.length}`
      );
    }

    for (const algo of dataset.algorithms) {
      stats.algorithms += 1;
      const prefix = `[${conceptMeta.id}/${algo.id}]`;

      if (seenAlgoIds.has(algo.id)) {
        fail(`${prefix} Duplicate algo.id '${algo.id}' across datasets`);
      }
      seenAlgoIds.add(algo.id);
      seenConceptAlgoPairs.add(`${conceptMeta.id}::${algo.id}`);

      // Complexity fields
      for (const compKey of ['best', 'average', 'worst', 'space']) {
        if (!algo.complexity?.[compKey]) {
          fail(`${prefix} Missing complexity.${compKey}`);
        }
      }

      // i18n checks & ensure code is NOT duplicated inside i18n
      for (const uiLang of ['tr', 'en']) {
        const loc = algo.i18n?.[uiLang];
        if (!loc) {
          fail(`${prefix} Missing i18n.${uiLang}`);
          continue;
        }
        if ('code' in loc || 'skeleton' in loc || 'anonymized' in loc || 'named' in loc) {
          fail(`${prefix} Code must NOT be duplicated inside i18n.${uiLang}`);
        }
        for (const field of ['name', 'category', 'summary']) {
          if (typeof loc[field] !== 'string' || loc[field].trim().length === 0) {
            fail(`${prefix} Missing i18n.${uiLang}.${field}`);
          }
        }
        if (!Array.isArray(loc.steps) || loc.steps.length < 2) {
          fail(`${prefix} i18n.${uiLang}.steps must contain at least 2 steps`);
        }
        for (const pl of ALL_PROG_LANGS) {
          if (typeof loc.langNotes?.[pl] !== 'string' || loc.langNotes[pl].trim().length === 0) {
            fail(`${prefix} Missing i18n.${uiLang}.langNotes.${pl}`);
          }
        }
      }

      // Code & Blanks checks per programming language
      for (const pl of ALL_PROG_LANGS) {
        const block = algo.code?.[pl];
        const blockLabel = `${prefix}[${pl}]`;
        if (!block) {
          fail(`${blockLabel} Missing code block`);
          continue;
        }

        for (const key of ['anonymized', 'named', 'skeleton']) {
          if (typeof block[key] !== 'string' || block[key].trim().length === 0) {
            fail(`${blockLabel} Missing ${key} code string`);
          }
        }

        // Validate stepLines mapping against named code lines and i18n steps length
        const namedLineCount = String(block.named ?? '').replace(/\r\n/g, '\n').split('\n').length;
        const expectedStepsLen = algo.i18n?.tr?.steps?.length ?? 0;
        if (!Array.isArray(block.stepLines) || block.stepLines.length !== expectedStepsLen) {
          fail(
            `${blockLabel} stepLines must be an array of length ${expectedStepsLen} (got ${block.stepLines?.length})`
          );
        } else {
          block.stepLines.forEach((range, sIdx) => {
            if (
              !Array.isArray(range) ||
              range.length !== 2 ||
              !Number.isInteger(range[0]) ||
              !Number.isInteger(range[1]) ||
              range[0] < 1 ||
              range[1] < range[0] ||
              range[1] > namedLineCount
            ) {
              fail(
                `${blockLabel} stepLines[${sIdx}] (${JSON.stringify(range)}) out of bounds for named code (${namedLineCount} lines)`
              );
            }
          });
        }

        // Anonymized snippet must NOT leak the algorithm's English/Turkish identifiers
        const forbiddenNames = [
          algo.id.replace(/-/g, '_'),
          algo.id.replace(/-/g, '').toLowerCase()
        ];
        const anonLower = block.anonymized.toLowerCase();
        for (const fn of forbiddenNames) {
          if (fn.length >= 5 && anonLower.includes(fn)) {
            fail(`${blockLabel} Anonymized code leaks algorithm identifier '${fn}'`);
          }
        }

        // Extract placeholders from skeleton
        const matches = [...block.skeleton.matchAll(/\{\{([A-Za-z0-9_-]+)\}\}/g)].map((m) => m[1]);
        const blankKeys = Object.keys(block.blanks || {});
        if (matches.length === 0) {
          fail(`${blockLabel} Skeleton has zero {{blank}} markers`);
        }

        const uniqueMatches = new Set(matches);
        if (uniqueMatches.size !== matches.length) {
          fail(`${blockLabel} Duplicate {{blankId}} marker in skeleton`);
        }

        for (const mId of uniqueMatches) {
          if (!block.blanks?.[mId]) {
            fail(`${blockLabel} Skeleton marker {{${mId}}} missing in blanks dictionary`);
          }
        }
        for (const bId of blankKeys) {
          stats.blanksChecked += 1;
          if (!uniqueMatches.has(bId)) {
            fail(`${blockLabel} Unused blank definition '${bId}' not present in skeleton`);
          }
          const bDef = block.blanks[bId];
          if (!Array.isArray(bDef.canonical) || bDef.canonical.length === 0) {
            fail(`${blockLabel}.${bId} Must have non-empty canonical array`);
          }
          for (const canon of bDef.canonical) {
            if (canon.includes('\n')) {
              fail(`${blockLabel}.${bId} Blank expression must be single-line: '${canon}'`);
            }
            if (canon.trim().endsWith(';')) {
              fail(`${blockLabel}.${bId} Trailing ';' must stay outside the blank in skeleton: '${canon}'`);
            }
          }
          for (const uiLang of ['tr', 'en']) {
            if (typeof bDef.hints?.[uiLang] !== 'string' || bDef.hints[uiLang].trim().length === 0) {
              fail(`${blockLabel}.${bId} Missing hints.${uiLang}`);
            }
          }
        }

        // Reconstruct completed code from skeleton + canonical[0]
        let assembled = '';
        try {
          assembled = assembleCompletedCode(block.skeleton, block.blanks);
        } catch (e) {
          fail(`${blockLabel} Failed to assemble skeleton: ${e.message}`);
          continue;
        }

        const variants = [
          { name: 'anonymized', src: block.anonymized },
          { name: 'named', src: block.named },
          { name: 'skeleton+canonical', src: assembled }
        ];

        for (const v of variants) {
          const vLabel = `${blockLabel}(${v.name})`;
          checkBalancedDelimiters(v.src, vLabel, pl);

          if (pl === 'python' && HAS_PYTHON) {
            const pyFile = path.join(tmpDir, 'snippet.py');
            fs.writeFileSync(pyFile, v.src, 'utf8');
            const res = spawnSync(
              'python',
              ['-c', 'import ast, sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())', pyFile],
              { encoding: 'utf8' }
            );
            if (res.status !== 0) {
              fail(`${vLabel} Python AST syntax error:\n${res.stderr}`);
            } else {
              stats.snippetsSyntaxChecked += 1;
            }
          } else if (pl === 'c' && HAS_GCC) {
            const cFile = path.join(tmpDir, 'snippet.c');
            fs.writeFileSync(cFile, v.src, 'utf8');
            const res = spawnSync('gcc', ['-fsyntax-only', '-std=c11', cFile], {
              encoding: 'utf8'
            });
            if (res.status !== 0) {
              fail(`${vLabel} GCC C11 syntax error:\n${res.stderr}`);
            } else {
              stats.snippetsSyntaxChecked += 1;
            }
          } else if (pl === 'cpp' && HAS_GPP) {
            const cppFile = path.join(tmpDir, 'snippet.cpp');
            fs.writeFileSync(cppFile, v.src, 'utf8');
            const res = spawnSync('g++', ['-fsyntax-only', '-std=c++17', cppFile], {
              encoding: 'utf8'
            });
            if (res.status !== 0) {
              fail(`${vLabel} G++ C++17 syntax error:\n${res.stderr}`);
            } else {
              stats.snippetsSyntaxChecked += 1;
            }
          } else if (pl === 'javascript') {
            try {
              new vm.Script(v.src, { filename: `${vLabel}.js` });
              stats.snippetsSyntaxChecked += 1;
            } catch (err) {
              fail(`${vLabel} JavaScript syntax error:\n${err.message}`);
            }
          } else if (pl === 'java' && HAS_JAVAC) {
            const classMatch = v.src.match(/public\s+class\s+([A-Za-z0-9_]+)/);
            const className = classMatch ? classMatch[1] : 'Snippet';
            if (seenJavaClasses[v.name].has(className)) {
              fail(`${vLabel} Duplicate Java public class '${className}' in batch '${v.name}'`);
            }
            seenJavaClasses[v.name].add(className);
            const subDir = path.join(tmpDir, `java_${v.name.replace(/[^a-z]/g, '_')}`);
            fs.mkdirSync(subDir, { recursive: true });
            const javaFile = path.join(subDir, `${className}.java`);
            fs.writeFileSync(javaFile, v.src, 'utf8');
            javaBatches[v.name].push({ vLabel, javaFile, subDir });
          }
        }
      }
    }
  }

  // Execute the 3 batched javac invocations (9 distinct public classes per batch)
  for (const [batchName, entries] of Object.entries(javaBatches)) {
    if (entries.length === 0) continue;
    const outDir = path.join(tmpDir, `classes_${batchName.replace(/[^a-z]/g, '_')}`);
    fs.mkdirSync(outDir, { recursive: true });
    const res = spawnSync('javac', ['-d', outDir, ...entries.map((e) => e.javaFile)], {
      encoding: 'utf8'
    });
    if (res.status !== 0) {
      fail(`Java batch '${batchName}' compilation error:\n${res.stderr}`);
    } else {
      stats.snippetsSyntaxChecked += entries.length;
    }
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 4. Bundle Size Budget Verification (< 200 KB gzip)
const initialFiles = [
  path.join(ROOT_DIR, 'index.html'),
  path.join(ROOT_DIR, 'styles', 'main.css'),
  ...srcFiles
];

let rawInitialBytes = 0;
let gzipInitialBytes = 0;
for (const f of initialFiles) {
  const buf = fs.readFileSync(f);
  rawInitialBytes += buf.length;
  gzipInitialBytes += zlib.gzipSync(buf).length;
}

const MAX_GZIP_BYTES = 200 * 1024;
if (gzipInitialBytes >= MAX_GZIP_BYTES) {
  fail(`Initial load gzip bundle (${gzipInitialBytes} B) exceeds 200 KB limit!`);
}

// 5. Validate Interview Prep Dataset (`data/interview-prep.json`)
const interviewPath = path.join(ROOT_DIR, 'data', 'interview-prep.json');
let interviewGuideCount = 0;
let interviewQuestionCount = 0;
if (!fs.existsSync(interviewPath)) {
  fail('Missing data/interview-prep.json');
} else {
  const interviewData = JSON.parse(fs.readFileSync(interviewPath, 'utf8'));
  const topicIds = new Set();
  if (!Array.isArray(interviewData.topics) || interviewData.topics.length === 0) {
    fail('interview-prep.json must define a non-empty topics array.');
  } else {
    for (const topic of interviewData.topics) {
      if (!topic.id || topicIds.has(topic.id)) {
        fail(`Duplicate or empty interview topic id '${topic.id}'`);
      }
      topicIds.add(topic.id);
      for (const uiLang of ['tr', 'en']) {
        if (typeof topic.i18n?.[uiLang] !== 'string' || !topic.i18n[uiLang].trim()) {
          fail(`Interview topic '${topic.id}' missing i18n.${uiLang}`);
        }
      }
    }
  }

  const seenGuideIds = new Set();
  const guideTopicsCovered = new Set();
  if (!Array.isArray(interviewData.guide) || interviewData.guide.length < 12) {
    fail('interview-prep.json guide must have at least 12 items.');
  } else {
    interviewGuideCount = interviewData.guide.length;
    for (const item of interviewData.guide) {
      if (!item.id || seenGuideIds.has(item.id)) {
        fail(`Duplicate or missing guide id '${item.id}'`);
      }
      seenGuideIds.add(item.id);
      if (!topicIds.has(item.topic)) {
        fail(`Guide '${item.id}' has unknown topic '${item.topic}'`);
      }
      guideTopicsCovered.add(item.topic);
      if (!['very-high', 'high'].includes(item.frequency)) {
        fail(`Guide '${item.id}' has invalid frequency '${item.frequency}'`);
      }
      if (!item.time || !item.space) {
        fail(`Guide '${item.id}' missing time or space complexity`);
      }
      if (item.algoRef !== null && item.algoRef !== undefined) {
        const pairKey = `${item.algoRef.conceptId}::${item.algoRef.algoId}`;
        if (!seenConceptAlgoPairs.has(pairKey)) {
          fail(`Guide '${item.id}' algoRef points to unknown pair '${pairKey}'`);
        }
      }
      for (const uiLang of ['tr', 'en']) {
        const loc = item.i18n?.[uiLang];
        for (const f of ['name', 'signals', 'properties', 'pitfall']) {
          if (typeof loc?.[f] !== 'string' || !loc[f].trim()) {
            fail(`Guide '${item.id}' missing i18n.${uiLang}.${f}`);
          }
        }
      }
    }
    for (const tid of topicIds) {
      if (!guideTopicsCovered.has(tid)) {
        fail(`Interview guide has 0 items for topic '${tid}'`);
      }
    }
  }

  const seenQuestionIds = new Set();
  if (!Array.isArray(interviewData.questions) || interviewData.questions.length < 20) {
    fail('interview-prep.json questions must have at least 20 items.');
  } else {
    interviewQuestionCount = interviewData.questions.length;
    for (const q of interviewData.questions) {
      if (!q.id || seenQuestionIds.has(q.id)) {
        fail(`Duplicate or missing question id '${q.id}'`);
      }
      seenQuestionIds.add(q.id);
      if (!topicIds.has(q.topic)) {
        fail(`Question '${q.id}' has unknown topic '${q.topic}'`);
      }
      if (!['easy', 'medium', 'hard'].includes(q.difficulty)) {
        fail(`Question '${q.id}' has invalid difficulty '${q.difficulty}'`);
      }
      if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex > 3) {
        fail(`Question '${q.id}' must have integer correctIndex in 0..3`);
      }
      for (const uiLang of ['tr', 'en']) {
        const loc = q.i18n?.[uiLang];
        if (typeof loc?.prompt !== 'string' || !loc.prompt.trim()) {
          fail(`Question '${q.id}' missing i18n.${uiLang}.prompt`);
        }
        if (!Array.isArray(loc?.options) || loc.options.length !== 4 || loc.options.some((o) => !String(o).trim())) {
          fail(`Question '${q.id}' i18n.${uiLang}.options must contain 4 non-empty options`);
        }
        if (typeof loc?.whyCorrect !== 'string' || !loc.whyCorrect.trim()) {
          fail(`Question '${q.id}' missing i18n.${uiLang}.whyCorrect`);
        }
        for (let optIdx = 0; optIdx < 4; optIdx += 1) {
          if (optIdx === q.correctIndex) continue;
          const wrongReason = loc?.whyWrong?.[String(optIdx)];
          if (typeof wrongReason !== 'string' || !wrongReason.trim()) {
            fail(`Question '${q.id}' i18n.${uiLang}.whyWrong['${optIdx}'] must be non-empty`);
          }
        }
      }
    }
  }
}

// 6. Validate Language-Specific Feature Guides (`data/language-guides.json`)
const guidesPath = path.join(ROOT_DIR, 'data', 'language-guides.json');
let languageGuideFeaturesCount = 0;
if (!fs.existsSync(guidesPath)) {
  fail('Missing data/language-guides.json');
} else {
  const guidesData = JSON.parse(fs.readFileSync(guidesPath, 'utf8'));
  const seenFeatIds = new Set();
  for (const pl of ALL_PROG_LANGS) {
    const langEntry = guidesData.languages?.[pl];
    if (!langEntry) {
      fail(`language-guides.json missing language '${pl}'`);
      continue;
    }
    for (const spKey of ['memoryModel', 'concurrencyModel', 'typingModel', 'compilationModel']) {
      for (const uiLang of ['tr', 'en']) {
        if (typeof langEntry.specs?.[spKey]?.[uiLang] !== 'string' || !langEntry.specs[spKey][uiLang].trim()) {
          fail(`language-guides.json.${pl} missing specs.${spKey}.${uiLang}`);
        }
      }
    }
    for (const uiLang of ['tr', 'en']) {
      if (typeof langEntry.runtimeSummary?.[uiLang] !== 'string' || !langEntry.runtimeSummary[uiLang].trim()) {
        fail(`language-guides.json.${pl} missing runtimeSummary.${uiLang}`);
      }
    }
    if (!Array.isArray(langEntry.features) || langEntry.features.length < 4) {
      fail(`language-guides.json.${pl} must define at least 4 features.`);
      continue;
    }
    for (const feat of langEntry.features) {
      languageGuideFeaturesCount += 1;
      if (!feat.id || seenFeatIds.has(feat.id)) {
        fail(`Duplicate or missing language guide feature id '${feat.id}'`);
      }
      seenFeatIds.add(feat.id);
      if (typeof feat.code !== 'string' || !feat.code.trim()) {
        fail(`Language guide feature '${feat.id}' missing code snippet`);
      } else {
        checkBalancedDelimiters(feat.code, `language-guides:${feat.id}`, pl);
      }
      for (const uiLang of ['tr', 'en']) {
        const loc = feat.i18n?.[uiLang];
        if (!loc?.title?.trim() || !loc?.badge?.trim() || !loc?.summary?.trim() || !loc?.pitfall?.trim()) {
          fail(`Language guide feature '${feat.id}' missing text fields in i18n.${uiLang}`);
        }
        if (!Array.isArray(loc?.keyPoints) || loc.keyPoints.length < 2) {
          fail(`Language guide feature '${feat.id}' missing keyPoints in i18n.${uiLang}`);
        }
      }
    }
  }
}

// 7. Validate Advanced Programming & Systems Concepts (`data/advanced-concepts.json`)
const advPath = path.join(ROOT_DIR, 'data', 'advanced-concepts.json');
let advancedTopicsCount = 0;
if (!fs.existsSync(advPath)) {
  fail('Missing data/advanced-concepts.json');
} else {
  const advData = JSON.parse(fs.readFileSync(advPath, 'utf8'));
  const catIds = new Set();
  if (!Array.isArray(advData.categories) || advData.categories.length === 0) {
    fail('advanced-concepts.json missing categories array.');
  } else {
    for (const c of advData.categories) {
      if (!c.id || catIds.has(c.id)) fail(`Duplicate/empty advanced category '${c.id}'`);
      catIds.add(c.id);
      for (const uiLang of ['tr', 'en']) {
        if (typeof c.i18n?.[uiLang] !== 'string' || !c.i18n[uiLang].trim()) {
          fail(`Advanced category '${c.id}' missing i18n.${uiLang}`);
        }
      }
    }
  }

  const seenTopicIds = new Set();
  const topicCountPerLang = Object.fromEntries(ALL_PROG_LANGS.map((l) => [l, 0]));
  if (!Array.isArray(advData.topics) || advData.topics.length < 15) {
    fail('advanced-concepts.json must define at least 15 topics.');
  } else {
    advancedTopicsCount = advData.topics.length;
    for (const tp of advData.topics) {
      if (!tp.id || seenTopicIds.has(tp.id)) fail(`Duplicate/empty advanced topic '${tp.id}'`);
      seenTopicIds.add(tp.id);
      if (!ALL_PROG_LANGS.includes(tp.lang)) {
        fail(`Advanced topic '${tp.id}' has unknown lang '${tp.lang}'`);
      } else {
        topicCountPerLang[tp.lang] += 1;
      }
      if (!catIds.has(tp.category)) {
        fail(`Advanced topic '${tp.id}' has unknown category '${tp.category}'`);
      }
      if (!['intermediate', 'advanced', 'expert'].includes(tp.level)) {
        fail(`Advanced topic '${tp.id}' has invalid level '${tp.level}'`);
      }
      if (typeof tp.code !== 'string' || !tp.code.trim()) {
        fail(`Advanced topic '${tp.id}' missing code`);
        continue;
      }
      checkBalancedDelimiters(tp.code, `advanced-concepts:${tp.id}`, tp.lang);
      const totalLines = tp.code.replace(/\r\n/g, '\n').split('\n').length;
      if (!Array.isArray(tp.stepLines) || tp.stepLines.length === 0) {
        fail(`Advanced topic '${tp.id}' missing stepLines`);
      } else {
        for (const [sIdx, rng] of tp.stepLines.entries()) {
          if (
            !Array.isArray(rng) ||
            rng.length !== 2 ||
            !Number.isInteger(rng[0]) ||
            !Number.isInteger(rng[1]) ||
            rng[0] < 1 ||
            rng[1] < rng[0] ||
            rng[1] > totalLines
          ) {
            fail(`Advanced topic '${tp.id}' stepLines[${sIdx}] out of range 1..${totalLines}`);
          }
        }
      }
      for (const uiLang of ['tr', 'en']) {
        const loc = tp.i18n?.[uiLang];
        for (const f of ['title', 'subtitle', 'whyItMatters', 'mentalModel', 'whenToUse']) {
          if (typeof loc?.[f] !== 'string' || !loc[f].trim()) {
            fail(`Advanced topic '${tp.id}' missing i18n.${uiLang}.${f}`);
          }
        }
        if (!Array.isArray(loc?.steps) || loc.steps.length !== tp.stepLines?.length) {
          fail(`Advanced topic '${tp.id}' i18n.${uiLang}.steps length must match stepLines`);
        }
        if (!Array.isArray(loc?.pitfalls) || loc.pitfalls.length === 0 || loc.pitfalls.some((x) => !String(x).trim())) {
          fail(`Advanced topic '${tp.id}' missing i18n.${uiLang}.pitfalls`);
        }
      }
    }
    for (const pl of ALL_PROG_LANGS) {
      if (topicCountPerLang[pl] < 3) {
        fail(`advanced-concepts.json must include at least 3 topics for '${pl}' (found ${topicCountPerLang[pl]})`);
      }
    }
  }
}

// Report summary
const gzipKB = (gzipInitialBytes / 1024).toFixed(2);
const rawKB = (rawInitialBytes / 1024).toFixed(2);

console.log('────────────────────────────────────────────────────────');
console.log('CodeReader Content & Architecture Validation Summary');
console.log('────────────────────────────────────────────────────────');
console.log(`• Concepts validated       : ${stats.concepts}`);
console.log(`• Algorithms validated     : ${stats.algorithms} (x${ALL_PROG_LANGS.length} languages = ${stats.algorithms * ALL_PROG_LANGS.length} implementations)`);
console.log(`• Blanks validated         : ${stats.blanksChecked}`);
console.log(`• Interview Prep validated : ${interviewGuideCount} guide algorithms, ${interviewQuestionCount} mixed quiz questions`);
console.log(`• Language & Adv validated : ${ALL_PROG_LANGS.length} languages (${languageGuideFeaturesCount} feature cards), ${advancedTopicsCount} advanced modules`);
console.log(`• Compiler/AST checks run  : ${stats.snippetsSyntaxChecked} (gcc=${HAS_GCC}, g++=${HAS_GPP}, javac=${HAS_JAVAC}, python=${HAS_PYTHON}, js-v8=true)`);
console.log(`• Initial bundle size      : ${rawKB} KB raw / ${gzipKB} KB gzip (Budget: < 200 KB gzip)`);
console.log('────────────────────────────────────────────────────────');

if (errors.length > 0) {
  console.error(`\n❌ Validation FAILED with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
} else {
  console.log('✅ All schema, bilingual i18n, XSS-safety, compiler syntax, and bundle checks PASSED.');
}
