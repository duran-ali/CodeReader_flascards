/**
 * Main Client Application Controller (Zero-Backend, XSS-Safe DOM Architecture).
 *
 * Key Guarantees Verified Here:
 * 1. Zero `innerHTML` usage across the entire codebase: every element is constructed via
 *    `document.createElement` + `textContent` / `createTextNode`, keeping `<stdio.h>`,
 *    `List<Integer>`, `&&`, `<=` 100% intact and immune to XSS.
 * 2. Switching `TR / EN` (`reason === 'uiLang'`) performs an IN-PLACE localization update
 *    when in Assisted Coding or Flashcard view: `<input>` elements are NOT recreated or unmounted,
 *    preserving user typed code, cursor focus, and opened hint stages (`0`, `1`, `2`).
 * 3. Dynamic `ch`-based width calculation on every blank `<input>` so boxes grow smoothly with typed code.
 */

import { createStore, SUPPORTED_PROG_LANGS } from './core/store.js';
import { UI_STRINGS, t } from './core/i18n.js';
import { CONCEPTS_CATALOG, loadConceptData } from './core/loader.js';
import { appendHighlightedNodes, parseSkeletonLines } from './core/highlighter.js';
import { validateBlankAnswer } from './core/normalizer.js';

const store = createStore();

/** Currently loaded concept dataset `{ conceptId, algorithms: [...] }` */
let activeDataset = null;
let loadingToken = 0;

/**
 * Active DOM registry for live surgical updates during `uiLang`, `blankInput`, or `blankHint`
 * without unmounting `<input>` elements!
 */
let liveStudyRefs = null;

const PROG_LANG_DESCRIPTIONS = {
  tr: {
    c: 'İşaretçiler, bellek sınırları ve düşük seviye dizi kontrolü',
    java: 'Tip güvenli koleksiyonlar (ArrayDeque, List<Integer>) ve OOP yapısı',
    python: 'Dilimleme (slicing), deque ve yalın ifade gücü'
  },
  en: {
    c: 'Pointers, manual bounds discipline, and low-level array control',
    java: 'Type-safe collections (ArrayDeque, List<Integer>) and OOP structure',
    python: 'Expressive slicing, deque idioms, and concise syntax'
  }
};

/**
 * Helper to create a DOM element safely without innerHTML.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {{className?: string, text?: string, attrs?: Record<string, string>}} [opts]
 * @returns {HTMLElementTagNameMap[K]}
 */
function el(tag, opts = {}) {
  const node = document.createElement(tag);
  if (opts.className) node.className = opts.className;
  if (opts.text !== undefined) node.textContent = opts.text;
  if (opts.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) {
      node.setAttribute(k, v);
    }
  }
  return node;
}

/**
 * Computes dynamic `ch` width for a monospace blank input based on current text length.
 * @param {string} val
 * @returns {string}
 */
function computeInputChWidth(val) {
  const len = String(val ?? '').length;
  const ch = Math.max(10, Math.min(56, len + 3));
  return `${ch}ch`;
}

/**
 * Builds a read-only syntax-highlighted code window (`anonymized` or `named`).
 * @param {string} codeText
 * @param {'c'|'java'|'python'} progLang
 * @param {string} headerLabel
 * @returns {{root: HTMLElement, headerLabelNode: HTMLElement, tableEl: HTMLElement, lineRows: HTMLElement[], rawLines: string[]}}
 */
function buildReadOnlyCodeWindow(codeText, progLang, headerLabel) {
  const win = el('div', { className: 'code-window' });
  const bar = el('div', { className: 'code-window-bar' });
  const labelSpan = el('span', { text: headerLabel });
  const langSpan = el('span', { text: progLang.toUpperCase() });
  bar.append(labelSpan, langSpan);

  const scroll = el('div', { className: 'code-scroll' });
  const table = el('div', { className: 'code-lines' });

  const lines = String(codeText ?? '').replace(/\r\n/g, '\n').split('\n');
  const lineRows = [];
  lines.forEach((lineStr, idx) => {
    const row = el('div', {
      className: 'code-line',
      attrs: { 'data-line-num': String(idx + 1) }
    });
    const num = el('span', { className: 'line-num', text: String(idx + 1) });
    const content = el('span', { className: 'line-content' });
    appendHighlightedNodes(content, lineStr, progLang);
    row.append(num, content);
    table.appendChild(row);
    lineRows.push(row);
  });

  scroll.appendChild(table);
  win.append(bar, scroll);
  return { root: win, headerLabelNode: labelSpan, tableEl: table, lineRows, rawLines: lines };
}

/**
 * Builds a compact translucent highlighted code preview box for a 1-based inclusive line range.
 * Strips shared leading indentation while preserving original line numbers.
 *
 * @param {string[]} rawLines
 * @param {[number, number]} range
 * @param {'c'|'java'|'python'} progLang
 * @returns {HTMLElement}
 */
