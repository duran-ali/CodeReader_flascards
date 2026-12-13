import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  tokenizeExpression,
  normalizeCodeExpression,
  validateBlankAnswer
} from '../src/core/normalizer.js';
import {
  tokenizeHighlightLine,
  parseSkeletonLines,
  assembleCompletedCode
} from '../src/core/highlighter.js';
import { createStore, makeBlankKey, shuffleArray } from '../src/core/store.js';
import { CONCEPTS_CATALOG } from '../src/core/loader.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

/** In-memory Storage mock for Node testing */
function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

test('Token normalizer preserves mandatory keyword/identifier boundaries (never strips spaces blindly)', () => {
  assert.equal(normalizeCodeExpression('return   x', 'c'), 'return x');
  assert.notEqual(normalizeCodeExpression('return x', 'c'), 'returnx');

  assert.equal(normalizeCodeExpression('nxt   not   in   visited', 'python'), 'nxt not in visited');
  assert.notEqual(normalizeCodeExpression('nxt not in visited', 'python'), 'nxtnotinvisited');

  assert.equal(normalizeCodeExpression('int   mid = left + ( right - left ) / 2', 'c'), 'int mid=left+(right-left)/2');
  assert.equal(normalizeCodeExpression('else   if ( x <= y )', 'java'), 'else if(x<=y)');
  assert.equal(normalizeCodeExpression('curr   is   not   None', 'python'), 'curr is not None');
});

test('Token normalizer prevents accidental adjacent operator fusion (e.g. a - -b vs a--b)', () => {
  const expr1 = normalizeCodeExpression('a - -b', 'c');
  const expr2 = normalizeCodeExpression('a-- - b', 'c');
  const expr3 = normalizeCodeExpression('a - b', 'c');
  assert.equal(expr1, 'a- -b');
  assert.notEqual(expr1, 'a--b');
  assert.equal(expr2, 'a-- -b');
  assert.notEqual(expr2, expr1);
  assert.equal(expr3, 'a-b');
});

test('Token normalizer handles Python single/double quote equivalence and outer parens option', () => {
  const resSingle = validateBlankAnswer("ch in '([{'", ['ch in "([{"'], 'python');
  assert.equal(resSingle.isValid, true);

  const resJsQuote = validateBlankAnswer("s === 'abc'", ['s === "abc"'], 'javascript');
  assert.equal(resJsQuote.isValid, true);

  const resParens = validateBlankAnswer('(left <= right)', ['left <= right'], 'c', {
    allowOuterParens: true
  });
  assert.equal(resParens.isValid, true);

  // False outer parens like `(a + b) * (c + d)` must NOT strip outer parens!
  const resSplitParens = validateBlankAnswer('(a) == (b)', ['a == b'], 'c', {
    allowOuterParens: true
  });
  assert.equal(resSplitParens.isValid, false);
});

