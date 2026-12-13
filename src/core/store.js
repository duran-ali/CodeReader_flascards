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

  const defaultState = {
    uiLang: 'tr',
    theme: initialTheme, // 'light' | 'dark'
    view: 'menu', // 'menu' | 'study'
    mode: 'flashcard', // 'flashcard' | 'coding'
    primaryProgLang: 'c', // 'c' | 'java' | 'python'
    activeCardProgLang: 'c', // temporary per-card override
    conceptId: 'sorting',
    cardIndex: 0,
    // Keyed by algoId -> boolean (whether flashcard info card is revealed)
    revealedCards: {},
    // Keyed by `${algoId}::${progLang}::${blankId}` -> { value: string, hintStage: 0 | 1 | 2 }
    blanks: {}
  };

  let state = { ...defaultState };

  if (storage) {
    try {
      const saved = storage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          state = {
            ...defaultState,
            ...parsed,
            revealedCards: { ...(parsed.revealedCards || {}) },
            blanks: { ...(parsed.blanks || {}) }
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
        activeCardProgLang: progLang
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
    }
  };
}