function buildStepGlassCodeBox(rawLines, range, progLang) {
  const [startLine, endLine] = range;
  const slice = [];
  for (let ln = startLine; ln <= endLine; ln += 1) {
    if (ln >= 1 && ln <= rawLines.length) {
      slice.push({ ln, text: rawLines[ln - 1] });
    }
  }

  let minIndent = Infinity;
  for (const item of slice) {
    if (item.text.trim().length > 0) {
      const m = item.text.match(/^(\s*)/);
      if (m) minIndent = Math.min(minIndent, m[1].length);
    }
  }
  if (!Number.isFinite(minIndent)) minIndent = 0;

  const box = el('div', { className: 'step-code-glass' });
  for (const item of slice) {
    const row = el('div', { className: 'step-code-line' });
    row.appendChild(el('span', { className: 'step-code-ln', text: String(item.ln) }));
    const codeSpan = el('span', { className: 'step-code-src' });
    appendHighlightedNodes(codeSpan, item.text.slice(minIndent), progLang);
    row.appendChild(codeSpan);
    box.appendChild(row);
  }
  return box;
}

/**
 * Updates top navigation bar texts and active TR/EN pill state.
 */
function syncTopbar() {
  const state = store.getState();
  const { uiLang, view } = state;

  document.documentElement.lang = uiLang;
  document.getElementById('brand-title').textContent = t(uiLang, 'appTitle');
  document.getElementById('brand-subtitle').textContent = t(uiLang, 'appSubtitle');

  const topMenuBtn = document.getElementById('top-menu-btn');
  topMenuBtn.textContent = t(uiLang, 'backToMenu');
  topMenuBtn.classList.toggle('hidden', view === 'menu');

  const btnTr = document.getElementById('btn-lang-tr');
  const btnEn = document.getElementById('btn-lang-en');
  btnTr.classList.toggle('active', uiLang === 'tr');
  btnEn.classList.toggle('active', uiLang === 'en');
  document.getElementById('ui-lang-group').setAttribute('aria-label', t(uiLang, 'langSwitchAria'));
}

/**
 * Renders the Main Menu view (`view === 'menu'`).
 * @param {HTMLElement} container
 */
function renderMenuView(container) {
  liveStudyRefs = null;
  container.replaceChildren();

  const state = store.getState();
  const { uiLang, primaryProgLang, mode } = state;

  // Hero card
  const hero = el('section', { className: 'hero-card' });
  hero.append(
    el('span', { className: 'hero-badge', text: t(uiLang, 'menuHeroBadge') }),
    el('h1', { className: 'hero-title', text: t(uiLang, 'menuHeroTitle') }),
    el('p', { className: 'hero-desc', text: t(uiLang, 'menuHeroDesc') })
  );
  container.appendChild(hero);

  // Step 1: Primary Programming Language Selection
  const secLang = el('section', { className: 'menu-section' });
  secLang.appendChild(el('h2', { className: 'section-heading', text: t(uiLang, 'step1ProgLang') }));
  const langGrid = el('div', { className: 'prog-lang-grid' });

  for (const pl of SUPPORTED_PROG_LANGS) {
    const card = el('button', {
      className: `choice-card ${primaryProgLang === pl ? 'selected' : ''}`,
      attrs: { type: 'button', 'data-prog-lang': pl }
    });
    card.append(
      el('span', { className: 'choice-tag', text: UI_STRINGS[uiLang].langNames[pl] }),
      el('span', { className: 'choice-desc', text: PROG_LANG_DESCRIPTIONS[uiLang][pl] })
    );
    card.addEventListener('click', () => store.setPrimaryProgLang(pl));
    langGrid.appendChild(card);
  }
  secLang.appendChild(langGrid);
  container.appendChild(secLang);

  // Step 2: Study Mode Selection
  const secMode = el('section', { className: 'menu-section' });
  secMode.appendChild(el('h2', { className: 'section-heading', text: t(uiLang, 'step2Mode') }));
  const modeGrid = el('div', { className: 'mode-grid' });

  const modesMeta = [
    {
      id: 'flashcard',
      icon: '🃏',
      title: t(uiLang, 'modeFlashcardTitle'),
      desc: t(uiLang, 'modeFlashcardDesc')
    },
    {
      id: 'coding',
      icon: '⌨️',
      title: t(uiLang, 'modeCodingTitle'),
      desc: t(uiLang, 'modeCodingDesc')
    }
  ];

  for (const m of modesMeta) {
    const btn = el('button', {
      className: `choice-card ${mode === m.id ? 'selected' : ''}`,
      attrs: { type: 'button', 'data-mode-choice': m.id }
    });
    const titleRow = el('span', { className: 'mode-title', text: `${m.icon} ${m.title}` });
    const descRow = el('span', { className: 'choice-desc', text: m.desc });
    btn.append(titleRow, descRow);
    btn.addEventListener('click', () => store.setMode(m.id));
    modeGrid.appendChild(btn);
  }
  secMode.appendChild(modeGrid);
  container.appendChild(secMode);

  // Step 3: Concept Selection
  const secConcepts = el('section', { className: 'menu-section' });
  secConcepts.appendChild(el('h2', { className: 'section-heading', text: t(uiLang, 'step3Concept') }));
  const conceptsGrid = el('div', { className: 'concepts-grid' });

  for (const concept of CONCEPTS_CATALOG) {
    const cLoc = concept.i18n[uiLang];
    const card = el('article', { className: 'concept-card' });

    const top = el('div', { className: 'concept-top' });
    const metaRow = el('div', { className: 'concept-meta-row' });
    metaRow.append(
      el('span', { className: 'concept-icon', text: concept.icon }),
      el('span', {
        className: 'concept-count-badge',
        text: t(uiLang, 'cardsCount', { count: concept.algorithmCount })
      })
    );
    top.append(
      metaRow,
      el('h3', { className: 'concept-title', text: cLoc.title }),
      el('p', { className: 'concept-subtitle', text: cLoc.subtitle }),
      el('p', { className: 'concept-desc', text: cLoc.description })
    );

    const startBtn = el('button', {
      className: 'primary-btn',
      text: t(uiLang, 'startDeckBtn'),
      attrs: { type: 'button', 'data-start-concept': concept.id }
    });
    startBtn.addEventListener('click', () => {
      store.openView('study', { conceptId: concept.id, cardIndex: 0 });
    });

    card.append(top, startBtn);
    conceptsGrid.appendChild(card);
  }
  secConcepts.appendChild(conceptsGrid);
  container.appendChild(secConcepts);
}

