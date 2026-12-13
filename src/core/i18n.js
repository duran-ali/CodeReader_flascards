/**
 * Bilingual UI Dictionary (TR / EN).
 * All interface chrome, labels, tooltips, accessibility hints, and buttons live here.
 */

export const UI_STRINGS = {
  tr: {
    appTitle: 'CodeReader Studio',
    appSubtitle: 'Algoritma Okuma Kartları ve Yardımlı Kod Yazma Atölyesi',
    navMainMenu: 'Ana Menü',
    langSwitchAria: 'Arayüz dilini değiştir (TR / EN)',
    themeSwitchAria: 'Tema seçimi (Açık / Koyu)',
    themeLightTitle: 'Açık Tema',
    themeDarkTitle: 'Koyu Tema',
    menuHeroBadge: 'Statik • Sıfır Backend • C / C++ / Java / Python / JS',
    menuHeroTitle: 'Kodu İsminden Değil, Mantığından Tanı ve Tamamla',
    menuHeroDesc:
      'Önce programlama dilini, çalışma modunu ve konsepti seç. İster anonimleştirilmiş kodlardan algoritmayı tahmin et, ister kritik satırları adım adım ipuçlarıyla kendin tamamla.',
    step1ProgLang: '1. Asıl Programlama Dilini Seç',
    step2Mode: '2. Çalışma Modunu Seç',
    step3Concept: '3. Konsept Seç ve Başla',
    modeFlashcardTitle: 'Flashcard (Kod Okuma)',
    modeFlashcardDesc:
      'Fonksiyon ve değişken adları gizlenmiş kodu incele, algoritmayı tahmin et ve bilgi kartını aç.',
    modeCodingTitle: 'Yardımlı Kod Yazma',
    modeCodingDesc:
      'İskelet koddaki kritik boşlukları doldur. Tıkandığında 1. tıkta özel ipucu al, 2. tıkta doğru kodu otomatik doldur.',
    cardsCount: '{count} Algoritma',
    startDeckBtn: 'Çalışmaya Başla →',
    backToMenu: '← Ana Menü',
    primaryLangBadge: 'Ana Dil: {lang}',
    tempLangLabel: 'Bu kartta incele:',
    tempLangResetNote: '(Geçici görünüm — sonraki kartta {lang} diline döner)',
    prevCard: '← Önceki Kart',
    nextCard: 'Sonraki Kart →',
    cardCounter: 'Kart {current} / {total}',
    flashcardAnonTitle: 'Anonimleştirilmiş Kod — Bu Hangi Algoritma?',
    flashcardAnonHint:
      'Fonksiyon ve değişken isimleri gizlendi. Döngü sınırlarına, işaretçi/indeks hareketlerine ve veri akışına odaklan.',
    guessInputPlaceholder: 'Tahminini buraya not edebilirsin (isteğe bağlı)...',
    revealCardBtn: 'Bilgi Kartını Aç',
    hideCardBtn: 'Bilgi Kartını Gizle',
    infoCardBadge: 'Bilgi Kartı',
    realCodeTitle: 'Gerçek İsimlendirilmiş Kod',
    howItWorksTitle: 'Satır Satır Kod İncelemesi',
    walkthroughHint: 'Bir adıma veya koddaki satıra tıkla; ilgili kod bloğu yarı saydam kutuda vurgulanır.',
    stepBadge: 'Adım {num}',
    lineSingle: 'Satır {line}',
    lineRange: 'Satır {start}–{end}',
    prevStepBtn: '◀ Önceki',
    nextStepBtn: 'Sonraki ▶',
    showAllLinesBtn: 'Tümünü Göster',
    focusStepBtn: 'Odakla',
    stepCounter: '{current} / {total}',
    complexityTitle: 'Zaman ve Bellek Karmaşıklığı',
    timeBest: 'En İyi',
    timeAvg: 'Ortalama',
    timeWorst: 'En Kötü',
    spaceComp: 'Bellek (Ek Alan)',
    langNotesTitle: 'Diller Arası Farklar ve Dikkat Noktaları',
    switchToCodingBtn: 'Bu Algoritmayı Yardımlı Kod Yazmada Dene →',
    switchToFlashcardBtn: 'Bilgi Kartına (Kod Okuma) Bak',
    codingHeaderTitle: 'Yardımlı Kod Yazma — Kritik Boşlukları Tamamla',
    codingInstructions:
      'Noktalı virgül (;) ve girintiler sabittir; yalnızca boşluktaki ifadeyi yaz. Tıkandığında boşluğun yanındaki 💡 düğmesine 1. tıklayışta ipucu açılır, 2. tıklayışta doğru cevap otomatik yazılır.',
    progressLabel: '{solved} / {total} boşluk tamamlandı',
    allSolvedBanner: 'Tebrikler! Bu algoritmadaki tüm kritik boşlukları doğru tamamladın.',
    resetBlanksBtn: 'Boşlukları Sıfırla',
    hintBtnStage0Title: 'İpucu göster (1. tık)',
    hintBtnStage1Title: 'Doğru cevabı otomatik doldur (2. tık)',
    hintBtnStage2Title: 'Cevap otomatik dolduruldu',
    hintBtnLabel0: 'İpucu',
    hintBtnLabel1: 'Cevabı Doldur',
    hintBtnLabel2: 'Açıldı',
    hintDrawerTitle: 'Boşluk #{num} İpucu',
    hintAutoFilledTag: '(Otomatik dolduruldu)',
    statusCorrect: 'Doğru',
    statusTyping: 'Kontrol ediliyor',
    loadingConcept: 'Konsept verisi yükleniyor...',
    loadError: 'Veri yüklenirken bir hata oluştu.',
    langNames: {
      c: 'C',
      cpp: 'C++',
      java: 'Java',
      python: 'Python',
      javascript: 'JavaScript'
    }
  },
  en: {
    appTitle: 'CodeReader Studio',
    appSubtitle: 'Algorithm Reading Flashcards & Assisted Coding Workbench',
    navMainMenu: 'Main Menu',
    langSwitchAria: 'Switch interface language (TR / EN)',
    themeSwitchAria: 'Theme selector (Light / Dark)',
    themeLightTitle: 'Light Theme',
    themeDarkTitle: 'Dark Theme',
    menuHeroBadge: 'Static • Zero Backend • C / C++ / Java / Python / JS',
    menuHeroTitle: 'Recognize Code by Its Logic, Master It Line by Line',
    menuHeroDesc:
      'Pick your primary programming language, study mode, and concept deck. Deduce algorithms from anonymized snippets or fill in critical expressions with progressive two-step hints.',
    step1ProgLang: '1. Choose Primary Programming Language',
    step2Mode: '2. Choose Study Mode',
    step3Concept: '3. Select a Concept Deck to Start',
    modeFlashcardTitle: 'Flashcard (Code Reading)',
    modeFlashcardDesc:
      'Inspect anonymized code where function and variable names give nothing away, guess the algorithm, then reveal the info card.',
    modeCodingTitle: 'Assisted Coding',
    modeCodingDesc:
      'Complete key single-line expressions inside skeleton code. Click 💡 once for a targeted hint, and a second time to auto-fill the answer.',
    cardsCount: '{count} Algorithms',
    startDeckBtn: 'Start Studying →',
    backToMenu: '← Main Menu',
    primaryLangBadge: 'Primary: {lang}',
    tempLangLabel: 'Inspect this card in:',
    tempLangResetNote: '(Temporary view — resets to {lang} on next/prev card)',
    prevCard: '← Previous Card',
    nextCard: 'Next Card →',
    cardCounter: 'Card {current} / {total}',
    flashcardAnonTitle: 'Anonymized Snippet — Identify This Algorithm',
    flashcardAnonHint:
      'Identifiers are anonymized. Focus on loop invariants, index/pointer movement, and branching structure.',
    guessInputPlaceholder: 'Jot down your guess here (optional)...',
    revealCardBtn: 'Reveal Info Card',
    hideCardBtn: 'Hide Info Card',
    infoCardBadge: 'Info Card',
    realCodeTitle: 'Canonical Named Implementation',
    howItWorksTitle: 'Line-by-Line Code Walkthrough',
    walkthroughHint: 'Click any step or code line to spotlight the corresponding code block.',
    stepBadge: 'Step {num}',
    lineSingle: 'Line {line}',
    lineRange: 'Lines {start}–{end}',
    prevStepBtn: '◀ Prev',
    nextStepBtn: 'Next ▶',
    showAllLinesBtn: 'Show All',
    focusStepBtn: 'Spotlight',
    stepCounter: '{current} / {total}',
    complexityTitle: 'Time & Space Complexity',
    timeBest: 'Best',
    timeAvg: 'Average',
    timeWorst: 'Worst',
    spaceComp: 'Auxiliary Space',
    langNotesTitle: 'Cross-Language Nuances & Pitfalls',
    switchToCodingBtn: 'Practice This Algorithm in Assisted Coding →',
    switchToFlashcardBtn: 'View Info Card (Code Reading)',
    codingHeaderTitle: 'Assisted Coding — Fill in the Critical Expressions',
    codingInstructions:
      'Semicolons (;) and leading indentation are fixed outside the input; type only the missing expression. Click 💡 once for a custom hint, or twice to auto-fill the blank and keep going.',
    progressLabel: '{solved} / {total} blanks completed',
    allSolvedBanner: 'Awesome! You have accurately completed every critical blank in this algorithm.',
    resetBlanksBtn: 'Reset Blanks',
    hintBtnStage0Title: 'Show written hint (1st click)',
    hintBtnStage1Title: 'Auto-fill correct code (2nd click)',
    hintBtnStage2Title: 'Answer auto-filled',
    hintBtnLabel0: 'Hint',
    hintBtnLabel1: 'Fill Answer',
    hintBtnLabel2: 'Filled',
    hintDrawerTitle: 'Blank #{num} Hint',
    hintAutoFilledTag: '(Auto-filled)',
    statusCorrect: 'Correct',
    statusTyping: 'Checking',
    loadingConcept: 'Loading concept deck...',
    loadError: 'Failed to load concept dataset.',
    langNames: {
      c: 'C',
      cpp: 'C++',
      java: 'Java',
      python: 'Python',
      javascript: 'JavaScript'
    }
  }
};

/**
 * Formats a localized UI string with `{key}` placeholders.
 * @param {'tr'|'en'} uiLang
 * @param {string} key
 * @param {Record<string, string | number>} [params]
 * @returns {string}
 */
export function t(uiLang, key, params = {}) {
  const dict = UI_STRINGS[uiLang] || UI_STRINGS.tr;
  const template = dict[key] ?? key;
  if (typeof template !== 'string') return String(key);
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_, k) =>
    params[k] !== undefined ? String(params[k]) : `{${k}}`
  );
}
