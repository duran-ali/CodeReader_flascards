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
import {
  CONCEPTS_CATALOG,
  loadConceptData,
  loadInterviewPrepData,
  loadLanguageGuidesData,
  loadAdvancedConceptsData
} from './core/loader.js';
import { appendHighlightedNodes, parseSkeletonLines } from './core/highlighter.js';
import { validateBlankAnswer } from './core/normalizer.js';

const store = createStore();

/** Currently loaded concept dataset `{ conceptId, algorithms: [...] }` */
let activeDataset = null;
let loadingToken = 0;

/** Lazy-loaded Interview Prep dataset `{ topics, guide, questions }` */
let interviewDataset = null;
let interviewLoadToken = 0;

/** Lazy-loaded Language Guides & Advanced Concepts datasets */
let languageGuidesDataset = null;
let advancedConceptsDataset = null;
let advancedLoadToken = 0;

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Active DOM registry for live surgical updates during `uiLang`, `blankInput`, or `blankHint`
 * without unmounting `<input>` elements!
 */
let liveStudyRefs = null;
let liveMenuRefs = null;

/**
 * Progressive disclosure state for Main Menu tiles so they start compact & uncluttered
 * and smoothly expand into detailed rectangles when clicked.
 */
const menuDisclosure = {
  langExpanded: false,
  modeExpanded: false,
  expandedConceptId: null
};

const PROG_LANG_DESCRIPTIONS = {
  tr: {
    c: 'İşaretçiler, bellek sınırları ve düşük seviye dizi kontrolü',
    cpp: 'STL (vector, priority_queue, unordered_map) ve yüksek performans',
    java: 'Tip güvenli koleksiyonlar (ArrayDeque, List<Integer>) ve OOP yapısı',
    python: 'Dilimleme (slicing), deque ve yalın ifade gücü',
    javascript: 'Modern ES6+ (Map, Set, destructuring) ve web çalışma ortamı'
  },
  en: {
    c: 'Pointers, manual bounds discipline, and low-level array control',
    cpp: 'STL containers (vector, priority_queue, unordered_map) and speed',
    java: 'Type-safe collections (ArrayDeque, List<Integer>) and OOP structure',
    python: 'Expressive slicing, deque idioms, and concise syntax',
    javascript: 'Modern ES6+ (Map, Set, destructuring) for the web runtime'
  }
};

const LANG_SHORT_LABEL = {
  c: 'C',
  cpp: 'C++',
  java: 'Java',
  python: 'Python',
  javascript: 'JS'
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
  const langSpan = el('span', { text: LANG_SHORT_LABEL[progLang] || progLang.toUpperCase() });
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
  const { uiLang, view, theme } = state;

  document.documentElement.lang = uiLang;
  document.documentElement.setAttribute('data-theme', theme || 'light');
  document.getElementById('brand-title').textContent = t(uiLang, 'appTitle');
  document.getElementById('brand-subtitle').textContent = t(uiLang, 'appSubtitle');

  const topMenuBtn = document.getElementById('top-menu-btn');
  topMenuBtn.textContent = t(uiLang, 'backToMenu');
  topMenuBtn.classList.toggle('hidden', view === 'menu');

  const topInterviewBtn = document.getElementById('top-interview-btn');
  if (topInterviewBtn) {
    topInterviewBtn.textContent = t(uiLang, 'navInterviewPrep');
    topInterviewBtn.classList.toggle('active-nav-btn', view === 'interview');
  }

  const topAdvancedBtn = document.getElementById('top-advanced-btn');
  if (topAdvancedBtn) {
    topAdvancedBtn.textContent = t(uiLang, 'navAdvanced');
    topAdvancedBtn.classList.toggle('active-nav-btn', view === 'advanced');
  }

  const btnTr = document.getElementById('btn-lang-tr');
  const btnEn = document.getElementById('btn-lang-en');
  btnTr.classList.toggle('active', uiLang === 'tr');
  btnEn.classList.toggle('active', uiLang === 'en');
  document.getElementById('ui-lang-group').setAttribute('aria-label', t(uiLang, 'langSwitchAria'));

  const btnLight = document.getElementById('btn-theme-light');
  const btnDark = document.getElementById('btn-theme-dark');
  const themeGroup = document.getElementById('theme-toggle-group');
  if (btnLight && btnDark && themeGroup) {
    const activeTheme = theme || 'light';
    btnLight.classList.toggle('active', activeTheme === 'light');
    btnDark.classList.toggle('active', activeTheme === 'dark');
    btnLight.setAttribute('aria-pressed', String(activeTheme === 'light'));
    btnDark.setAttribute('aria-pressed', String(activeTheme === 'dark'));
    btnLight.title = t(uiLang, 'themeLightTitle');
    btnLight.setAttribute('aria-label', t(uiLang, 'themeLightTitle'));
    btnDark.title = t(uiLang, 'themeDarkTitle');
    btnDark.setAttribute('aria-label', t(uiLang, 'themeDarkTitle'));
    themeGroup.setAttribute('aria-label', t(uiLang, 'themeSwitchAria'));
  }
}

/**
 * Renders the Main Menu view (`view === 'menu'`) with progressive square-to-rectangle disclosure.
 * Keeps DOM references in `liveMenuRefs` so clicking tiles smoothly animates width & details
 * without tearing down the DOM.
 * @param {HTMLElement} container
 */