/**
 * Ensures the active concept dataset is lazy-loaded before rendering the study workspace.
 * @param {HTMLElement} container
 */
async function ensureDatasetAndRenderStudy(container) {
  const state = store.getState();
  if (activeDataset && activeDataset.conceptId === state.conceptId) {
    renderStudyWorkspace(container);
    return;
  }

  liveStudyRefs = null;
  container.replaceChildren(
    el('div', { className: 'workspace-panel', text: t(state.uiLang, 'loadingConcept') })
  );

  const myToken = ++loadingToken;
  try {
    const data = await loadConceptData(state.conceptId);
    if (myToken !== loadingToken) return;
    activeDataset = data;
    renderStudyWorkspace(container);
  } catch (err) {
    if (myToken !== loadingToken) return;
    container.replaceChildren(
      el('div', {
        className: 'workspace-panel',
        text: `${t(state.uiLang, 'loadError')} (${err.message})`
      })
    );
  }
}

/**
 * Renders the Study Workspace (`Flashcard` or `Assisted Coding`) and populates `liveStudyRefs`
 * so `TR/EN` toggles and blank keystrokes update existing DOM nodes without remounting inputs!
 * @param {HTMLElement} container
 */
function renderStudyWorkspace(container) {
  if (!activeDataset) return;
  const state = store.getState();
  const { uiLang, mode, primaryProgLang, activeCardProgLang, cardIndex } = state;
  const algorithms = activeDataset.algorithms;
  const totalCards = algorithms.length;
  const safeIndex = Math.min(Math.max(0, cardIndex), totalCards - 1);
  const algo = algorithms[safeIndex];

  container.replaceChildren();

  const refs = {
    mode,
    algo,
    totalCards,
    safeIndex,
    progLang: activeCardProgLang,
    toolbar: {},
    flashcard: null,
    coding: null
  };

  // 1. Top Study Toolbar (Mode switcher, Primary lang badge, Prev/Next navigation)
  const toolbar = el('div', { className: 'study-toolbar' });
  const left = el('div', { className: 'study-toolbar-left' });

  const modeSeg = el('div', { className: 'mode-Seg' });
  const btnModeFlash = el('button', {
    className: `mode-seg-btn ${mode === 'flashcard' ? 'active' : ''}`,
    attrs: { type: 'button', id: 'study-mode-flashcard' }
  });
  btnModeFlash.addEventListener('click', () => store.setMode('flashcard'));

  const btnModeCode = el('button', {
    className: `mode-seg-btn ${mode === 'coding' ? 'active' : ''}`,
    attrs: { type: 'button', id: 'study-mode-coding' }
  });
  btnModeCode.addEventListener('click', () => store.setMode('coding'));
  modeSeg.append(btnModeFlash, btnModeCode);

  const primaryChip = el('span', { className: 'primary-lang-chip', attrs: { id: 'primary-lang-chip' } });
  left.append(modeSeg, primaryChip);

  const right = el('div', { className: 'study-toolbar-right' });
  const navGroup = el('div', { className: 'card-nav-group' });
  const prevBtn = el('button', {
    className: 'ghost-btn',
    attrs: { type: 'button', id: 'prev-card-btn' }
  });
  prevBtn.addEventListener('click', () => store.goToCard(safeIndex - 1, totalCards));

  const counterSpan = el('span', { className: 'card-counter', attrs: { id: 'card-counter' } });

  const nextBtn = el('button', {
    className: 'ghost-btn',
    attrs: { type: 'button', id: 'next-card-btn' }
  });
  nextBtn.addEventListener('click', () => store.goToCard(safeIndex + 1, totalCards));

  navGroup.append(prevBtn, counterSpan, nextBtn);
  right.appendChild(navGroup);
  toolbar.append(left, right);
  container.appendChild(toolbar);

  // 2. In-Page Temporary Programming Language Bar
  const tempBar = el('div', { className: 'temp-lang-bar' });
  const tempControls = el('div', { className: 'temp-lang-controls' });
  const tempLabel = el('label', {
    className: 'temp-lang-label',
    attrs: { for: 'temp-prog-lang-select' }
  });
  const tempSelect = el('select', {
    className: 'temp-lang-select',
    attrs: { id: 'temp-prog-lang-select' }
  });
  for (const pl of SUPPORTED_PROG_LANGS) {
    const opt = el('option', {
      text: UI_STRINGS[uiLang].langNames[pl],
      attrs: { value: pl }
    });
    if (pl === activeCardProgLang) opt.selected = true;
    tempSelect.appendChild(opt);
  }
  tempSelect.addEventListener('change', (e) => {
    store.setActiveCardProgLang(e.target.value);
  });

  const tempNote = el('span', { className: 'temp-lang-note', attrs: { id: 'temp-lang-note' } });
  tempControls.append(tempLabel, tempSelect, tempNote);
  tempBar.appendChild(tempControls);
  container.appendChild(tempBar);

  refs.toolbar = {
    btnModeFlash,
    btnModeCode,
    primaryChip,
    prevBtn,
    counterSpan,
    nextBtn,
    tempLabel,
    tempSelect,
    tempNote
  };

  // 3. Mode-Specific Body
  if (mode === 'flashcard') {
    refs.flashcard = mountFlashcardBody(container, algo, activeCardProgLang);
  } else {
    refs.coding = mountAssistedCodingBody(container, algo, activeCardProgLang);
  }

  liveStudyRefs = refs;
  // Populate all localized strings cleanly
  updateStudyStringsInPlace();
  if (mode === 'coding') {
    refreshCodingValidationAndHintsInPlace();
  }
}