test('Every single blank across all C/C++/Java/Python/JS concept files passes all positive and negative unit tests', () => {
  let testedBlanksCount = 0;
  let positiveAssertions = 0;
  let negativeAssertions = 0;

  for (const concept of CONCEPTS_CATALOG) {
    const filePath = path.join(ROOT_DIR, concept.file);
    const dataset = JSON.parse(fs.readFileSync(filePath, 'utf8'));

    for (const algo of dataset.algorithms) {
      for (const lang of ['c', 'cpp', 'java', 'python', 'javascript']) {
        const langBlock = algo.code[lang];
        assert.ok(langBlock, `Missing ${lang} block in ${algo.id}`);

        for (const [blankId, blankDef] of Object.entries(langBlock.blanks)) {
          testedBlanksCount += 1;
          const opts = { allowOuterParens: Boolean(blankDef.allowOuterParens) };

          // 1. All canonical answers must validate as true
          for (const canon of blankDef.canonical) {
            const check = validateBlankAnswer(canon, blankDef.canonical, lang, opts);
            assert.equal(
              check.isValid,
              true,
              `Canonical '${canon}' failed on ${algo.id} [${lang}] ${blankId}`
            );
          }

          // 2. All positive test cases must validate as true
          assert.ok(
            Array.isArray(blankDef.tests?.positive) && blankDef.tests.positive.length > 0,
            `Missing positive tests for ${algo.id} [${lang}] ${blankId}`
          );
          for (const pos of blankDef.tests.positive) {
            const check = validateBlankAnswer(pos, blankDef.canonical, lang, opts);
            assert.equal(
              check.isValid,
              true,
              `Positive test '${pos}' rejected on ${algo.id} [${lang}] ${blankId}`
            );
            positiveAssertions += 1;
          }

          // 3. All negative test cases must validate as false
          assert.ok(
            Array.isArray(blankDef.tests?.negative) && blankDef.tests.negative.length > 0,
            `Missing negative tests for ${algo.id} [${lang}] ${blankId}`
          );
          for (const neg of blankDef.tests.negative) {
            const check = validateBlankAnswer(neg, blankDef.canonical, lang, opts);
            assert.equal(
              check.isValid,
              false,
              `Negative test '${neg}' falsely accepted on ${algo.id} [${lang}] ${blankId}`
            );
            negativeAssertions += 1;
          }
        }
      }
    }
  }

  assert.ok(testedBlanksCount >= 120, `Expected >=120 blanks tested, got ${testedBlanksCount}`);
  assert.ok(positiveAssertions >= 200);
  assert.ok(negativeAssertions >= 200);
});

test('State store preserves user blank inputs & 2-stage hints across TR/EN UI switches and persists to sessionStorage', () => {
  const mem = createMemoryStorage();
  const store = createStore(mem);

  assert.equal(store.getState().uiLang, 'tr');
  assert.equal(makeBlankKey('merge-sort', 'c', 'b1'), 'merge-sort::c::b1');

  // Type partial code and click bulb once (stage 1)
  store.setBlankValue('merge-sort', 'c', 'b1', 'i < n1');
  const stage1 = store.advanceBlankHint('merge-sort', 'c', 'b1', 'i < n1 && j < n2');
  assert.equal(stage1.hintStage, 1);
  assert.equal(stage1.value, 'i < n1');

  // Switch UI language TR -> EN -> TR
  store.setUiLang('en');
  assert.equal(store.getState().uiLang, 'en');
  assert.deepEqual(store.getBlankEntry('merge-sort', 'c', 'b1'), {
    value: 'i < n1',
    hintStage: 1
  });

  // Click bulb 2nd time in EN -> auto-fills canonical code (stage 2)
  const stage2 = store.advanceBlankHint('merge-sort', 'c', 'b1', 'i < n1 && j < n2');
  assert.equal(stage2.hintStage, 2);
  assert.equal(stage2.value, 'i < n1 && j < n2');

  // Reload store from sessionStorage -> state remains intact
  const rehydrated = createStore(mem);
  assert.equal(rehydrated.getState().uiLang, 'en');
  assert.deepEqual(rehydrated.getBlankEntry('merge-sort', 'c', 'b1'), {
    value: 'i < n1 && j < n2',
    hintStage: 2
  });
});

test('State store resets temporary activeCardProgLang back to primaryProgLang on card navigation', () => {
  const store = createStore(createMemoryStorage());

  store.setPrimaryProgLang('c');
  store.openView('study', { conceptId: 'sorting', cardIndex: 0 });
  assert.equal(store.getState().primaryProgLang, 'c');
  assert.equal(store.getState().activeCardProgLang, 'c');

  // Temporarily inspect current card in Python
  store.setActiveCardProgLang('python');
  assert.equal(store.getState().primaryProgLang, 'c');
  assert.equal(store.getState().activeCardProgLang, 'python');

  // Move to next card -> activeCardProgLang MUST revert to 'c'
  store.goToCard(1, 3);
  assert.equal(store.getState().cardIndex, 1);
  assert.equal(store.getState().activeCardProgLang, 'c');

  // Temporarily inspect in Java, then go to previous card -> MUST revert to 'c'
  store.setActiveCardProgLang('java');
  assert.equal(store.getState().activeCardProgLang, 'java');
  store.goToCard(0, 3);
  assert.equal(store.getState().cardIndex, 0);
  assert.equal(store.getState().activeCardProgLang, 'c');
});