function renderMenuView(container) {
  liveStudyRefs = null;
  container.replaceChildren();

  const state = store.getState();
  const { uiLang } = state;

  // Compact Editorial Hero Header (minimalist, no paragraph clutter)
  const hero = el('section', { className: 'hero-card' });
  const heroBadge = el('span', { className: 'hero-badge' });
  const heroTitle = el('h1', { className: 'hero-title' });
  hero.append(heroBadge, heroTitle);
  container.appendChild(hero);

  // Step 1: Primary Programming Language Selection (Square -> Expanded Rectangle)
  const secLang = el('section', { className: 'menu-section' });
  const langHeadingRow = el('div', { className: 'section-heading-row' });
  const langHeading = el('h2', { className: 'section-heading' });
  const langGuideBtn = el('button', {
    className: 'contextual-guide-btn',
    attrs: { type: 'button', id: 'menu-lang-guide-btn' }
  });
  langGuideBtn.addEventListener('click', () => {
    store.openAdvanced('lang-guide', store.getState().primaryProgLang);
  });
  langHeadingRow.append(langHeading, langGuideBtn);

  const langRow = el('div', { className: 'expand-tile-row' });
  const langTiles = {};

  for (const pl of SUPPORTED_PROG_LANGS) {
    const tile = el('button', {
      className: 'choice-tile tile-square',
      attrs: { type: 'button', 'data-prog-lang': pl }
    });
    const tag = el('span', { className: 'choice-tag' });
    const descWrap = el('div', { className: 'tile-details' });
    const desc = el('span', { className: 'choice-desc' });
    descWrap.appendChild(desc);
    tile.append(tag, descWrap);

    tile.addEventListener('click', () => {
      menuDisclosure.langExpanded = true;
      store.setPrimaryProgLang(pl);
      syncMenuInPlace();
    });

    langRow.appendChild(tile);
    langTiles[pl] = { tile, tag, desc };
  }
  secLang.append(langHeadingRow, langRow);
  container.appendChild(secLang);

  // Step 2: Study Mode Selection (Compact Tile -> Expanded Rectangle)
  const secMode = el('section', { className: 'menu-section' });
  const modeHeading = el('h2', { className: 'section-heading' });
  const modeRow = el('div', { className: 'expand-tile-row' });
  const modeTiles = {};

  const modeIds = [
    { id: 'flashcard', icon: '🃏' },
    { id: 'coding', icon: '⌨️' }
  ];

  for (const m of modeIds) {
    const tile = el('button', {
      className: 'choice-tile tile-mode-compact',
      attrs: { type: 'button', 'data-mode-choice': m.id }
    });
    const head = el('span', { className: 'mode-title' });
    const descWrap = el('div', { className: 'tile-details' });
    const desc = el('span', { className: 'choice-desc' });
    descWrap.appendChild(desc);
    tile.append(head, descWrap);

    tile.addEventListener('click', () => {
      menuDisclosure.modeExpanded = true;
      store.setMode(m.id);
      syncMenuInPlace();
    });

    modeRow.appendChild(tile);
    modeTiles[m.id] = { tile, icon: m.icon, head, desc };
  }
  secMode.append(modeHeading, modeRow);
  container.appendChild(secMode);

  // Step 3: Concept Selection (Minimalist Tiles -> Click to Expand Details & Start)
  const secConcepts = el('section', { className: 'menu-section' });
  const conceptsHeading = el('h2', { className: 'section-heading' });
  const conceptsGrid = el('div', { className: 'concepts-grid' });
  const conceptCards = {};

  for (const concept of CONCEPTS_CATALOG) {
    const card = el('article', {
      className: 'concept-card',
      attrs: { 'data-concept-card': concept.id, tabindex: '0', role: 'button' }
    });

    const top = el('div', { className: 'concept-top' });
    const metaRow = el('div', { className: 'concept-meta-row' });
    const iconNode = el('span', { className: 'concept-icon', text: concept.icon });
    const countNode = el('span', { className: 'concept-count-badge' });
    metaRow.append(iconNode, countNode);

    const titleNode = el('h3', { className: 'concept-title' });
    top.append(metaRow, titleNode);

    const detailsWrap = el('div', { className: 'concept-details' });
    const subtitleNode = el('p', { className: 'concept-subtitle' });
    const descNode = el('p', { className: 'concept-desc' });
    const startBtn = el('button', {
      className: 'primary-btn concept-start-btn',
      attrs: { type: 'button', 'data-start-concept': concept.id }
    });
    startBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.openView('study', { conceptId: concept.id, cardIndex: 0 });
    });

    detailsWrap.append(subtitleNode, descNode, startBtn);
    card.append(top, detailsWrap);

    const toggleConcept = () => {
      menuDisclosure.expandedConceptId =
        menuDisclosure.expandedConceptId === concept.id ? null : concept.id;
      syncMenuInPlace();
    };
    card.addEventListener('click', toggleConcept);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleConcept();
      }
    });

    conceptsGrid.appendChild(card);
    conceptCards[concept.id] = {
      concept,
      card,
      countNode,
      titleNode,
      subtitleNode,
      descNode,
      startBtn
    };
  }
  secConcepts.append(conceptsHeading, conceptsGrid);
  container.appendChild(secConcepts);

  // Interview Prep & Language/Advanced Programming Entry Cards
  const secHubs = el('section', { className: 'menu-section' });
  const hubGrid = el('div', { className: 'menu-hub-grid' });

  const interviewBanner = el('div', { className: 'menu-interview-card' });
  const interviewMeta = el('div', { className: 'menu-interview-copy' });
  const interviewBadge = el('span', { className: 'hero-badge' });
  const interviewTitle = el('h2', { className: 'menu-interview-title' });
  const interviewDesc = el('p', { className: 'menu-interview-desc' });
  interviewMeta.append(interviewBadge, interviewTitle, interviewDesc);

  const interviewCta = el('button', {
    className: 'primary-btn menu-interview-cta',
    attrs: { type: 'button', id: 'menu-interview-cta-btn' }
  });
  interviewCta.addEventListener('click', () => {
    store.openInterview('quiz');
  });
  interviewBanner.append(interviewMeta, interviewCta);

  const advBanner = el('div', { className: 'menu-interview-card' });
  const advMeta = el('div', { className: 'menu-interview-copy' });
  const advBadge = el('span', { className: 'hero-badge' });
  const advTitle = el('h2', { className: 'menu-interview-title' });
  const advDesc = el('p', { className: 'menu-interview-desc' });
  advMeta.append(advBadge, advTitle, advDesc);

  const advCta = el('button', {
    className: 'primary-btn menu-interview-cta',
    attrs: { type: 'button', id: 'menu-advanced-cta-btn' }
  });
  advCta.addEventListener('click', () => {
    store.openAdvanced('advanced-topics', store.getState().primaryProgLang, {
      filterTopicsByLang: true
    });
  });
  advBanner.append(advMeta, advCta);

  hubGrid.append(interviewBanner, advBanner);
  secHubs.appendChild(hubGrid);
  container.appendChild(secHubs);

  liveMenuRefs = {
    heroBadge,
    heroTitle,
    langHeading,
    langGuideBtn,
    langTiles,
    modeHeading,
    modeTiles,
    conceptsHeading,
    conceptCards,
    interviewBadge,
    interviewTitle,
    interviewDesc,
    interviewCta,
    advBadge,
    advTitle,
    advDesc,
    advCta
  };

  syncMenuInPlace();
}

/**
 * Updates Main Menu texts and expanded/collapsed states IN-PLACE so CSS transitions animate smoothly.
 */