/**
 * Mounts the Flashcard (Code Reading) DOM structure.
 * @param {HTMLElement} container
 * @param {object} algo
 * @param {'c'|'java'|'python'} progLang
 */
function mountFlashcardBody(container, algo, progLang) {
  const langCode = algo.code[progLang];
  const isRevealed = Boolean(store.getState().revealedCards[algo.id]);

  // Anonymized Prompt Panel
  const anonPanel = el('section', { className: 'workspace-panel' });
  const header = el('div', { className: 'panel-header' });
  const headerTextWrap = el('div');
  const titleEl = el('h2', { className: 'panel-title' });
  const hintEl = el('p', { className: 'panel-subtitle' });
  headerTextWrap.append(titleEl, hintEl);
  header.appendChild(headerTextWrap);

  const anonCodeWin = buildReadOnlyCodeWindow(langCode.anonymized, progLang, '');

  const guessBar = el('div', { className: 'flashcard-guess-bar' });
  const guessInput = el('input', {
    className: 'guess-input',
    attrs: { type: 'text', id: 'flashcard-guess-input', autocomplete: 'off' }
  });
  const revealBtn = el('button', {
    className: 'primary-btn',
    attrs: { type: 'button', id: 'reveal-card-btn' }
  });
  revealBtn.addEventListener('click', () => {
    store.toggleCardReveal(algo.id);
  });
  guessBar.append(guessInput, revealBtn);

  anonPanel.append(header, anonCodeWin.root, guessBar);
  container.appendChild(anonPanel);

  // Info Card Panel (toggled via `.hidden` so guessInput is never lost!)
  const infoCard = el('section', {
    className: `info-card ${isRevealed ? '' : 'hidden'}`,
    attrs: { id: 'flashcard-info-card' }
  });

  const infoBadge = el('span', { className: 'info-badge' });
  const algoNameEl = el('h2', { className: 'info-algo-name' });
  const summaryEl = el('p', { className: 'info-summary' });

  const namedCodeWin = buildReadOnlyCodeWindow(langCode.named, progLang, '');
  const stepLines = Array.isArray(langCode.stepLines) ? langCode.stepLines : [];
  const stepCount = stepLines.length || algo.i18n.tr.steps.length;

  const infoGrid = el('div', { className: 'info-grid' });

  // Left Box: Interactive Line-by-Line Code Walkthrough
  const howBox = el('div', { className: 'info-box walkthrough-box' });
  const howHeader = el('div', { className: 'walkthrough-header' });
  const howTitleWrap = el('div');
  const howTitle = el('h3', { className: 'info-box-title' });
  const howHint = el('p', { className: 'walkthrough-hint' });
  howTitleWrap.append(howTitle, howHint);

  const stepperControls = el('div', { className: 'walkthrough-controls' });
  const prevStepBtn = el('button', {
    className: 'step-ctrl-btn',
    attrs: { type: 'button', id: 'walkthrough-prev-btn' }
  });
  const stepCounterSpan = el('span', {
    className: 'step-counter-pill',
    attrs: { id: 'walkthrough-counter' }
  });
  const nextStepBtn = el('button', {
    className: 'step-ctrl-btn',
    attrs: { type: 'button', id: 'walkthrough-next-btn' }
  });
  const toggleSpotlightBtn = el('button', {
    className: 'step-ctrl-btn',
    attrs: { type: 'button', id: 'walkthrough-toggle-all-btn' }
  });
  stepperControls.append(prevStepBtn, stepCounterSpan, nextStepBtn, toggleSpotlightBtn);
  howHeader.append(howTitleWrap, stepperControls);

  const walkthroughList = el('div', {
    className: 'walkthrough-list',
    attrs: { id: 'walkthrough-steps-list' }
  });

  const walkthroughState = {
    activeIdx: stepLines.length > 0 ? 0 : -1
  };
  const stepCards = [];

  for (let idx = 0; idx < stepCount; idx += 1) {
    const range = stepLines[idx] || null;
    const cardBtn = el('button', {
      className: 'walkthrough-step',
      attrs: { type: 'button', 'data-step-idx': String(idx) }
    });

    const topMeta = el('div', { className: 'walkthrough-step-meta' });
    const stepBadgeNode = el('span', { className: 'step-badge' });
    const linePillNode = el('span', { className: 'step-line-pill' });
    topMeta.append(stepBadgeNode, linePillNode);

    const glassBox = range ? buildStepGlassCodeBox(namedCodeWin.rawLines, range, progLang) : null;
    const descNode = el('p', { className: 'walkthrough-step-desc' });

    cardBtn.appendChild(topMeta);
    if (glassBox) cardBtn.appendChild(glassBox);
    cardBtn.appendChild(descNode);

    cardBtn.addEventListener('click', () => {
      walkthroughState.activeIdx = idx;
      applySpotlight();
    });

    walkthroughList.appendChild(cardBtn);
    stepCards.push({ cardBtn, stepBadgeNode, linePillNode, descNode, range });
  }

  function applySpotlight() {
    const uiLang = store.getState().uiLang;
    const activeIdx = walkthroughState.activeIdx;
    const activeRange = activeIdx >= 0 && stepLines[activeIdx] ? stepLines[activeIdx] : null;

    namedCodeWin.tableEl.classList.toggle('has-spotlight', Boolean(activeRange));
    namedCodeWin.lineRows.forEach((row, i) => {
      const ln = i + 1;
      const inRange = Boolean(activeRange && ln >= activeRange[0] && ln <= activeRange[1]);
      row.classList.toggle('line-spotlight', inRange);
      row.classList.toggle('line-spotlight-start', Boolean(activeRange && ln === activeRange[0]));
      row.classList.toggle('line-spotlight-end', Boolean(activeRange && ln === activeRange[1]));
    });

    stepCards.forEach((sc, idx) => {
      const isAct = idx === activeIdx;
      sc.cardBtn.classList.toggle('is-active', isAct);
      sc.cardBtn.setAttribute('aria-pressed', String(isAct));
    });

    stepCounterSpan.textContent =
      activeIdx >= 0
        ? t(uiLang, 'stepCounter', { current: activeIdx + 1, total: stepCount })
        : t(uiLang, 'showAllLinesBtn');

    toggleSpotlightBtn.textContent =
      activeIdx >= 0 ? t(uiLang, 'showAllLinesBtn') : t(uiLang, 'focusStepBtn');
  }

  // Clicking any line in the named code window jumps to the step covering that line
  if (stepLines.length > 0) {
    namedCodeWin.lineRows.forEach((row, i) => {
      const ln = i + 1;
      const ownerIdx = stepLines.findIndex(([s, e]) => ln >= s && ln <= e);
      if (ownerIdx !== -1) {
        row.classList.add('line-clickable');
        row.addEventListener('click', () => {
          walkthroughState.activeIdx = ownerIdx;
          applySpotlight();
        });
      }
    });
  }

  prevStepBtn.addEventListener('click', () => {
    if (stepCount === 0) return;
    walkthroughState.activeIdx =
      walkthroughState.activeIdx <= 0 ? stepCount - 1 : walkthroughState.activeIdx - 1;
    applySpotlight();
  });

  nextStepBtn.addEventListener('click', () => {
    if (stepCount === 0) return;
    walkthroughState.activeIdx =
      walkthroughState.activeIdx < 0 ? 0 : (walkthroughState.activeIdx + 1) % stepCount;
    applySpotlight();
  });

  toggleSpotlightBtn.addEventListener('click', () => {
    walkthroughState.activeIdx = walkthroughState.activeIdx >= 0 ? -1 : 0;
    applySpotlight();
  });

  howBox.append(howHeader, walkthroughList);

  // Right Box: Complexity + C/Java/Python Notes
  const metaBox = el('div', { className: 'info-box' });
  const compTitle = el('h3', { className: 'info-box-title' });
  const compGrid = el('div', { className: 'complexity-grid' });

  const statBestLabel = el('span', { className: 'comp-label' });
  const statAvgLabel = el('span', { className: 'comp-label' });
  const statWorstLabel = el('span', { className: 'comp-label' });
  const statSpaceLabel = el('span', { className: 'comp-label' });

  const makeStat = (labelNode, val) => {
    const box = el('div', { className: 'comp-stat' });
    box.append(labelNode, el('span', { className: 'comp-value', text: val }));
    return box;
  };

  compGrid.append(
    makeStat(statBestLabel, algo.complexity.best),
    makeStat(statAvgLabel, algo.complexity.average),
    makeStat(statWorstLabel, algo.complexity.worst),
    makeStat(statSpaceLabel, algo.complexity.space)
  );

  const notesTitle = el('h3', { className: 'info-box-title' });
  const notesList = el('div', { className: 'lang-notes-list' });
  const noteTextNodes = {};

  for (const pl of SUPPORTED_PROG_LANGS) {
    const item = el('div', {
      className: `lang-note-item ${pl === progLang ? 'active-lang' : ''}`
    });
    const tag = el('span', { className: 'lang-note-tag', text: `${pl.toUpperCase()}:` });
    const bodySpan = el('span');
    noteTextNodes[pl] = bodySpan;
    item.append(tag, bodySpan);
    notesList.appendChild(item);
  }

  metaBox.append(compTitle, compGrid, notesTitle, notesList);
  infoGrid.append(howBox, metaBox);

  const footerActions = el('div', { className: 'info-footer-actions' });
  const toCodingBtn = el('button', {
    className: 'primary-btn',
    attrs: { type: 'button', id: 'jump-to-coding-btn' }
  });
  toCodingBtn.addEventListener('click', () => store.setMode('coding'));
  footerActions.appendChild(toCodingBtn);

  infoCard.append(infoBadge, algoNameEl, summaryEl, namedCodeWin.root, infoGrid, footerActions);
  container.appendChild(infoCard);

  return {
    titleEl,
    hintEl,
    anonHeaderLabel: anonCodeWin.headerLabelNode,
    guessInput,
    revealBtn,
    infoCard,
    infoBadge,
    algoNameEl,
    summaryEl,
    namedHeaderLabel: namedCodeWin.headerLabelNode,
    howTitle,
    howHint,
    prevStepBtn,
    nextStepBtn,
    stepCards,
    applySpotlight,
    compTitle,
    statBestLabel,
    statAvgLabel,
    statWorstLabel,
    statSpaceLabel,
    notesTitle,
    noteTextNodes,
    toCodingBtn
  };
}

