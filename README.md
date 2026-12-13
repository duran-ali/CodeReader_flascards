# CodeReader Studio — Flashcard & Assisted Coding (`TR / EN`)

> **🚀 Canlı Siteyi Aç / Open Live App:** **[https://duran-ali.github.io/CodeReader_flascards/](https://duran-ali.github.io/CodeReader_flascards/)**

Tamamen statik çalışan (**GitHub Pages** uyumlu, sıfır backend, sıfır harici runtime bağımlılığı), **C**, **C++**, **Java**, **Python** ve **JavaScript** dillerinde **Kod Okuma (Flashcard)** ve **Yardımlı Kod Yazma (Boşluk Doldurma)** platformu.

---

## Öne Çıkan Özellikler

1. **Çift Dilli Arayüz (`TR / EN`) & Sıfırlanmayan Durum (State):**
   - Sağ üstteki `TR / EN` anahtarı tüm arayüz metinlerini, bilgi kartlarını ve boşluk ipuçlarını anında çevirir.
   - Kullanıcı girdileri ve açılan ipucu aşamaları `(algoritmaId, programlamaDili, boslukId)` anahtarıyla `uiLang`'den bağımsız (`sessionStorage` destekli) saklanır; dil değiştirildiğinde `<input>` bileşenleri yeniden mount edilmez, yazılan kodlar ve odak (focus) korunur.
2. **Ana Menü & Sayfa İçi Geçici Dil Değiştirme:**
   - Ana menüden asıl programlama dili (`C`, `C++`, `Java`, `Python`, `JavaScript`), çalışma modu ve konsept seçilir.
   - Çalışma ekranında aynı algoritmanın diğer dillerdeki karşılığı sayfa içinden geçici olarak incelenebilir; sonraki veya önceki karta geçildiğinde dil otomatik olarak ana menüdeki asıl dile döner.
3. **Flashcard (Kod Okuma) Modu:**
   - Fonksiyon ve değişken adları algoritmayı ele vermeyecek şekilde anonimleştirilmiş kod sunulur.
   - Kart açıldığında gerçek isimlendirilmiş kod, adım adım çalışma mantığı, zaman/bellek karmaşıklığı ve C/Java/Python arasındaki kritik farklar gösterilir.
4. **Yardımlı Kod Yazma Modu (2 Kademeli İpucu 💡 + Token Tabanlı Doğrulama):**
   - Noktalı virgül (`;`) ve satır başı girintileri sabit tutularak kritik tek satırlık ifadeler dinamik genişleyen (`ch` birimli) `<input>` kutularıyla doldurulur.
   - Her boşluğun yanındaki `💡` düğmesine **1. tıklayışta** o boşluğa özel yazılı ipucu açılır, **2. tıklayışta** doğru ifade otomatik doldurulur.
   - Doğrulayıcı düz `replace(/\s+/g, '')` kullanmaz; `return x`, `not in`, `is not`, `int mid`, `else if` kelime sınırlarını koruyan **token tabanlı** kanonik eşleştirme yapar.
5. **Mülakat Hazırlık Sayfası (Karışık Test & Algoritma Rehberi):**
   - Uluslararası teknik mülakatlarda en sık sorulan 18 temel algoritma/desen, tanıma sinyalleri, zaman/bellek özellikleri ve sık yapılan mülakat tuzaklarıyla listelenir; ilgili kart doğrudan Flashcard görünümünde açılabilir.
   - Rastgele karıştırılmış konu sırasıyla gelen çoktan seçmeli testte her **yanlış** şık tıklandığında hem o seçeneğin neden yanlış olduğu hem de doğru cevabın neden doğru olduğu anında açıklanır.
6. **Dile Özel Özellikler & İleri Düzey Programlama Konuları:**
   - **Dile Özel Rehber (`C`, `C++`, `Java`, `Python`, `JavaScript`):** Her dilin bellek modeli, eşzamanlılık mimarisi, tip sistemi ve çalışma zamanı tuzakları kod örnekleriyle incelenir; ana menüden dil seçildiğinde o dile özel rehber düğmesi anında görünür.
   - **İleri Düzey Sistem & Eşzamanlılık Modülleri:** Java Multithreading / Virtual Threads, `AtomicInteger` & donanımsal CAS, `CompletableFuture`, C11 `<stdatomic.h>` memory ordering, C Arena bellek yöneticisi, C++ `std::scoped_lock` / `alignas(64)`, Python GIL / `asyncio.TaskGroup` ve JS `SharedArrayBuffer` & `Atomics` etkileşimli satır vurgulu kod incelemesiyle sunulur.
7. **Güvenli DOM Render (Sıfır `innerHTML`) & Parçalı Veri (`Lazy-Load`):**
   - `#include <stdio.h>`, `List<Integer>`, `&&`, `<=` ifadelerinin bozulmaması ve XSS oluşmaması için tüm kod satırları ve segmentler güvenli DOM metin düğümleriyle oluşturulur.
   - Konsept veri dosyaları (`data/*.json`) yalnızca ihtiyaç duyulduğunda yüklenir (**8 konsept / 44 algoritma / 220 C-C++-Java-Python-JS uyarlaması**; ilk yükleme boyutu ~33 KB gzip, `< 200 KB` hedefinin çok altında).

---

## Yerelde Çalıştırma ve Doğrulama

### Tek Tıkla Çalıştırma (Windows)

Proje kökündeki **`baslat.bat`** dosyasına çift tıklamanız yeterlidir: yerel sunucuyu otomatik olarak başlatır ve varsayılan tarayıcınızda uygulamayı (`http://127.0.0.1:4173`) açar. Masaüstünden tek tıkla erişmek için `baslat.bat` dosyasına sağ tıklayıp **Gönder → Masaüstü (kısayol oluştur)** seçeneğini kullanabilirsiniz.

### Komut Satırı ile Çalıştırma

Gereksinim: **Node.js 18+** (hiçbir `npm install` paketi gerektirmez).

```bash
# Sunucuyu başlatıp tarayıcıyı otomatik aç
npm start

# Yalnızca yerel geliştirme sunucusunu başlat (http://127.0.0.1:4173)
npm run serve

# İçerik şemasını, TR/EN çeviri bütünlüğünü, XSS kurallarını ve C/Java/Python derleyici sözdizimini doğrula
npm run validate

# Token normalleştirici, durum yönetimi ve tüm boşlukların pozitif/negatif birim testlerini çalıştır
npm test
```

## Proje Yapısı

```text
├── index.html                  # Ana uygulama kabuğu
├── baslat.bat                  # Windows tek tıkla başlatıcı (sunucu + otomatik tarayıcı)
├── .nojekyll                   # GitHub Pages statik dosya işareti
├── styles/
│   └── main.css                # Duyarlı (responsive) karanlık tema & ch-birimli kod kutuları
├── src/
│   ├── app.js                  # XSS korumalı, in-place i18n güncellemeli DOM denetleyicisi
│   └── core/
│       ├── normalizer.js       # Token tabanlı statik kod ifade doğrulayıcısı
│       ├── highlighter.js      # Güvenli sözdizimi renklendirici ve iskelet ayrıştırıcı
│       ├── store.js            # uiLang-bağımsız sessionStorage durum deposu
│       ├── loader.js           # Konsept kataloğu ve lazy-load JSON yükleyici
│       └── i18n.js             # TR / EN arayüz metin sözlüğü
├── data/
│   ├── sorting.json            # Insertion, Merge, Quick, Heap, Counting, Bubble Sort
│   ├── searching.json          # Binary Search, Lower Bound, Two-Pointer, Sliding Window, BFS, Iterative DFS
│   ├── datastructures.json     # Linked List Reverse, Floyd Cycle, Stack Brackets, BST Search, Union-Find DSU, Min-Heap Push
│   ├── dynamic-greedy.json     # Kadane, 0/1 Knapsack, Coin Change, LCS, Interval Scheduling
│   ├── graphs-strings.json     # Dijkstra, Kahn Topological Sort, KMP LPS, Euclid GCD & Fast Pow, Brian Kernighan Popcount
│   ├── trees-backtracking.json # Tree Max Depth, Invert Tree, Level-Order BFS, Backtracking Subsets, Sieve, Two Sum HashMap
│   ├── strings-matrix.json     # Anagram, Palindrome, Rotate Matrix 90°, Spiral Order, Longest Unique Substring
│   ├── advanced-patterns.json  # Monotonic Stack, Prefix Sum, Merge Intervals, Boyer-Moore Majority, Rotated Binary Search
│   ├── interview-prep.json     # Uluslararası mülakat rehberi (18 algoritma) ve karışık çoktan seçmeli test (29 soru)
│   ├── language-guides.json    # C, C++, Java, Python ve JavaScript için dile özel mimari ve tuzak rehberleri
│   └── advanced-concepts.json  # Multithreading, Atomics/CAS, Event Loop ve Bellek Modelleri (15 ileri modül)
├── scripts/
│   ├── validate-content.mjs    # Şema, çeviri, paket boyutu ve gcc/javac/python-ast doğrulayıcı
│   └── dev-server.mjs          # Sıfır bağımlılıklı yerel HTTP sunucusu
└── tests/
    └── core.test.mjs           # Normalizer, Store, Highlighter ve tüm boşluklar için birim testler
```