function syncMenuInPlace() {
  if (!liveMenuRefs) return;
  const { uiLang, primaryProgLang, mode } = store.getState();

  liveMenuRefs.heroBadge.textContent = t(uiLang, 'menuHeroBadge');
  liveMenuRefs.heroTitle.textContent = t(uiLang, 'menuHeroTitle');
  liveMenuRefs.langHeading.textContent = t(uiLang, 'step1ProgLang');
  if (liveMenuRefs.langGuideBtn) {
    liveMenuRefs.langGuideBtn.textContent = t(uiLang, 'menuLangGuideLink', {
      lang: UI_STRINGS[uiLang].langNames[primaryProgLang]
    });
  }
  liveMenuRefs.modeHeading.textContent = t(uiLang, 'step2Mode');
  liveMenuRefs.conceptsHeading.textContent = t(uiLang, 'step3Concept');

  for (const pl of SUPPORTED_PROG_LANGS) {
    const item = liveMenuRefs.langTiles[pl];
    const isSelected = primaryProgLang === pl;
    const isExpanded = isSelected && menuDisclosure.langExpanded;
    item.tag.textContent = UI_STRINGS[uiLang].langNames[pl];
    item.desc.textContent = PROG_LANG_DESCRIPTIONS[uiLang][pl];
    item.tile.classList.toggle('selected', isSelected);
    item.tile.classList.toggle('is-expanded', isExpanded);
    item.tile.setAttribute('aria-pressed', String(isSelected));
  }

  const modeLabels = {
    flashcard: {
      title: t(uiLang, 'modeFlashcardTitle'),
      desc: t(uiLang, 'modeFlashcardDesc')
    },
    coding: {
      title: t(uiLang, 'modeCodingTitle'),
      desc: t(uiLang, 'modeCodingDesc')
    }
  };
  for (const [mId, item] of Object.entries(liveMenuRefs.modeTiles)) {
    const isSelected = mode === mId;
    const isExpanded = isSelected && menuDisclosure.modeExpanded;
    item.head.textContent = `${item.icon} ${modeLabels[mId].title}`;
    item.desc.textContent = modeLabels[mId].desc;
    item.tile.classList.toggle('selected', isSelected);
    item.tile.classList.toggle('is-expanded', isExpanded);
    item.tile.setAttribute('aria-pressed', String(isSelected));
  }

  for (const [cId, item] of Object.entries(liveMenuRefs.conceptCards)) {
    const cLoc = item.concept.i18n[uiLang];
    const isExpanded = menuDisclosure.expandedConceptId === cId;
    item.countNode.textContent = t(uiLang, 'cardsCount', { count: item.concept.algorithmCount });
    item.titleNode.textContent = cLoc.title;
    item.subtitleNode.textContent = cLoc.subtitle;
    item.descNode.textContent = cLoc.description;
    item.startBtn.textContent = t(uiLang, 'startDeckBtn');
    item.card.classList.toggle('is-expanded', isExpanded);
    item.card.setAttribute('aria-expanded', String(isExpanded));
  }

  if (liveMenuRefs.interviewBadge) {
    liveMenuRefs.interviewBadge.textContent = t(uiLang, 'menuInterviewBadge');
    liveMenuRefs.interviewTitle.textContent = t(uiLang, 'menuInterviewTitle');
    liveMenuRefs.interviewDesc.textContent = t(uiLang, 'menuInterviewDesc');
    liveMenuRefs.interviewCta.textContent = t(uiLang, 'menuInterviewCta');
  }
  if (liveMenuRefs.advBadge) {
    liveMenuRefs.advBadge.textContent = t(uiLang, 'menuAdvancedBadge');
    liveMenuRefs.advTitle.textContent = t(uiLang, 'menuAdvancedTitle');
    liveMenuRefs.advDesc.textContent = t(uiLang, 'menuAdvancedDesc');
    liveMenuRefs.advCta.textContent = t(uiLang, 'menuAdvancedCta');
  }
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
    const tag = el('span', {
      className: 'lang-note-tag',
      text: `${LANG_SHORT_LABEL[pl] || pl.toUpperCase()}:`
    });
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
 * Lazy-loads the Interview Prep dataset and renders the Interview Prep hub.
 * @param {HTMLElement} container
 */
async function ensureInterviewDataAndRender(container) {
  liveStudyRefs = null;
  liveMenuRefs = null;

  if (interviewDataset) {
    renderInterviewView(container);
    return;
  }

  const state = store.getState();
  container.replaceChildren(
    el('div', { className: 'workspace-panel', text: t(state.uiLang, 'loadingInterview') })
  );

  const myToken = ++interviewLoadToken;
  try {
    const data = await loadInterviewPrepData();
    if (myToken !== interviewLoadToken) return;
    interviewDataset = data;
    renderInterviewView(container);
  } catch (err) {
    if (myToken !== interviewLoadToken) return;
    container.replaceChildren(
      el('div', {
        className: 'workspace-panel',
        text: `${t(state.uiLang, 'loadError')} (${err.message})`
      })
    );
  }
}

/**
 * Resolves a topic display label for the Interview Prep view.
 * @param {string} topicId
 * @param {'tr'|'en'} uiLang
 * @returns {string}
 */
function getInterviewTopicLabel(topicId, uiLang) {
  const topic = interviewDataset?.topics?.find((tp) => tp.id === topicId);
  return topic?.i18n?.[uiLang] || topicId;
}

/**
 * Computes score metrics for the active interview quiz session.
 * @param {object} interviewState
 * @returns {{answered: number, correct: number, wrong: number}}
 */
function computeInterviewScore(interviewState) {
  const orderSet = new Set(interviewState.order || []);
  let answered = 0;
  let correct = 0;
  let wrong = 0;
  for (const [qId, entry] of Object.entries(interviewState.answers || {})) {
    if (!orderSet.has(qId) || !entry) continue;
    answered += 1;
    if (entry.isCorrect) correct += 1;
    else wrong += 1;
  }
  return { answered, correct, wrong };
}

/**
 * Renders the Interview Prep view (`quiz` or `guide`) cleanly from store state
 * so `TR/EN` and `Light/Dark` switches never drop active quiz progress or explanations.
 * @param {HTMLElement} container
 */
function renderInterviewView(container) {
  if (!interviewDataset) return;

  const allQuestionIds = interviewDataset.questions.map((q) => q.id);
  store.ensureInterviewQuizOrder(allQuestionIds);

  const state = store.getState();
  const { uiLang, interview } = state;

  container.replaceChildren();
  const shell = el('div', { className: 'interview-shell' });

  // Header & Segmented Tabs
  const header = el('section', { className: 'interview-header' });
  const headerTop = el('div', { className: 'interview-header-copy' });
  headerTop.append(
    el('span', { className: 'hero-badge', text: t(uiLang, 'interviewHeroBadge') }),
    el('h1', { className: 'interview-title', text: t(uiLang, 'interviewHeroTitle') })
  );

  const tabs = el('div', { className: 'interview-tabs', attrs: { role: 'tablist' } });
  const quizTabBtn = el('button', {
    className: `interview-tab-btn${interview.subTab === 'quiz' ? ' active' : ''}`,
    text: t(uiLang, 'interviewTabQuiz'),
    attrs: {
      type: 'button',
      id: 'interview-tab-quiz',
      role: 'tab',
      'aria-selected': String(interview.subTab === 'quiz')
    }
  });
  quizTabBtn.addEventListener('click', () => store.setInterviewSubTab('quiz'));

  const guideTabBtn = el('button', {
    className: `interview-tab-btn${interview.subTab === 'guide' ? ' active' : ''}`,
    text: t(uiLang, 'interviewTabGuide'),
    attrs: {
      type: 'button',
      id: 'interview-tab-guide',
      role: 'tab',
      'aria-selected': String(interview.subTab === 'guide')
    }
  });
  guideTabBtn.addEventListener('click', () => store.setInterviewSubTab('guide'));

  tabs.append(quizTabBtn, guideTabBtn);
  header.append(headerTop, tabs);
  shell.appendChild(header);

  if (interview.subTab === 'guide') {
    shell.appendChild(buildInterviewGuideSection(uiLang, interview.guideFilter));
  } else {
    shell.appendChild(buildInterviewQuizSection(uiLang, interview));
  }

  container.appendChild(shell);
}

/**
 * Builds the Mixed-Topic Randomized Interview Quiz section (active question or summary).
 * @param {'tr'|'en'} uiLang
 * @param {object} interview
 * @returns {HTMLElement}
 */
function buildInterviewQuizSection(uiLang, interview) {
  const questionMap = new Map(interviewDataset.questions.map((q) => [q.id, q]));
  const order = interview.order || [];
  const score = computeInterviewScore(interview);
  const allQuestionIds = interviewDataset.questions.map((q) => q.id);

  if (interview.completed) {
    return buildInterviewQuizSummary(uiLang, interview, order, questionMap, score, allQuestionIds);
  }

  const total = order.length;
  const boundedIdx = Math.max(0, Math.min(total - 1, interview.currentIdx || 0));
  const q = questionMap.get(order[boundedIdx]);
  if (!q) {
    return el('div', { className: 'workspace-panel', text: t(uiLang, 'loadError') });
  }

  const qLoc = q.i18n[uiLang];
  const answerRecord = interview.answers?.[q.id] || null;
  const inspected =
    typeof interview.inspectedOption === 'number'
      ? interview.inspectedOption
      : answerRecord
        ? answerRecord.firstSelectedIdx
        : null;

  const card = el('section', {
    className: 'workspace-panel quiz-card',
    attrs: { 'data-question-id': q.id }
  });

  // Top meta bar: Counter, Topic badge, Difficulty badge, Live score, New Shuffled Quiz button
  const metaBar = el('div', { className: 'quiz-meta-bar' });
  const metaLeft = el('div', { className: 'quiz-meta-badges' });
  metaLeft.append(
    el('span', {
      className: 'badge badge-counter',
      text: t(uiLang, 'quizQuestionCounter', { current: boundedIdx + 1, total })
    }),
    el('span', {
      className: 'badge badge-topic',
      text: getInterviewTopicLabel(q.topic, uiLang)
    }),
    el('span', {
      className: `badge badge-diff diff-${q.difficulty}`,
      text: t(
        uiLang,
        q.difficulty === 'easy'
          ? 'difficultyEasy'
          : q.difficulty === 'hard'
            ? 'difficultyHard'
            : 'difficultyMedium'
      )
    })
  );

  const metaRight = el('div', { className: 'quiz-meta-actions' });
  metaRight.appendChild(
    el('span', {
      className: 'quiz-score-pill',
      text: t(uiLang, 'quizScoreLabel', { correct: score.correct, wrong: score.wrong })
    })
  );

  const reshuffleBtn = el('button', {
    className: 'secondary-btn quiz-reshuffle-btn',
    text: t(uiLang, 'quizNewShuffledBtn'),
    attrs: { type: 'button', id: 'quiz-reshuffle-btn' }
  });
  reshuffleBtn.addEventListener('click', () => store.startNewInterviewQuiz(allQuestionIds));
  metaRight.appendChild(reshuffleBtn);

  metaBar.append(metaLeft, metaRight);
  card.appendChild(metaBar);

  // Progress bar
  const progressTrack = el('div', { className: 'progress-bar-track quiz-progress-bar' });
  const pct = total > 0 ? Math.round((score.answered / total) * 100) : 0;
  const progressFill = el('div', { className: 'progress-bar-fill' });
  progressFill.style.width = `${pct}%`;
  progressTrack.appendChild(progressFill);
  card.appendChild(progressTrack);

  // Question prompt
  card.appendChild(el('h2', { className: 'quiz-prompt', text: qLoc.prompt }));

  // 4 clickable options (always remain clickable so users can inspect every wrong option's reason)
  const optionsList = el('div', { className: 'quiz-options-list' });
  qLoc.options.forEach((optText, idx) => {
    const letter = OPTION_LETTERS[idx] || String(idx + 1);
    const isCorrectOpt = idx === q.correctIndex;
    const wasClickedWrong = Boolean(answerRecord?.clickedWrong?.includes(idx));
    const isInspected = inspected === idx;

    let cls = 'quiz-option-btn';
    if (answerRecord) {
      if (isCorrectOpt) cls += ' is-correct';
      if (wasClickedWrong) cls += ' is-wrong';
    }
    if (isInspected) cls += ' is-inspected';

    const btn = el('button', {
      className: cls,
      attrs: {
        type: 'button',
        'data-option-index': String(idx),
        'aria-pressed': String(isInspected)
      }
    });
    btn.append(
      el('span', { className: 'opt-letter', text: letter }),
      el('span', { className: 'opt-text', text: optText })
    );
    btn.addEventListener('click', () => {
      store.selectInterviewOption(q.id, idx, q.correctIndex);
    });
    optionsList.appendChild(btn);
  });
  card.appendChild(optionsList);

  // Per-option immediate explanation callouts
  if (inspected !== null && inspected >= 0 && inspected < qLoc.options.length) {
    const feedbackStack = el('div', { className: 'feedback-stack', attrs: { id: 'quiz-feedback-area' } });
    const inspectedLetter = OPTION_LETTERS[inspected] || String(inspected + 1);
    const correctLetter = OPTION_LETTERS[q.correctIndex] || String(q.correctIndex + 1);

    if (inspected !== q.correctIndex) {
      const wrongCard = el('div', {
        className: 'feedback-card feedback-wrong',
        attrs: { id: 'quiz-feedback-wrong' }
      });
      wrongCard.append(
        el('div', {
          className: 'feedback-title',
          text: `✕ ${t(uiLang, 'quizWhyWrongTitle', { letter: inspectedLetter })}`
        }),
        el('p', {
          className: 'feedback-body',
          text: qLoc.whyWrong?.[String(inspected)] || ''
        })
      );
      feedbackStack.appendChild(wrongCard);

      const correctCard = el('div', {
        className: 'feedback-card feedback-correct',
        attrs: { id: 'quiz-feedback-correct' }
      });
      correctCard.append(
        el('div', {
          className: 'feedback-title',
          text: `✓ ${t(uiLang, 'quizWhyCorrectTitle', { letter: correctLetter })}`
        }),
        el('p', { className: 'feedback-body', text: qLoc.whyCorrect })
      );
      feedbackStack.appendChild(correctCard);
    } else {
      const correctCard = el('div', {
        className: 'feedback-card feedback-correct',
        attrs: { id: 'quiz-feedback-correct' }
      });
      correctCard.append(
        el('div', {
          className: 'feedback-title',
          text: `✓ ${t(uiLang, 'quizCorrectBadge')} — ${t(uiLang, 'quizWhyCorrectTitle', { letter: correctLetter })}`
        }),
        el('p', { className: 'feedback-body', text: qLoc.whyCorrect })
      );
      feedbackStack.appendChild(correctCard);
    }

    feedbackStack.appendChild(
      el('p', {
        className: 'feedback-meta-hint',
        text: `${t(uiLang, 'quizExploreOtherWrongHint')} (${t(uiLang, 'quizFirstAttemptNote')})`
      })
    );
    card.appendChild(feedbackStack);
  }

  // Footer navigation controls
  const navRow = el('div', { className: 'quiz-nav-row' });
  const prevBtn = el('button', {
    className: 'secondary-btn',
    text: t(uiLang, 'quizPrevBtn'),
    attrs: { type: 'button', id: 'quiz-prev-btn' }
  });
  prevBtn.disabled = boundedIdx === 0;
  prevBtn.addEventListener('click', () => store.goToInterviewQuestion(boundedIdx - 1));

  const nextActionWrap = el('div', { className: 'quiz-nav-right' });
  if (boundedIdx < total - 1) {
    const nextBtn = el('button', {
      className: 'primary-btn',
      text: t(uiLang, 'quizNextBtn'),
      attrs: { type: 'button', id: 'quiz-next-btn' }
    });
    nextBtn.addEventListener('click', () => store.goToInterviewQuestion(boundedIdx + 1));
    nextActionWrap.appendChild(nextBtn);
  } else {
    const finishBtn = el('button', {
      className: 'primary-btn',
      text: t(uiLang, 'quizFinishBtn'),
      attrs: { type: 'button', id: 'quiz-finish-btn' }
    });
    finishBtn.addEventListener('click', () => store.finishInterviewQuiz());
    nextActionWrap.appendChild(finishBtn);
  }

  navRow.append(prevBtn, nextActionWrap);
  card.appendChild(navRow);

  return card;
}

/**
 * Builds the post-quiz performance summary card with per-topic breakdown & missed-question retry.
 * @param {'tr'|'en'} uiLang
 * @param {object} interview
 * @param {string[]} order
 * @param {Map<string, object>} questionMap
 * @param {{answered: number, correct: number, wrong: number}} score
 * @param {string[]} allQuestionIds
 * @returns {HTMLElement}
 */
function buildInterviewQuizSummary(uiLang, interview, order, questionMap, score, allQuestionIds) {
  const total = order.length;
  const pct = total > 0 ? Math.round((score.correct / total) * 100) : 0;

  const summary = el('section', { className: 'workspace-panel quiz-summary-card' });
  summary.append(
    el('h2', { className: 'info-card-title', text: t(uiLang, 'quizSummaryTitle') }),
    el('p', {
      className: 'quiz-summary-accuracy',
      text: t(uiLang, 'quizSummaryAccuracy', { pct, correct: score.correct, total })
    })
  );

  // Per-topic breakdown
  const topicTotals = new Map();
  for (const qId of order) {
    const q = questionMap.get(qId);
    if (!q) continue;
    if (!topicTotals.has(q.topic)) {
      topicTotals.set(q.topic, { total: 0, correct: 0 });
    }
    const bucket = topicTotals.get(q.topic);
    bucket.total += 1;
    if (interview.answers?.[qId]?.isCorrect) {
      bucket.correct += 1;
    }
  }

  const breakdownBox = el('div', { className: 'topic-breakdown-list' });
  breakdownBox.appendChild(
    el('h3', { className: 'info-block-title', text: t(uiLang, 'quizTopicBreakdown') })
  );
  for (const [topicId, stats] of topicTotals.entries()) {
    const row = el('div', { className: 'topic-breakdown-row' });
    row.append(
      el('span', { className: 'topic-breakdown-name', text: getInterviewTopicLabel(topicId, uiLang) }),
      el('span', {
        className: 'topic-breakdown-score',
        text: `${stats.correct} / ${stats.total}`
      })
    );
    breakdownBox.appendChild(row);
  }
  summary.appendChild(breakdownBox);

  const actions = el('div', { className: 'quiz-summary-actions' });
  if (score.wrong > 0) {
    const retryBtn = el('button', {
      className: 'primary-btn',
      text: t(uiLang, 'quizRetryMissedBtn', { count: score.wrong }),
      attrs: { type: 'button', id: 'quiz-retry-missed-btn' }
    });
    retryBtn.addEventListener('click', () => store.retryMissedInterviewQuiz());
    actions.appendChild(retryBtn);
  }

  const newBtn = el('button', {
    className: score.wrong > 0 ? 'secondary-btn' : 'primary-btn',
    text: t(uiLang, 'quizNewShuffledBtn'),
    attrs: { type: 'button', id: 'quiz-summary-new-btn' }
  });
  newBtn.addEventListener('click', () => store.startNewInterviewQuiz(allQuestionIds));
  actions.appendChild(newBtn);

  summary.appendChild(actions);
  return summary;
}

/**
 * Builds the Most-Asked International Interview Algorithms reference guide section.
 * @param {'tr'|'en'} uiLang
 * @param {string} activeFilter
 * @returns {HTMLElement}
 */
function buildInterviewGuideSection(uiLang, activeFilter) {
  const wrap = el('section', { className: 'guide-section' });
  const guideItems = interviewDataset.guide || [];

  // Topic filter pills
  const filterRow = el('div', { className: 'guide-filter-row' });
  const allPill = el('button', {
    className: `guide-filter-pill${activeFilter === 'all' ? ' active' : ''}`,
    text: t(uiLang, 'guideFilterAll', { count: guideItems.length }),
    attrs: { type: 'button', 'data-guide-filter': 'all' }
  });
  allPill.addEventListener('click', () => store.setInterviewGuideFilter('all'));
  filterRow.appendChild(allPill);

  for (const topic of interviewDataset.topics || []) {
    const pill = el('button', {
      className: `guide-filter-pill${activeFilter === topic.id ? ' active' : ''}`,
      text: topic.i18n[uiLang],
      attrs: { type: 'button', 'data-guide-filter': topic.id }
    });
    pill.addEventListener('click', () => store.setInterviewGuideFilter(topic.id));
    filterRow.appendChild(pill);
  }
  wrap.appendChild(filterRow);

  const visibleItems =
    activeFilter === 'all'
      ? guideItems
      : guideItems.filter((item) => item.topic === activeFilter);

  const grid = el('div', { className: 'guide-grid' });
  for (const item of visibleItems) {
    const loc = item.i18n[uiLang];
    const card = el('article', {
      className: 'guide-card',
      attrs: { 'data-guide-id': item.id }
    });

    const head = el('div', { className: 'guide-card-head' });
    head.append(
      el('h3', { className: 'guide-card-title', text: loc.name }),
      el('span', {
        className: `freq-badge freq-${item.frequency}`,
        text: t(
          uiLang,
          item.frequency === 'very-high' ? 'guideFreqVeryHigh' : 'guideFreqHigh'
        )
      })
    );

    const pills = el('div', { className: 'guide-meta-pills' });
    pills.append(
      el('span', { className: 'badge badge-topic', text: getInterviewTopicLabel(item.topic, uiLang) }),
      el('span', { className: 'badge badge-mono', text: `Time: ${item.time}` }),
      el('span', { className: 'badge badge-mono', text: `Space: ${item.space}` })
    );

    const sigBlock = el('div', { className: 'guide-detail-block' });
    sigBlock.append(
      el('span', { className: 'guide-detail-label', text: t(uiLang, 'guideSignalsLabel') }),
      el('p', { className: 'guide-detail-text', text: loc.signals })
    );

    const propBlock = el('div', { className: 'guide-detail-block' });
    propBlock.append(
      el('span', { className: 'guide-detail-label', text: t(uiLang, 'guidePropertiesLabel') }),
      el('p', { className: 'guide-detail-text', text: loc.properties })
    );

    const pitfallBlock = el('div', { className: 'guide-pitfall-block' });
    pitfallBlock.append(
      el('span', { className: 'guide-detail-label', text: t(uiLang, 'guidePitfallLabel') }),
      el('p', { className: 'guide-detail-text', text: loc.pitfall })
    );

    card.append(head, pills, sigBlock, propBlock, pitfallBlock);

    if (item.algoRef && item.algoRef.conceptId && item.algoRef.algoId) {
      const practiceBtn = el('button', {
        className: 'secondary-btn guide-practice-btn',
        text: t(uiLang, 'guidePracticeBtn'),
        attrs: { type: 'button' }
      });
      practiceBtn.addEventListener('click', async () => {
        try {
          const data = await loadConceptData(item.algoRef.conceptId);
          activeDataset = data;
          const idx = data.algorithms.findIndex((a) => a.id === item.algoRef.algoId);
          store.openView('study', {
            conceptId: item.algoRef.conceptId,
            cardIndex: idx >= 0 ? idx : 0,
            mode: 'flashcard'
          });
        } catch {
          store.openView('study', {
            conceptId: item.algoRef.conceptId,
            cardIndex: 0,
            mode: 'flashcard'
          });
        }
      });
      card.appendChild(practiceBtn);
    }

    grid.appendChild(card);
  }

  wrap.appendChild(grid);
  return wrap;
}

/**
 * Lazy-loads Language Guides + Advanced Concepts datasets in parallel and renders the view.
 * @param {HTMLElement} container
 */
async function ensureAdvancedDataAndRender(container) {
  liveStudyRefs = null;
  liveMenuRefs = null;

  if (languageGuidesDataset && advancedConceptsDataset) {
    renderAdvancedView(container);
    return;
  }

  const state = store.getState();
  container.replaceChildren(
    el('div', { className: 'workspace-panel', text: t(state.uiLang, 'loadingAdvanced') })
  );

  const myToken = ++advancedLoadToken;
  try {
    const [guidesData, advData] = await Promise.all([
      loadLanguageGuidesData(),
      loadAdvancedConceptsData()
    ]);
    if (myToken !== advancedLoadToken) return;
    languageGuidesDataset = guidesData;
    advancedConceptsDataset = advData;
    renderAdvancedView(container);
  } catch (err) {
    if (myToken !== advancedLoadToken) return;
    container.replaceChildren(
      el('div', {
        className: 'workspace-panel',
        text: `${t(state.uiLang, 'loadError')} (${err.message})`
      })
    );
  }
}

/**
 * Resolves a localized category name for the Advanced Topics browser.
 * @param {string} categoryId
 * @param {'tr'|'en'} uiLang
 * @returns {string}
 */
function getAdvancedCategoryLabel(categoryId, uiLang) {
  const cat = advancedConceptsDataset?.categories?.find((c) => c.id === categoryId);
  return cat?.i18n?.[uiLang] || categoryId;
}

/**
 * Renders the Language-Specific Guides & Advanced Programming Concepts view.
 * @param {HTMLElement} container
 */
function renderAdvancedView(container) {
  if (!languageGuidesDataset || !advancedConceptsDataset) return;

  const state = store.getState();
  const { uiLang, advanced } = state;

  container.replaceChildren();
  const shell = el('div', { className: 'interview-shell advanced-shell' });

  const header = el('section', { className: 'interview-header' });
  const headerCopy = el('div', { className: 'interview-header-copy' });
  headerCopy.append(
    el('span', { className: 'hero-badge', text: t(uiLang, 'advHeroBadge') }),
    el('h1', { className: 'interview-title', text: t(uiLang, 'advHeroTitle') })
  );

  const tabs = el('div', { className: 'interview-tabs', attrs: { role: 'tablist' } });
  const langGuideTab = el('button', {
    className: `interview-tab-btn${advanced.subTab === 'lang-guide' ? ' active' : ''}`,
    text: t(uiLang, 'advTabLangGuide'),
    attrs: {
      type: 'button',
      id: 'adv-tab-lang-guide',
      role: 'tab',
      'aria-selected': String(advanced.subTab === 'lang-guide')
    }
  });
  langGuideTab.addEventListener('click', () => store.setAdvancedSubTab('lang-guide'));

  const advTopicsTab = el('button', {
    className: `interview-tab-btn${advanced.subTab === 'advanced-topics' ? ' active' : ''}`,
    text: t(uiLang, 'advTabAdvancedTopics'),
    attrs: {
      type: 'button',
      id: 'adv-tab-topics',
      role: 'tab',
      'aria-selected': String(advanced.subTab === 'advanced-topics')
    }
  });
  advTopicsTab.addEventListener('click', () => store.setAdvancedSubTab('advanced-topics'));

  tabs.append(langGuideTab, advTopicsTab);
  header.append(headerCopy, tabs);
  shell.appendChild(header);

  if (advanced.subTab === 'advanced-topics') {
    shell.appendChild(buildAdvancedTopicsSection(uiLang, advanced));
  } else {
    shell.appendChild(buildLanguageGuideSection(uiLang, advanced.lang));
  }

  container.appendChild(shell);
}

/**
 * Builds the Per-Language Deep-Dive section showing architecture specs + idiomatic feature cards.
 * @param {'tr'|'en'} uiLang
 * @param {'c'|'cpp'|'java'|'python'|'javascript'} activeLang
 * @returns {HTMLElement}
 */
function buildLanguageGuideSection(uiLang, activeLang) {
  const wrap = el('section', { className: 'lang-guide-section' });
  const chosenLang = languageGuidesDataset.languages?.[activeLang] ? activeLang : 'c';
  const langData = languageGuidesDataset.languages[chosenLang];
  const langDisplayName = UI_STRINGS[uiLang].langNames[chosenLang];

  // Language switcher row
  const langRow = el('div', { className: 'guide-filter-row' });
  for (const pl of SUPPORTED_PROG_LANGS) {
    const btn = el('button', {
      className: `guide-filter-pill${chosenLang === pl ? ' active' : ''}`,
      text: UI_STRINGS[uiLang].langNames[pl],
      attrs: { type: 'button', 'data-guide-lang': pl }
    });
    btn.addEventListener('click', () => store.setAdvancedLang(pl));
    langRow.appendChild(btn);
  }
  wrap.appendChild(langRow);

  // Runtime & Memory Overview card
  const overviewCard = el('div', { className: 'workspace-panel lang-overview-card' });
  const overviewTop = el('div', { className: 'lang-overview-top' });
  const overviewTitle = el('h2', {
    className: 'info-card-title',
    text: `${langDisplayName} — ${t(uiLang, 'advTabLangGuide')}`
  });
  const jumpTopicsBtn = el('button', {
    className: 'secondary-btn',
    text: t(uiLang, 'advJumpTopicsForLang', { lang: langDisplayName }),
    attrs: { type: 'button', id: 'lang-guide-jump-advanced-btn' }
  });
  jumpTopicsBtn.addEventListener('click', () => {
    store.openAdvanced('advanced-topics', chosenLang, { filterTopicsByLang: true });
  });
  overviewTop.append(overviewTitle, jumpTopicsBtn);

  const summaryP = el('p', {
    className: 'info-summary',
    text: langData.runtimeSummary[uiLang]
  });

  const specsGrid = el('div', { className: 'lang-specs-grid' });
  const specDefs = [
    { key: 'memoryModel', labelKey: 'advSpecMemory' },
    { key: 'concurrencyModel', labelKey: 'advSpecConcurrency' },
    { key: 'typingModel', labelKey: 'advSpecTyping' },
    { key: 'compilationModel', labelKey: 'advSpecCompilation' }
  ];
  for (const sp of specDefs) {
    const item = el('div', { className: 'lang-spec-item' });
    item.append(
      el('span', { className: 'guide-detail-label', text: t(uiLang, sp.labelKey) }),
      el('p', { className: 'guide-detail-text', text: langData.specs[sp.key][uiLang] })
    );
    specsGrid.appendChild(item);
  }

  overviewCard.append(overviewTop, summaryP, specsGrid);
  wrap.appendChild(overviewCard);

  // Feature cards
  const featuresGrid = el('div', { className: 'lang-features-grid' });
  for (const feat of langData.features || []) {
    const loc = feat.i18n[uiLang];
    const card = el('article', {
      className: 'lang-feature-card',
      attrs: { 'data-feature-id': feat.id }
    });

    const head = el('div', { className: 'guide-card-head' });
    head.append(
      el('h3', { className: 'guide-card-title', text: loc.title }),
      el('span', { className: 'badge badge-topic', text: loc.badge })
    );

    const summary = el('p', { className: 'guide-detail-text', text: loc.summary });
    const codeWin = buildReadOnlyCodeWindow(feat.code, chosenLang, loc.badge);

    const pointsBlock = el('div', { className: 'guide-detail-block' });
    pointsBlock.appendChild(
      el('span', { className: 'guide-detail-label', text: t(uiLang, 'advKeyPointsTitle') })
    );
    const ul = el('ul', { className: 'lang-feature-points' });
    for (const pt of loc.keyPoints || []) {
      ul.appendChild(el('li', { text: pt }));
    }
    pointsBlock.appendChild(ul);

    const pitfallBlock = el('div', { className: 'guide-pitfall-block' });
    pitfallBlock.append(
      el('span', { className: 'guide-detail-label', text: t(uiLang, 'advPitfallTitle') }),
      el('p', { className: 'guide-detail-text', text: loc.pitfall })
    );

    card.append(head, summary, codeWin.root, pointsBlock, pitfallBlock);
    featuresGrid.appendChild(card);
  }

  wrap.appendChild(featuresGrid);
  return wrap;
}

/**
 * Builds the Advanced Programming & Systems Concepts browser or active topic deep-dive reader.
 * @param {'tr'|'en'} uiLang
 * @param {object} advancedState
 * @returns {HTMLElement}
 */
function buildAdvancedTopicsSection(uiLang, advancedState) {
  const wrap = el('section', { className: 'adv-topics-section' });
  const allTopics = advancedConceptsDataset.topics || [];

  if (advancedState.selectedTopicId) {
    const activeTopic = allTopics.find((tp) => tp.id === advancedState.selectedTopicId);
    if (activeTopic) {
      return buildAdvancedTopicReader(uiLang, activeTopic, advancedState.activeStepIdx || 0);
    }
  }

  // Language filter pills
  const filterGroup = el('div', { className: 'adv-filter-group' });
  const langFilterRow = el('div', { className: 'guide-filter-row' });
  const allLangBtn = el('button', {
    className: `guide-filter-pill${advancedState.topicLangFilter === 'all' ? ' active' : ''}`,
    text: t(uiLang, 'advFilterAllLangs', { count: allTopics.length }),
    attrs: { type: 'button', 'data-adv-lang-filter': 'all' }
  });
  allLangBtn.addEventListener('click', () => store.setAdvancedTopicLangFilter('all'));
  langFilterRow.appendChild(allLangBtn);

  for (const pl of SUPPORTED_PROG_LANGS) {
    const pill = el('button', {
      className: `guide-filter-pill${advancedState.topicLangFilter === pl ? ' active' : ''}`,
      text: UI_STRINGS[uiLang].langNames[pl],
      attrs: { type: 'button', 'data-adv-lang-filter': pl }
    });
    pill.addEventListener('click', () => store.setAdvancedTopicLangFilter(pl));
    langFilterRow.appendChild(pill);
  }

  // Category filter pills
  const catFilterRow = el('div', { className: 'guide-filter-row' });
  const allCatBtn = el('button', {
    className: `guide-filter-pill${advancedState.categoryFilter === 'all' ? ' active' : ''}`,
    text: t(uiLang, 'advFilterAllCats'),
    attrs: { type: 'button', 'data-adv-cat-filter': 'all' }
  });
  allCatBtn.addEventListener('click', () => store.setAdvancedCategoryFilter('all'));
  catFilterRow.appendChild(allCatBtn);

  for (const cat of advancedConceptsDataset.categories || []) {
    const pill = el('button', {
      className: `guide-filter-pill${advancedState.categoryFilter === cat.id ? ' active' : ''}`,
      text: cat.i18n[uiLang],
      attrs: { type: 'button', 'data-adv-cat-filter': cat.id }
    });
    pill.addEventListener('click', () => store.setAdvancedCategoryFilter(cat.id));
    catFilterRow.appendChild(pill);
  }

  filterGroup.append(langFilterRow, catFilterRow);
  wrap.appendChild(filterGroup);

  const visibleTopics = allTopics.filter((tp) => {
    const langOk =
      advancedState.topicLangFilter === 'all' || tp.lang === advancedState.topicLangFilter;
    const catOk =
      advancedState.categoryFilter === 'all' || tp.category === advancedState.categoryFilter;
    return langOk && catOk;
  });

  const grid = el('div', { className: 'adv-topic-grid' });
  for (const topic of visibleTopics) {
    const loc = topic.i18n[uiLang];
    const card = el('article', {
      className: 'adv-topic-card',
      attrs: { 'data-adv-topic-id': topic.id }
    });

    const badges = el('div', { className: 'guide-meta-pills' });
    const levelKey =
      topic.level === 'expert'
        ? 'advLevelExpert'
        : topic.level === 'intermediate'
          ? 'advLevelIntermediate'
          : 'advLevelAdvanced';
    badges.append(
      el('span', {
        className: 'badge badge-mono',
        text: UI_STRINGS[uiLang].langNames[topic.lang] || topic.lang.toUpperCase()
      }),
      el('span', {
        className: 'badge badge-topic',
        text: getAdvancedCategoryLabel(topic.category, uiLang)
      }),
      el('span', {
        className: `badge level-badge level-${topic.level}`,
        text: t(uiLang, levelKey)
      })
    );

    const title = el('h3', { className: 'guide-card-title', text: loc.title });
    const subtitle = el('p', { className: 'adv-topic-subtitle', text: loc.subtitle });
    const summary = el('p', { className: 'guide-detail-text', text: loc.whyItMatters });

    const openBtn = el('button', {
      className: 'primary-btn guide-practice-btn',
      text: t(uiLang, 'advOpenModuleBtn'),
      attrs: { type: 'button', 'data-open-topic': topic.id }
    });
    openBtn.addEventListener('click', () => store.selectAdvancedTopic(topic.id));

    card.append(badges, title, subtitle, summary, openBtn);
    grid.appendChild(card);
  }

  wrap.appendChild(grid);
  return wrap;
}

/**
 * Renders the full interactive Deep-Dive Reader for a chosen Advanced Topic, complete
 * with translucent line spotlights and click-to-jump walkthrough steps.
 * @param {'tr'|'en'} uiLang
 * @param {object} topic
 * @param {number} stepIdx
 * @returns {HTMLElement}
 */
function buildAdvancedTopicReader(uiLang, topic, stepIdx) {
  const loc = topic.i18n[uiLang];
  const stepLines = topic.stepLines || [];
  const totalSteps = Math.min(stepLines.length, loc.steps.length);
  const boundedStep =
    totalSteps > 0 ? Math.max(0, Math.min(totalSteps - 1, stepIdx)) : 0;

  const reader = el('article', {
    className: 'workspace-panel adv-reader-card',
    attrs: { 'data-open-topic-id': topic.id }
  });

  const topRow = el('div', { className: 'adv-reader-top' });
  const backBtn = el('button', {
    className: 'secondary-btn',
    text: t(uiLang, 'advBackToTopicsBtn'),
    attrs: { type: 'button', id: 'adv-back-topics-btn' }
  });
  backBtn.addEventListener('click', () => store.selectAdvancedTopic(null));

  const badges = el('div', { className: 'guide-meta-pills' });
  const levelKey =
    topic.level === 'expert'
      ? 'advLevelExpert'
      : topic.level === 'intermediate'
        ? 'advLevelIntermediate'
        : 'advLevelAdvanced';
  badges.append(
    el('span', {
      className: 'badge badge-mono',
      text: UI_STRINGS[uiLang].langNames[topic.lang] || topic.lang.toUpperCase()
    }),
    el('span', {
      className: 'badge badge-topic',
      text: getAdvancedCategoryLabel(topic.category, uiLang)
    }),
    el('span', {
      className: `badge level-badge level-${topic.level}`,
      text: t(uiLang, levelKey)
    })
  );
  topRow.append(backBtn, badges);

  const title = el('h2', { className: 'info-card-title', text: loc.title });
  const subtitle = el('p', { className: 'adv-topic-subtitle', text: loc.subtitle });

  const twoColIntro = el('div', { className: 'adv-reader-two-col' });
  const whyBox = el('div', { className: 'lang-spec-item' });
  whyBox.append(
    el('span', { className: 'guide-detail-label', text: t(uiLang, 'advWhyItMattersTitle') }),
    el('p', { className: 'guide-detail-text', text: loc.whyItMatters })
  );
  const mentalBox = el('div', { className: 'lang-spec-item' });
  mentalBox.append(
    el('span', { className: 'guide-detail-label', text: t(uiLang, 'advMentalModelTitle') }),
    el('p', { className: 'guide-detail-text', text: loc.mentalModel })
  );
  twoColIntro.append(whyBox, mentalBox);

  // Interactive Code Spotlight Walkthrough
  const walkthroughSection = el('div', { className: 'adv-walkthrough-block' });
  const walkHeader = el('div', { className: 'walkthrough-header' });
  walkHeader.appendChild(
    el('h3', { className: 'info-block-title', text: t(uiLang, 'advCodeWalkthroughTitle') })
  );

  if (totalSteps > 0) {
    const controls = el('div', { className: 'walkthrough-controls' });
    const prevStepBtn = el('button', {
      className: 'step-nav-btn',
      text: t(uiLang, 'prevStepBtn'),
      attrs: { type: 'button' }
    });
    prevStepBtn.disabled = boundedStep === 0;
    prevStepBtn.addEventListener('click', () => store.setAdvancedStepIdx(boundedStep - 1));

    const counter = el('span', {
      className: 'step-counter-pill',
      text: t(uiLang, 'stepCounter', { current: boundedStep + 1, total: totalSteps })
    });

    const nextStepBtn = el('button', {
      className: 'step-nav-btn',
      text: t(uiLang, 'nextStepBtn'),
      attrs: { type: 'button' }
    });
    nextStepBtn.disabled = boundedStep >= totalSteps - 1;
    nextStepBtn.addEventListener('click', () => store.setAdvancedStepIdx(boundedStep + 1));

    controls.append(prevStepBtn, counter, nextStepBtn);
    walkHeader.appendChild(controls);
  }

  const walkGrid = el('div', { className: 'adv-walkthrough-grid' });
  const codeWin = buildReadOnlyCodeWindow(topic.code, topic.lang, loc.title);

  // Apply translucent spotlight to the active step's lines & let clicking lines jump steps
  const activeRange = stepLines[boundedStep] || null;
  codeWin.lineRows.forEach((row, idx) => {
    const lineNum = idx + 1;
    if (activeRange && lineNum >= activeRange[0] && lineNum <= activeRange[1]) {
      row.classList.add('line-spotlight');
    }
    const matchingStep = stepLines.findIndex(
      (r) => Array.isArray(r) && lineNum >= r[0] && lineNum <= r[1]
    );
    if (matchingStep >= 0) {
      row.classList.add('line-clickable');
      row.addEventListener('click', () => store.setAdvancedStepIdx(matchingStep));
    }
  });

  const stepsList = el('div', { className: 'walkthrough-list' });
  for (let i = 0; i < totalSteps; i += 1) {
    const range = stepLines[i];
    const stepCard = el('button', {
      className: `walkthrough-step${i === boundedStep ? ' is-active' : ''}`,
      attrs: { type: 'button', 'data-adv-step': String(i) }
    });
    const meta = el('div', { className: 'walkthrough-step-meta' });
    meta.append(
      el('span', { className: 'step-badge', text: t(uiLang, 'stepBadge', { num: i + 1 }) }),
      el('span', {
        className: 'step-line-pill',
        text:
          range[0] === range[1]
            ? t(uiLang, 'lineSingle', { line: range[0] })
            : t(uiLang, 'lineRange', { start: range[0], end: range[1] })
      })
    );
    const glassBox = buildStepGlassCodeBox(codeWin.rawLines, range, topic.lang);
    const desc = el('p', { className: 'walkthrough-step-desc', text: loc.steps[i] });
    stepCard.append(meta, glassBox, desc);
    stepCard.addEventListener('click', () => store.setAdvancedStepIdx(i));
    stepsList.appendChild(stepCard);
  }

  walkGrid.append(codeWin.root, stepsList);
  walkthroughSection.append(walkHeader, walkGrid);

  // Bottom Pitfalls & When To Use
  const bottomGrid = el('div', { className: 'adv-reader-two-col' });
  const pitfallsCard = el('div', { className: 'guide-pitfall-block adv-pitfalls-card' });
  pitfallsCard.appendChild(
    el('span', { className: 'guide-detail-label', text: t(uiLang, 'advPitfallsTitle') })
  );
  const pitUl = el('ul', { className: 'lang-feature-points' });
  for (const p of loc.pitfalls || []) {
    pitUl.appendChild(el('li', { text: p }));
  }
  pitfallsCard.appendChild(pitUl);

  const whenCard = el('div', { className: 'feedback-card feedback-correct adv-when-card' });
  whenCard.append(
    el('div', { className: 'feedback-title', text: t(uiLang, 'advWhenToUseTitle') }),
    el('p', { className: 'feedback-body', text: loc.whenToUse })
  );
  bottomGrid.append(pitfallsCard, whenCard);

  reader.append(topRow, title, subtitle, twoColIntro, walkthroughSection, bottomGrid);
  return reader;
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
  document.getElementById('top-interview-btn')?.addEventListener('click', () => {
    store.openInterview('quiz');
  });
  document.getElementById('top-advanced-btn')?.addEventListener('click', () => {
    store.openAdvanced('lang-guide', store.getState().primaryProgLang);
  });
  document.getElementById('btn-lang-tr').addEventListener('click', () => {
    store.setUiLang('tr');
  });
  document.getElementById('btn-lang-en').addEventListener('click', () => {
    store.setUiLang('en');
  });
  document.getElementById('btn-theme-light')?.addEventListener('click', () => {
    store.setTheme('light');
  });
  document.getElementById('btn-theme-dark')?.addEventListener('click', () => {
    store.setTheme('dark');
  });

  store.subscribe((state, reason) => {
    syncTopbar();

    if (reason === 'theme') {
      return;
    }

    if (state.view === 'menu') {
      if (liveMenuRefs) {
        syncMenuInPlace();
      } else {
        renderMenuView(mainContainer);
      }
      return;
    }

    if (state.view === 'interview') {
      ensureInterviewDataAndRender(mainContainer);
      return;
    }

    if (state.view === 'advanced') {
      ensureAdvancedDataAndRender(mainContainer);
      return;
    }

    liveMenuRefs = null;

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
  } else if (store.getState().view === 'interview') {
    ensureInterviewDataAndRender(mainContainer);
  } else if (store.getState().view === 'advanced') {
    ensureAdvancedDataAndRender(mainContainer);
  } else {
    ensureDatasetAndRenderStudy(mainContainer);
  }
}

bootstrap();