/**
 * Mounts the Assisted Coding (Fill-in-the-blank + 2-stage Hint Bulb) DOM structure.
 * Every code segment is rendered via `createTextNode` / `<span>` and controlled `<input>` nodes.
 *
 * @param {HTMLElement} container
 * @param {object} algo
 * @param {'c'|'java'|'python'} progLang
 */
function mountAssistedCodingBody(container, algo, progLang) {
  const langCode = algo.code[progLang];
  const blanksDef = langCode.blanks;
  const parsedLines = parseSkeletonLines(langCode.skeleton);

  const panel = el('section', { className: 'workspace-panel' });

  const header = el('div', { className: 'panel-header' });
  const titleWrap = el('div');
  const algoHeaderEl = el('h2', { className: 'panel-title' });
  const instructionsEl = el('p', { className: 'panel-subtitle' });
  titleWrap.append(algoHeaderEl, instructionsEl);

  const resetBtn = el('button', {
    className: 'ghost-btn',
    attrs: { type: 'button', id: 'reset-blanks-btn' }
  });
  resetBtn.addEventListener('click', () => {
    store.resetAlgorithmBlanks(algo.id, progLang);
  });
  header.append(titleWrap, resetBtn);

  // Progress Bar Row
  const progressRow = el('div', { className: 'progress-bar-row' });
  const progressTrack = el('div', { className: 'progress-track' });
  const progressFill = el('div', { className: 'progress-fill' });
  progressTrack.appendChild(progressFill);
  const progressText = el('span', { className: 'progress-text', attrs: { id: 'coding-progress-text' } });
  progressRow.append(progressTrack, progressText);

  // Code Window with inline controlled `<input>` widgets
  const codeWin = el('div', { className: 'code-window' });
  const codeBar = el('div', { className: 'code-window-bar' });
  const codeBarTitle = el('span');
  const codeBarLang = el('span', { text: progLang.toUpperCase() });
  codeBar.append(codeBarTitle, codeBarLang);

  const codeScroll = el('div', { className: 'code-scroll' });
  const codeTable = el('div', { className: 'code-lines' });

  /** Ordered blank widgets registry */
  const blankWidgets = [];
  let blankOrdinal = 0;

  parsedLines.forEach((segments, lineIdx) => {
    const row = el('div', { className: 'code-line' });
    const num = el('span', { className: 'line-num', text: String(lineIdx + 1) });
    const content = el('span', { className: 'line-content' });

    for (const seg of segments) {
      if (seg.type === 'code') {
        appendHighlightedNodes(content, seg.text, progLang);
      } else if (seg.type === 'blank') {
        blankOrdinal += 1;
        const ord = blankOrdinal;
        const blankId = seg.blankId;
        const def = blanksDef[blankId];
        const saved = store.getBlankEntry(algo.id, progLang, blankId);

        const widget = el('span', {
          className: 'blank-widget',
          attrs: { 'data-blank-widget': blankId }
        });

        const badge = el('span', { className: 'blank-badge-num', text: `#${ord}` });

        const input = el('input', {
          className: 'blank-input',
          attrs: {
            type: 'text',
            'data-blank-id': blankId,
            spellcheck: 'false',
            autocomplete: 'off',
            autocapitalize: 'off',
            'aria-label': `Blank #${ord}`
          }
        });
        input.value = saved.value;
        input.style.width = computeInputChWidth(saved.value);

        input.addEventListener('input', () => {
          input.style.width = computeInputChWidth(input.value);
          store.setBlankValue(algo.id, progLang, blankId, input.value);
        });

        const bulbBtn = el('button', {
          className: 'bulb-btn',
          attrs: {
            type: 'button',
            'data-hint-btn': blankId
          }
        });
        const bulbIcon = el('span', { text: '💡', attrs: { 'aria-hidden': 'true' } });
        const bulbLabel = el('span');
        bulbBtn.append(bulbIcon, bulbLabel);

        bulbBtn.addEventListener('click', () => {
          const updated = store.advanceBlankHint(algo.id, progLang, blankId, def.canonical[0]);
          if (updated.hintStage === 2) {
            input.value = updated.value;
            input.style.width = computeInputChWidth(input.value);
          }
          input.focus();
        });

        const tickSpan = el('span', { className: 'status-tick hidden', text: '✓' });

        widget.append(badge, input, bulbBtn, tickSpan);
        content.appendChild(widget);

        blankWidgets.push({
          blankId,
          ordinal: ord,
          def,
          input,
          bulbBtn,
          bulbLabel,
          tickSpan
        });
      }
    }

    row.append(num, content);
    codeTable.appendChild(row);
  });

  codeScroll.appendChild(codeTable);
  codeWin.append(codeBar, codeScroll);

  const solvedBanner = el('div', {
    className: 'solved-banner hidden',
    attrs: { id: 'all-solved-banner' }
  });

  const hintsList = el('div', {
    className: 'hints-list',
    attrs: { id: 'active-hints-list' }
  });

  panel.append(header, progressRow, codeWin, solvedBanner, hintsList);
  container.appendChild(panel);

  return {
    algoHeaderEl,
    instructionsEl,
    resetBtn,
    progressFill,
    progressText,
    codeBarTitle,
    solvedBanner,
    hintsList,
    blankWidgets
  };
}

