/**
 * Independent Application & Progress State Store (sessionStorage-backed).
 *
 * Mandatory Architectural Guarantees:
 * 1. Blank progress (user typed code & hint stage `0: closed | 1: textual hint | 2: auto-filled`)
 *    is keyed strictly by `${algorithmId}::${progLang}::${blankId}` — completely independent of `uiLang`.
 * 2. Switching `uiLang` (`tr` <-> `en`) NEVER resets or touches user inputs, hint stages, or card flip states.
 * 3. `primaryProgLang` (selected in the Main Menu) and `activeCardProgLang` (temporary in-card language override)
 *    are stored separately. Navigating to next/previous card or selecting another card automatically resets
 *    `activeCardProgLang = primaryProgLang`.
 */

const STORAGE_KEY = 'codereader_flashcards_state_v1';
const THEME_STORAGE_KEY = 'codereader_theme_v1';

export const SUPPORTED_UI_LANGS = ['tr', 'en'];
export const SUPPORTED_THEMES = ['light', 'dark'];
export const SUPPORTED_PROG_LANGS = ['c', 'cpp', 'java', 'python', 'javascript'];
export const SUPPORTED_MODES = ['flashcard', 'coding'];
export const SUPPORTED_VIEWS = ['menu', 'study', 'interview', 'advanced'];

/**
 * Returns a Fisher-Yates shuffled shallow copy of the given array.
 * @template T
 * @param {T[]} items
 * @returns {T[]}
 */