test('Safe highlighter preserves <stdio.h>, List<Integer>, &&, and XSS payloads verbatim without HTML corruption', () => {
  const cHeader = '#include <stdio.h>';
  const cTokens = tokenizeHighlightLine(cHeader, 'c');
  assert.equal(cTokens.map((t) => t.text).join(''), cHeader);

  const javaGenerics = 'public static List<Integer> bfs(List<List<Integer>> graph) {';
  const jTokens = tokenizeHighlightLine(javaGenerics, 'java');
  assert.equal(jTokens.map((t) => t.text).join(''), javaGenerics);

  const xssPayload = 'String s = "<img src=x onerror=alert(1)> && a <= b";';
  const xTokens = tokenizeHighlightLine(xssPayload, 'java');
  assert.equal(xTokens.map((t) => t.text).join(''), xssPayload);

  // Skeleton line parser keeps trailing semicolon and indentation outside blank segment
  const parsed = parseSkeletonLines('        int j = {{b2}};');
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0], [
    { type: 'code', text: '        int j = ' },
    { type: 'blank', blankId: 'b2' },
    { type: 'code', text: ';' }
  ]);

  const completed = assembleCompletedCode('    int j = {{b2}};', {
    b2: { canonical: ['i - 1'] }
  });
  assert.equal(completed, '    int j = i - 1;');
});

test('shuffleArray returns a permutation without mutating the source array', () => {
  const src = ['a', 'b', 'c', 'd', 'e', 'f'];
  const copyBefore = [...src];
  const shuffled = shuffleArray(src);
  assert.deepEqual(src, copyBefore);
  assert.equal(shuffled.length, src.length);
  assert.deepEqual([...shuffled].sort(), [...src].sort());
});

test('Interview prep dataset has complete bilingual guide, questions, and per-option wrong/correct reasons', () => {
  const raw = fs.readFileSync(path.join(ROOT_DIR, 'data', 'interview-prep.json'), 'utf8');
  const data = JSON.parse(raw);

  assert.ok(Array.isArray(data.topics) && data.topics.length >= 5);
  assert.ok(Array.isArray(data.guide) && data.guide.length >= 16);
  assert.ok(Array.isArray(data.questions) && data.questions.length >= 24);

  for (const q of data.questions) {
    assert.ok(Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex <= 3);
    for (const uiLang of ['tr', 'en']) {
      const loc = q.i18n[uiLang];
      assert.equal(loc.options.length, 4);
      assert.ok(loc.whyCorrect.trim().length > 10, `${q.id} (${uiLang}) missing whyCorrect`);
      for (let i = 0; i < 4; i += 1) {
        if (i === q.correctIndex) continue;
        assert.ok(
          loc.whyWrong[String(i)]?.trim().length > 10,
          `${q.id} (${uiLang}) missing whyWrong['${i}']`
        );
      }
    }
  }
});