/**
 * Updates all localized strings inside the active Study Workspace IN-PLACE
 * without destroying or recreating `<input>` elements!
 */
function updateStudyStringsInPlace() {
  if (!liveStudyRefs) return;
  const state = store.getState();
  const { uiLang, primaryProgLang, activeCardProgLang } = state;
  const { algo, totalCards, safeIndex, toolbar, flashcard, coding } = liveStudyRefs;
  const algoLoc = algo.i18n[uiLang];

  // Toolbar strings
  toolbar.btnModeFlash.textContent = `🃏 ${t(uiLang, 'modeFlashcardTitle')}`;
  toolbar.btnModeCode.textContent = `⌨️ ${t(uiLang, 'modeCodingTitle')}`;
  toolbar.primaryChip.textContent = t(uiLang, 'primaryLangBadge', {
    lang: UI_STRINGS[uiLang].langNames[primaryProgLang]
  });
  toolbar.prevBtn.textContent = t(uiLang, 'prevCard');
  toolbar.nextBtn.textContent = t(uiLang, 'nextCard');
  toolbar.counterSpan.textContent = t(uiLang, 'cardCounter', {
    current: safeIndex + 1,
    total: totalCards
  });

  toolbar.tempLabel.textContent = t(uiLang, 'tempLangLabel');
  for (const opt of toolbar.tempSelect.options) {
    opt.textContent = UI_STRINGS[uiLang].langNames[opt.value];
  }
  const isTempDifferent = activeCardProgLang !== primaryProgLang;
  toolbar.tempNote.textContent = isTempDifferent
    ? t(uiLang, 'tempLangResetNote', { lang: UI_STRINGS[uiLang].langNames[primaryProgLang] })
    : '';
  toolbar.tempNote.classList.toggle('hidden', !isTempDifferent);

  // Flashcard strings
  if (flashcard) {
    const isRevealed = Boolean(state.revealedCards[algo.id]);
    flashcard.titleEl.textContent = t(uiLang, 'flashcardAnonTitle');
    flashcard.hintEl.textContent = t(uiLang, 'flashcardAnonHint');
    flashcard.anonHeaderLabel.textContent = algoLoc.category;
    flashcard.guessInput.placeholder = t(uiLang, 'guessInputPlaceholder');
    flashcard.revealBtn.textContent = isRevealed
      ? t(uiLang, 'hideCardBtn')
      : t(uiLang, 'revealCardBtn');
    flashcard.infoCard.classList.toggle('hidden', !isRevealed);

    flashcard.infoBadge.textContent = t(uiLang, 'infoCardBadge');
    flashcard.algoNameEl.textContent = algoLoc.name;
    flashcard.summaryEl.textContent = algoLoc.summary;
    flashcard.namedHeaderLabel.textContent = t(uiLang, 'realCodeTitle');
    flashcard.howTitle.textContent = t(uiLang, 'howItWorksTitle');
    flashcard.howHint.textContent = t(uiLang, 'walkthroughHint');
    flashcard.prevStepBtn.textContent = t(uiLang, 'prevStepBtn');
    flashcard.nextStepBtn.textContent = t(uiLang, 'nextStepBtn');

    flashcard.stepCards.forEach((sc, idx) => {
      sc.stepBadgeNode.textContent = t(uiLang, 'stepBadge', { num: idx + 1 });
      if (sc.range) {
        const [startLn, endLn] = sc.range;
        sc.linePillNode.textContent =
          startLn === endLn
            ? t(uiLang, 'lineSingle', { line: startLn })
            : t(uiLang, 'lineRange', { start: startLn, end: endLn });
        sc.linePillNode.classList.remove('hidden');
      } else {
        sc.linePillNode.classList.add('hidden');
      }
      sc.descNode.textContent = algoLoc.steps[idx] || '';
    });
    flashcard.applySpotlight();

    flashcard.compTitle.textContent = t(uiLang, 'complexityTitle');
    flashcard.statBestLabel.textContent = t(uiLang, 'timeBest');
    flashcard.statAvgLabel.textContent = t(uiLang, 'timeAvg');
    flashcard.statWorstLabel.textContent = t(uiLang, 'timeWorst');
    flashcard.statSpaceLabel.textContent = t(uiLang, 'spaceComp');

    flashcard.notesTitle.textContent = t(uiLang, 'langNotesTitle');
    for (const pl of SUPPORTED_PROG_LANGS) {
      flashcard.noteTextNodes[pl].textContent = algoLoc.langNotes[pl];
    }

    flashcard.toCodingBtn.textContent = t(uiLang, 'switchToCodingBtn');
  }

  // Assisted Coding strings
  if (coding) {
    coding.algoHeaderEl.textContent = `${algoLoc.name} — ${t(uiLang, 'codingHeaderTitle')}`;
    coding.instructionsEl.textContent = t(uiLang, 'codingInstructions');
    coding.resetBtn.textContent = t(uiLang, 'resetBlanksBtn');
    coding.codeBarTitle.textContent = algoLoc.name;
    coding.solvedBanner.textContent = `🎉 ${t(uiLang, 'allSolvedBanner')}`;
    refreshCodingValidationAndHintsInPlace();
  }
}