export function shuffleArray(items) {
  const arr = Array.isArray(items) ? [...items] : [];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Builds the composite key for a specific blank input & hint stage.
 * Notice `uiLang` is intentionally excluded.
 *
 * @param {string} algoId
 * @param {'c'|'java'|'python'} progLang
 * @param {string} blankId
 * @returns {string}
 */
export function makeBlankKey(algoId, progLang, blankId) {
  return `${algoId}::${progLang}::${blankId}`;
}

/**
 * Creates a state store instance (accepts custom storage for Node unit tests).
 * @param {Storage | null} [storage]
 */
export function createStore(storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  let initialTheme = 'light';
  if (typeof localStorage !== 'undefined') {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (SUPPORTED_THEMES.includes(savedTheme)) initialTheme = savedTheme;
    } catch {
      // Ignore storage errors
    }
  }

  const defaultInterviewState = {
    subTab: 'quiz', // 'quiz' | 'guide'
    guideFilter: 'all',
    order: [],
    currentIdx: 0,
    completed: false,
    answers: {},
    inspectedOption: null
  };

  const defaultState = {
    uiLang: 'tr',
    theme: initialTheme, // 'light' | 'dark'
    view: 'menu', // 'menu' | 'study' | 'interview'
    mode: 'flashcard', // 'flashcard' | 'coding'
    primaryProgLang: 'c', // 'c' | 'java' | 'python'
    activeCardProgLang: 'c', // temporary per-card override
    conceptId: 'sorting',
    cardIndex: 0,
    // Keyed by algoId -> boolean (whether flashcard info card is revealed)
    revealedCards: {},
    // Keyed by `${algoId}::${progLang}::${blankId}` -> { value: string, hintStage: 0 | 1 | 2 }
    blanks: {},
    // Interview Prep & randomized mixed-topic quiz state (uiLang-independent)
    interview: { ...defaultInterviewState },
    // Per-language feature guides & Advanced programming topics state (uiLang-independent)
    advanced: {
      subTab: 'lang-guide', // 'lang-guide' | 'advanced-topics'
      lang: 'c',
      topicLangFilter: 'all',
      categoryFilter: 'all',
      selectedTopicId: null,
      activeStepIdx: 0
    }
  };

  let state = { ...defaultState };

  if (storage) {
    try {
      const saved = storage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const parsedInterview =
            parsed.interview && typeof parsed.interview === 'object' ? parsed.interview : {};
          const parsedAdvanced =
            parsed.advanced && typeof parsed.advanced === 'object' ? parsed.advanced : {};
          state = {
            ...defaultState,
            ...parsed,
            view: SUPPORTED_VIEWS.includes(parsed.view) ? parsed.view : defaultState.view,
            revealedCards: { ...(parsed.revealedCards || {}) },
            blanks: { ...(parsed.blanks || {}) },
            interview: {
              ...defaultInterviewState,
              ...parsedInterview,
              order: Array.isArray(parsedInterview.order) ? [...parsedInterview.order] : [],
              answers: { ...(parsedInterview.answers || {}) }
            },
            advanced: {
              ...defaultState.advanced,
              ...parsedAdvanced,
              lang: SUPPORTED_PROG_LANGS.includes(parsedAdvanced.lang)
                ? parsedAdvanced.lang
                : SUPPORTED_PROG_LANGS.includes(parsed.primaryProgLang)
                  ? parsed.primaryProgLang
                  : defaultState.advanced.lang
            }
          };
        }
      }
    } catch {
      // Ignore malformed sessionStorage payloads
    }
  }

  const listeners = new Set();

  function persist() {
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Quota or disabled storage fallback
    }
  }

  function emit(reason) {
    persist();
    for (const fn of listeners) {
      fn(state, reason);
    }
  }

  return {
    getState() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /**
     * Switches UI language ('tr' | 'en') without resetting any blank inputs, hint stages,
     * active card, or temporary programming language.
     * @param {'tr'|'en'} lang
     */
    setUiLang(lang) {
      if (!SUPPORTED_UI_LANGS.includes(lang) || state.uiLang === lang) return;
      state = { ...state, uiLang: lang };
      emit('uiLang');
    },

    toggleUiLang() {
      const next = state.uiLang === 'tr' ? 'en' : 'tr';
      this.setUiLang(next);
    },

    /**
     * Switches visual theme ('light' | 'dark') without resetting any user inputs or view state.
     * @param {'light'|'dark'} theme
     */
    setTheme(theme) {
      if (!SUPPORTED_THEMES.includes(theme) || state.theme === theme) return;
      state = { ...state, theme };
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(THEME_STORAGE_KEY, theme);
        } catch {
          // Ignore storage errors
        }
      }
      emit('theme');
    },

    /**
     * Sets the primary programming language from the Main Menu and syncs `activeCardProgLang`.
     * @param {'c'|'java'|'python'} progLang
     */
    setPrimaryProgLang(progLang) {
      if (!SUPPORTED_PROG_LANGS.includes(progLang)) return;
      state = {
        ...state,
        primaryProgLang: progLang,
        activeCardProgLang: progLang,
        advanced: {
          ...state.advanced,
          lang: progLang
        }
      };
      emit('primaryProgLang');
    },

    /**
     * Sets the temporary in-card programming language override (`C` / `Java` / `Python`).
     * Does NOT mutate `primaryProgLang`.
     * @param {'c'|'java'|'python'} progLang
     */
    setActiveCardProgLang(progLang) {
      if (!SUPPORTED_PROG_LANGS.includes(progLang) || state.activeCardProgLang === progLang) return;
      state = {
        ...state,
        activeCardProgLang: progLang
      };
      emit('activeCardProgLang');
    },

    /**
     * Selects the study mode ('flashcard' | 'coding').
     * @param {'flashcard'|'coding'} mode
     */
    setMode(mode) {
      if (!SUPPORTED_MODES.includes(mode) || state.mode === mode) return;
      state = { ...state, mode };
      emit('mode');
    },

    /**
     * Selects a concept deck and resets card index to 0 + resets temporary language to primary.
     * @param {string} conceptId
     */
    setConcept(conceptId) {
      state = {
        ...state,
        conceptId,
        cardIndex: 0,
        activeCardProgLang: state.primaryProgLang
      };
      emit('concept');
    },

    /**
     * Navigates between 'menu' and 'study' views.
     * Entering 'study' from menu ensures `activeCardProgLang` starts at `primaryProgLang`.
     * @param {'menu'|'study'} view
     * @param {{conceptId?: string, cardIndex?: number, mode?: 'flashcard'|'coding'}} [opts]
     */
    openView(view, opts = {}) {
      const nextMode = opts.mode && SUPPORTED_MODES.includes(opts.mode) ? opts.mode : state.mode;
      const nextConcept = opts.conceptId ?? state.conceptId;
      const nextIndex = typeof opts.cardIndex === 'number' ? opts.cardIndex : state.cardIndex;
      state = {
        ...state,
        view,
        mode: nextMode,
        conceptId: nextConcept,
        cardIndex: nextIndex,
        activeCardProgLang: view === 'study' ? state.primaryProgLang : state.activeCardProgLang
      };
      emit('view');
    },

    /**
     * Moves to a specific card index within the current concept deck.
     * Mandatory requirement #3 & #7: resets `activeCardProgLang = primaryProgLang`.
     * @param {number} nextIndex
     * @param {number} totalCards
     */
    goToCard(nextIndex, totalCards) {
      if (totalCards <= 0) return;
      const bounded = ((nextIndex % totalCards) + totalCards) % totalCards;
      state = {
        ...state,
        cardIndex: bounded,
        activeCardProgLang: state.primaryProgLang
      };
      emit('cardNav');
    },

    /**
     * Toggles or sets whether a Flashcard's Info Card is revealed.
     * @param {string} algoId
     * @param {boolean} [forceValue]
     */
    toggleCardReveal(algoId, forceValue) {
      const current = Boolean(state.revealedCards[algoId]);
      const nextVal = typeof forceValue === 'boolean' ? forceValue : !current;
      state = {
        ...state,
        revealedCards: {
          ...state.revealedCards,
          [algoId]: nextVal
        }
      };
      emit('cardReveal');
    },

    /**
     * Reads stored entry for a blank `{ value: string, hintStage: 0 | 1 | 2 }`.
     * @param {string} algoId
     * @param {'c'|'java'|'python'} progLang
     * @param {string} blankId
     * @returns {{value: string, hintStage: 0|1|2}}
     */
    getBlankEntry(algoId, progLang, blankId) {
      const key = makeBlankKey(algoId, progLang, blankId);
      return state.blanks[key] || { value: '', hintStage: 0 };
    },

    /**
     * Updates user text for a specific blank without triggering full DOM re-mount.
     * Emits `'blankInput'` so listeners can perform lightweight surgical validation updates.
     * @param {string} algoId
     * @param {'c'|'java'|'python'} progLang
     * @param {string} blankId
     * @param {string} value
     */
    setBlankValue(algoId, progLang, blankId, value) {
      const key = makeBlankKey(algoId, progLang, blankId);
      const prev = state.blanks[key] || { value: '', hintStage: 0 };
      state = {
        ...state,
        blanks: {
          ...state.blanks,
          [key]: {
            ...prev,
            value: String(value ?? '')
          }
        }
      };
      emit('blankInput');
    },

    /**
     * Advances the 💡 help button stage for a specific blank:
     * - Click 1 (`0 -> 1`): Reveals the blank-specific written hint.
     * - Click 2 (`1 -> 2`): Auto-fills the blank with `canonicalAnswer` (`canonical[0]`) so user can continue.
     *
     * @param {string} algoId
     * @param {'c'|'java'|'python'} progLang
     * @param {string} blankId
     * @param {string} canonicalAnswer
     * @returns {{value: string, hintStage: 0|1|2}}
     */
    advanceBlankHint(algoId, progLang, blankId, canonicalAnswer) {
      const key = makeBlankKey(algoId, progLang, blankId);
      const prev = state.blanks[key] || { value: '', hintStage: 0 };

      let nextStage = prev.hintStage;
      let nextValue = prev.value;

      if (prev.hintStage === 0) {
        nextStage = 1;
      } else if (prev.hintStage === 1) {
        nextStage = 2;
        nextValue = canonicalAnswer;
      } else {
        // Already at stage 2; if user deleted the answer and clicked again, restore canonicalAnswer
        nextStage = 2;
        nextValue = canonicalAnswer;
      }

      const updated = { value: nextValue, hintStage: nextStage };
      state = {
        ...state,
        blanks: {
          ...state.blanks,
          [key]: updated
        }
      };
      emit('blankHint');
      return updated;
    },

    /**
     * Resets blanks ONLY for a specific `(algoId, progLang)` pair when user clicks "Reset blanks".
     * @param {string} algoId
     * @param {'c'|'java'|'python'} progLang
     */
    resetAlgorithmBlanks(algoId, progLang) {
      const prefix = `${algoId}::${progLang}::`;
      const nextBlanks = {};
      for (const [k, v] of Object.entries(state.blanks)) {
        if (!k.startsWith(prefix)) {
          nextBlanks[k] = v;
        }
      }
      state = {
        ...state,
        blanks: nextBlanks
      };
      emit('blankReset');
    },

    /**
     * Opens the Interview Prep hub (`quiz` or `guide` sub-tab).
     * @param {'quiz'|'guide'} [subTab]
     */
    openInterview(subTab) {
      const nextSubTab = subTab === 'quiz' || subTab === 'guide' ? subTab : state.interview.subTab;
      state = {
        ...state,
        view: 'interview',
        interview: {
          ...state.interview,
          subTab: nextSubTab
        }
      };
      emit('view');
    },

    /**
     * Switches Interview Prep sub-tab ('quiz' | 'guide').
     * @param {'quiz'|'guide'} subTab
     */
    setInterviewSubTab(subTab) {
      if ((subTab !== 'quiz' && subTab !== 'guide') || state.interview.subTab === subTab) return;
      state = {
        ...state,
        interview: {
          ...state.interview,
          subTab
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Updates topic filter on the Interview Guide tab.
     * @param {string} topicId
     */
    setInterviewGuideFilter(topicId) {
      const next = topicId || 'all';
      if (state.interview.guideFilter === next) return;
      state = {
        ...state,
        interview: {
          ...state.interview,
          guideFilter: next
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Ensures `state.interview.order` has a valid shuffled list matching `questionIds`.
     * @param {string[]} questionIds
     */
    ensureInterviewQuizOrder(questionIds) {
      const validSet = new Set(questionIds);
      const curOrder = Array.isArray(state.interview.order) ? state.interview.order : [];
      const allValid =
        curOrder.length > 0 && curOrder.every((id) => validSet.has(id));
      if (allValid) return;

      const shuffled = shuffleArray(questionIds);
      state = {
        ...state,
        interview: {
          ...state.interview,
          order: shuffled,
          currentIdx: 0,
          completed: false,
          answers: {},
          inspectedOption: null
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Starts a freshly shuffled quiz over `questionIds`.
     * @param {string[]} questionIds
     */
    startNewInterviewQuiz(questionIds) {
      const shuffled = shuffleArray(questionIds);
      if (
        shuffled.length > 1 &&
        shuffled.length === state.interview.order.length &&
        shuffled.every((id, idx) => id === state.interview.order[idx])
      ) {
        [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
      }
      state = {
        ...state,
        interview: {
          ...state.interview,
          subTab: 'quiz',
          order: shuffled,
          currentIdx: 0,
          completed: false,
          answers: {},
          inspectedOption: null
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Re-runs only questions answered incorrectly on the first attempt in shuffled order.
     */
    retryMissedInterviewQuiz() {
      const missed = (state.interview.order || []).filter((qId) => {
        const ans = state.interview.answers?.[qId];
        return ans && !ans.isCorrect;
      });
      if (missed.length === 0) return;

      state = {
        ...state,
        interview: {
          ...state.interview,
          subTab: 'quiz',
          order: shuffleArray(missed),
          currentIdx: 0,
          completed: false,
          answers: {},
          inspectedOption: null
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Handles clicking an answer option. Records the first attempt for score integrity,
     * and allows clicking additional wrong options to inspect why each is incorrect.
     * @param {string} qId
     * @param {number} optIdx
     * @param {number} correctIndex
     */
    selectInterviewOption(qId, optIdx, correctIndex) {
      const prevAnswers = state.interview.answers || {};
      const existing = prevAnswers[qId];
      let nextEntry;
      if (!existing) {
        nextEntry = {
          firstSelectedIdx: optIdx,
          isCorrect: optIdx === correctIndex,
          clickedWrong: optIdx !== correctIndex ? [optIdx] : []
        };
      } else {
        const nextClickedWrong = [...(existing.clickedWrong || [])];
        if (optIdx !== correctIndex && !nextClickedWrong.includes(optIdx)) {
          nextClickedWrong.push(optIdx);
        }
        nextEntry = {
          ...existing,
          clickedWrong: nextClickedWrong
        };
      }

      state = {
        ...state,
        interview: {
          ...state.interview,
          answers: {
            ...prevAnswers,
            [qId]: nextEntry
          },
          inspectedOption: optIdx
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Navigates between quiz questions without clearing recorded answers.
     * @param {number} nextIdx
     */
    goToInterviewQuestion(nextIdx) {
      const total = state.interview.order.length;
      if (total <= 0) return;
      const bounded = Math.max(0, Math.min(total - 1, nextIdx));
      const targetId = state.interview.order[bounded];
      const existing = state.interview.answers?.[targetId];
      state = {
        ...state,
        interview: {
          ...state.interview,
          currentIdx: bounded,
          completed: false,
          inspectedOption: existing ? existing.firstSelectedIdx : null
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Marks the active quiz run as completed to show the summary breakdown.
     */
    finishInterviewQuiz() {
      state = {
        ...state,
        interview: {
          ...state.interview,
          completed: true
        }
      };
      emit('interviewUpdate');
    },

    /**
     * Opens the Language Deep-Dive & Advanced Programming view.
     * @param {'lang-guide'|'advanced-topics'} [subTab]
     * @param {'c'|'cpp'|'java'|'python'|'javascript'} [langOverride]
     * @param {{filterTopicsByLang?: boolean}} [opts]
     */
    openAdvanced(subTab, langOverride, opts = {}) {
      const nextSubTab =
        subTab === 'lang-guide' || subTab === 'advanced-topics'
          ? subTab
          : state.advanced.subTab;
      const nextLang = SUPPORTED_PROG_LANGS.includes(langOverride)
        ? langOverride
        : state.advanced.lang;
      const nextTopicLang =
        opts.filterTopicsByLang && SUPPORTED_PROG_LANGS.includes(nextLang)
          ? nextLang
          : state.advanced.topicLangFilter;
      state = {
        ...state,
        view: 'advanced',
        advanced: {
          ...state.advanced,
          subTab: nextSubTab,
          lang: nextLang,
          topicLangFilter: nextTopicLang
        }
      };
      emit('view');
    },

    /**
     * Switches sub-tab inside the Advanced view ('lang-guide' | 'advanced-topics').
     * @param {'lang-guide'|'advanced-topics'} subTab
     */
    setAdvancedSubTab(subTab) {
      if (
        (subTab !== 'lang-guide' && subTab !== 'advanced-topics') ||
        state.advanced.subTab === subTab
      ) {
        return;
      }
      state = {
        ...state,
        advanced: {
          ...state.advanced,
          subTab
        }
      };
      emit('advancedUpdate');
    },

    /**
     * Switches active language inside the Language-Specific Features guide.
     * @param {'c'|'cpp'|'java'|'python'|'javascript'} lang
     */
    setAdvancedLang(lang) {
      if (!SUPPORTED_PROG_LANGS.includes(lang) || state.advanced.lang === lang) return;
      state = {
        ...state,
        advanced: {
          ...state.advanced,
          lang
        }
      };
      emit('advancedUpdate');
    },

    /**
     * Filters Advanced Topics list by language ('all' or progLang).
     * @param {string} langOrAll
     */
    setAdvancedTopicLangFilter(langOrAll) {
      const next = langOrAll || 'all';
      if (state.advanced.topicLangFilter === next) return;
      state = {
        ...state,
        advanced: {
          ...state.advanced,
          topicLangFilter: next,
          selectedTopicId: null,
          activeStepIdx: 0
        }
      };
      emit('advancedUpdate');
    },

    /**
     * Filters Advanced Topics list by category ('all' or categoryId).
     * @param {string} categoryId
     */
    setAdvancedCategoryFilter(categoryId) {
      const next = categoryId || 'all';
      if (state.advanced.categoryFilter === next) return;
      state = {
        ...state,
        advanced: {
          ...state.advanced,
          categoryFilter: next,
          selectedTopicId: null,
          activeStepIdx: 0
        }
      };
      emit('advancedUpdate');
    },

    /**
     * Opens or closes a specific Advanced Topic deep-dive module.
     * @param {string | null} topicId
     */
    selectAdvancedTopic(topicId) {
      const nextId = topicId || null;
      state = {
        ...state,
        advanced: {
          ...state.advanced,
          selectedTopicId: nextId,
          activeStepIdx: 0
        }
      };
      emit('advancedUpdate');
    },

    /**
     * Updates the highlighted walkthrough step inside the open Advanced Topic reader.
     * @param {number} stepIdx
     */
    setAdvancedStepIdx(stepIdx) {
      const bounded = Math.max(0, Number(stepIdx) || 0);
      state = {
        ...state,
        advanced: {
          ...state.advanced,
          activeStepIdx: bounded
        }
      };
      emit('advancedUpdate');
    }
  };
}