test('Store preserves interview quiz order, first-attempt scoring, and wrong-option explanations across TR/EN & Light/Dark toggles', () => {
  const mem = createMemoryStorage();
  const store = createStore(mem);

  store.openInterview('quiz');
  assert.equal(store.getState().view, 'interview');

  const ids = ['q1', 'q2', 'q3', 'q4'];
  store.ensureInterviewQuizOrder(ids);
  const initialOrder = [...store.getState().interview.order];
  assert.equal(initialOrder.length, 4);

  const firstId = initialOrder[0];
  // Click wrong option 0 (correctIndex is 2)
  store.selectInterviewOption(firstId, 0, 2);
  assert.equal(store.getState().interview.inspectedOption, 0);
  assert.deepEqual(store.getState().interview.answers[firstId], {
    firstSelectedIdx: 0,
    isCorrect: false,
    clickedWrong: [0]
  });

  // Click another wrong option 1 -> firstSelectedIdx stays 0, inspectedOption updates to 1
  store.selectInterviewOption(firstId, 1, 2);
  assert.equal(store.getState().interview.inspectedOption, 1);
  assert.deepEqual(store.getState().interview.answers[firstId], {
    firstSelectedIdx: 0,
    isCorrect: false,
    clickedWrong: [0, 1]
  });

  // Toggle TR -> EN and Light -> Dark: quiz order, answers, and inspected option stay intact
  store.setUiLang('en');
  store.setTheme('dark');
  assert.equal(store.getState().view, 'interview');
  assert.deepEqual(store.getState().interview.order, initialOrder);
  assert.equal(store.getState().interview.inspectedOption, 1);
  assert.equal(store.getState().interview.answers[firstId].firstSelectedIdx, 0);

  // Rehydrate from sessionStorage
  const rehydrated = createStore(mem);
  assert.deepEqual(rehydrated.getState().interview.order, initialOrder);
  assert.equal(rehydrated.getState().interview.inspectedOption, 1);
});

test('Language guides and advanced concepts datasets cover all 5 languages and Java concurrency/atomics cleanly', () => {
  const guides = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'data', 'language-guides.json'), 'utf8')
  );
  const adv = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'data', 'advanced-concepts.json'), 'utf8')
  );

  for (const lang of ['c', 'cpp', 'java', 'python', 'javascript']) {
    assert.ok(guides.languages[lang], `Missing language guide for ${lang}`);
    assert.ok(guides.languages[lang].features.length >= 4);
  }

  assert.ok(adv.topics.length >= 15);
  assert.ok(adv.topics.some((tp) => tp.id === 'java-multithreading-executors' && tp.lang === 'java'));
  assert.ok(adv.topics.some((tp) => tp.id === 'java-atomic-cas' && tp.lang === 'java'));

  for (const tp of adv.topics) {
    const lines = tp.code.replace(/\r\n/g, '\n').split('\n').length;
    assert.equal(tp.stepLines.length, tp.i18n.tr.steps.length);
    assert.equal(tp.stepLines.length, tp.i18n.en.steps.length);
    for (const [s, e] of tp.stepLines) {
      assert.ok(s >= 1 && s <= e && e <= lines);
    }
  }
});

test('Store syncs primaryProgLang with Language Guide and preserves Advanced Topic reader state across TR/EN & Dark mode', () => {
  const mem = createMemoryStorage();
  const store = createStore(mem);

  store.setPrimaryProgLang('java');
  assert.equal(store.getState().advanced.lang, 'java');

  store.openAdvanced('advanced-topics', 'java', { filterTopicsByLang: true });
  assert.equal(store.getState().view, 'advanced');
  assert.equal(store.getState().advanced.subTab, 'advanced-topics');
  assert.equal(store.getState().advanced.topicLangFilter, 'java');

  store.selectAdvancedTopic('java-atomic-cas');
  store.setAdvancedStepIdx(1);
  assert.equal(store.getState().advanced.selectedTopicId, 'java-atomic-cas');
  assert.equal(store.getState().advanced.activeStepIdx, 1);

  store.setUiLang('en');
  store.setTheme('dark');
  assert.equal(store.getState().view, 'advanced');
  assert.equal(store.getState().advanced.selectedTopicId, 'java-atomic-cas');
  assert.equal(store.getState().advanced.activeStepIdx, 1);
  assert.equal(store.getState().advanced.topicLangFilter, 'java');

  const rehydrated = createStore(mem);
  assert.equal(rehydrated.getState().advanced.selectedTopicId, 'java-atomic-cas');
  assert.equal(rehydrated.getState().advanced.activeStepIdx, 1);
});