/**
 * Surgically updates blank validation classes, bulb button stages/titles, progress bar,
 * and opened hint callouts WITHOUT touching `<input>` focus or values (except on reset).
 *
 * @param {{syncValuesFromStore?: boolean}} [opts]
 */
function refreshCodingValidationAndHintsInPlace(opts = {}) {
  if (!liveStudyRefs || !liveStudyRefs.coding) return;
  const state = store.getState();
  const { uiLang } = state;
  const { algo, progLang, coding } = liveStudyRefs;

  let solvedCount = 0;
  const totalBlanks = coding.blankWidgets.length;

  coding.hintsList.replaceChildren();

  for (const w of coding.blankWidgets) {
    const entry = store.getBlankEntry(algo.id, progLang, w.blankId);

    if (opts.syncValuesFromStore && w.input.value !== entry.value) {
      w.input.value = entry.value;
      w.input.style.width = computeInputChWidth(entry.value);
    }

    const check = validateBlankAnswer(entry.value, w.def.canonical, progLang, {
      allowOuterParens: Boolean(w.def.allowOuterParens)
    });

    if (check.isValid) {
      solvedCount += 1;
    }

    const isAutoFilled = entry.hintStage === 2 && check.isValid;
    w.input.classList.toggle('is-valid', check.isValid && !isAutoFilled);
    w.input.classList.toggle('is-autofilled', isAutoFilled);
    w.tickSpan.classList.toggle('hidden', !check.isValid);

    // Bulb button stage styling & localized label
    w.bulbBtn.classList.toggle('stage-1', entry.hintStage === 1);
    w.bulbBtn.classList.toggle('stage-2', entry.hintStage === 2);

    if (entry.hintStage === 0) {
      w.bulbLabel.textContent = t(uiLang, 'hintBtnLabel0');
      w.bulbBtn.title = t(uiLang, 'hintBtnStage0Title');
    } else if (entry.hintStage === 1) {
      w.bulbLabel.textContent = t(uiLang, 'hintBtnLabel1');
      w.bulbBtn.title = t(uiLang, 'hintBtnStage1Title');
    } else {
      w.bulbLabel.textContent = t(uiLang, 'hintBtnLabel2');
      w.bulbBtn.title = t(uiLang, 'hintBtnStage2Title');
    }

    // If hintStage >= 1, display the localized hint card in the hints drawer
    if (entry.hintStage >= 1) {
      const item = el('div', {
        className: 'hint-item',
        attrs: { 'data-hint-callout': w.blankId }
      });
      const titleText =
        t(uiLang, 'hintDrawerTitle', { num: w.ordinal }) +
        (entry.hintStage === 2 ? ` ${t(uiLang, 'hintAutoFilledTag')}` : ':');
      item.append(
        el('span', { className: 'hint-item-title', text: titleText }),
        el('span', { className: 'hint-item-body', text: w.def.hints[uiLang] })
      );
      coding.hintsList.appendChild(item);
    }
  }

  const pct = totalBlanks > 0 ? Math.round((solvedCount / totalBlanks) * 100) : 0;
  coding.progressFill.style.width = `${pct}%`;
  coding.progressText.textContent = t(uiLang, 'progressLabel', {
    solved: solvedCount,
    total: totalBlanks
  });
  coding.solvedBanner.classList.toggle('hidden', !(totalBlanks > 0 && solvedCount === totalBlanks));
}

/**
 * Central State Subscription Dispatcher.
 */
function bootstrap() {
  const mainContainer = document.getElementById('main-content');

  // Topbar event bindings
  document.getElementById('brand-home-btn').addEventListener('click', () => {
    store.openView('menu');
  });
  document.getElementById('top-menu-btn').addEventListener('click', () => {
    store.openView('menu');
  });
  document.getElementById('btn-lang-tr').addEventListener('click', () => {
    store.setUiLang('tr');
  });
  document.getElementById('btn-lang-en').addEventListener('click', () => {
    store.setUiLang('en');
  });

  store.subscribe((state, reason) => {
    syncTopbar();

    if (state.view === 'menu') {
      renderMenuView(mainContainer);
      return;
    }

    // In Study view: handle surgical updates without unmounting `<input>` components!
    if (reason === 'uiLang' && liveStudyRefs) {
      updateStudyStringsInPlace();
      return;
    }

    if (reason === 'cardReveal' && liveStudyRefs && liveStudyRefs.flashcard) {
      updateStudyStringsInPlace();
      return;
    }

    if ((reason === 'blankInput' || reason === 'blankHint') && liveStudyRefs && liveStudyRefs.coding) {
      refreshCodingValidationAndHintsInPlace();
      return;
    }

    if (reason === 'blankReset' && liveStudyRefs && liveStudyRefs.coding) {
      refreshCodingValidationAndHintsInPlace({ syncValuesFromStore: true });
      return;
    }

    // Structural navigation changes (concept, mode, cardNav, activeCardProgLang, primaryProgLang, view)
    ensureDatasetAndRenderStudy(mainContainer);
  });

  // Initial paint
  syncTopbar();
  if (store.getState().view === 'menu') {
    renderMenuView(mainContainer);
  } else {
    ensureDatasetAndRenderStudy(mainContainer);
  }
}

bootstrap();
