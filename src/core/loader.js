/**
 * Lightweight Concept Catalog & Lazy Loader.
 * Only tiny concept metadata is loaded initially; full concept JSON datasets
 * are fetched on demand and cached in memory.
 */

export const CONCEPTS_CATALOG = [
  {
    id: 'sorting',
    file: './data/sorting.json',
    icon: '⇅',
    algorithmCount: 6,
    i18n: {
      tr: {
        title: 'Sıralama Algoritmaları',
        subtitle: 'Insertion, Merge, Quick, Heap, Counting, Bubble Sort',
        description:
          'Karşılaştırma ve sayma temelli sıralama stratejileri: yerinde kaydırma, böl-ve-fethet, pivot bölümleme, max-heap ve frekans toplamı.'
      },
      en: {
        title: 'Sorting Algorithms',
        subtitle: 'Insertion, Merge, Quick, Heap, Counting, Bubble Sort',
        description:
          'Comparison and linear-time sorting strategies: shifting, divide-and-conquer, pivot partitioning, in-place max-heap, and prefix-sum counting.'
      }
    }
  },
  {
    id: 'searching',
    file: './data/searching.json',
    icon: '⌕',
    algorithmCount: 6,
    i18n: {
      tr: {
        title: 'Arama, Pencere ve Gezinme Algoritmaları',
        subtitle: 'Binary Search, Lower Bound, Two-Pointer, Sliding Window, BFS, Iterative DFS',
        description:
          'Logaritmik ve alt-sınır arama, çift işaretçi, sabit kayan pencere ile kuyruk/yığın tabanlı graf gezinme algoritmaları.'
      },
      en: {
        title: 'Searching, Window & Traversal Algorithms',
        subtitle: 'Binary Search, Lower Bound, Two-Pointer, Sliding Window, BFS, Iterative DFS',
        description:
          'Logarithmic and lower-bound lookup, two-pointer scans, fixed-size sliding windows, and queue/stack graph traversals.'
      }
    }
  },
  {
    id: 'datastructures',
    file: './data/datastructures.json',
    icon: '⬡',
    algorithmCount: 6,
    i18n: {
      tr: {
        title: 'Temel Veri Yapıları',
        subtitle: 'Linked List Reverse, Floyd Döngü, Stack Parantez, BST Arama, Union-Find DSU, Min-Heap',
        description:
          'İşaretçi yönlendirme, döngü tespiti, LIFO yığın, ikili arama ağacı, yol sıkıştırmalı ayrık kümeler (DSU) ve yığın ekleme.'
      },
      en: {
        title: 'Core Data Structures',
        subtitle: 'Linked List Reverse, Floyd Cycle, Stack Brackets, BST Search, Union-Find DSU, Min-Heap',
        description:
          'In-place pointer rewiring, cycle detection, LIFO stack invariants, BST lookup, path-compressed DSU, and min-heap sift-up.'
      }
    }
  },
  {
    id: 'dynamic-greedy',
    file: './data/dynamic-greedy.json',
    icon: '◈',
    algorithmCount: 5,
    i18n: {
      tr: {
        title: 'Dinamik Programlama ve Açgözlü Algoritmalar',
        subtitle: 'Kadane, 0/1 Knapsack, Coin Change, LCS, Aralık Seçimi',
        description:
          'Maksimum alt dizi toplamı, 1B/2B durum geçiş tabloları, madeni para minimizasyonu ve bitiş zamanına göre açgözlü seçim.'
      },
      en: {
        title: 'Dynamic Programming & Greedy Algorithms',
        subtitle: 'Kadane, 0/1 Knapsack, Coin Change, LCS, Interval Scheduling',
        description:
          'Maximum subarray sums, 1D/2D DP state transitions, minimum coin change, common subsequences, and earliest-finish greedy selection.'
      }
    }
  },
  {
    id: 'graphs-strings',
    file: './data/graphs-strings.json',
    icon: '⌘',
    algorithmCount: 5,
    i18n: {
      tr: {
        title: 'Graf, Dizge ve Bit Manipülasyonu',
        subtitle: 'Dijkstra, Kahn Topolojik Sıralama, KMP LPS, EBOB & Hızlı Üs, Bit Sayma',
        description:
          'Ağırlıklı en kısa yol, yönlü döngü tespiti, doğrusal desen önek tablosu, modüler üs alma ve Brian Kernighan bit sayımı.'
      },
      en: {
        title: 'Graphs, Strings & Bit Manipulation',
        subtitle: 'Dijkstra, Kahn Topo Sort, KMP LPS, Euclid GCD & Fast Pow, Popcount',
        description:
          'Weighted shortest paths, DAG cycle detection, linear pattern prefix tables, modular exponentiation, and Kernighan bit counting.'
      }
    }
  },
  {
    id: 'trees-backtracking',
    file: './data/trees-backtracking.json',
    icon: '⎇',
    algorithmCount: 6,
    i18n: {
      tr: {
        title: 'Ağaçlar, Geri İzleme ve Klasik Problemler',
        subtitle: 'Tree Max Depth, Invert Tree, Level-Order BFS, Backtracking Subsets, Sieve, Two Sum',
        description:
          'İkili ağaç özyineleme ve katman gezinmesi, geri izleme (backtracking) alt kümeleri, Eratosthenes kalburu ve O(n) HashMap Two Sum.'
      },
      en: {
        title: 'Trees, Backtracking & Classics',
        subtitle: 'Tree Max Depth, Invert Tree, Level-Order BFS, Backtracking Subsets, Sieve, Two Sum',
        description:
          'Binary tree recursion & level-order BFS, choose/explore/unchoose backtracking subsets, Sieve of Eratosthenes, and O(n) HashMap Two Sum.'
      }
    }
  }
];

const conceptCache = new Map();

/**
 * Dynamically fetches and caches a concept dataset JSON file on demand.
 * @param {string} conceptId
 * @returns {Promise<object>}
 */
export async function loadConceptData(conceptId) {
  if (conceptCache.has(conceptId)) {
    return conceptCache.get(conceptId);
  }

  const meta = CONCEPTS_CATALOG.find((c) => c.id === conceptId);
  if (!meta) {
    throw new Error(`Unknown conceptId: ${conceptId}`);
  }

  const response = await fetch(meta.file);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} loading ${meta.file}`);
  }
  const data = await response.json();
  conceptCache.set(conceptId, data);
  return data;
}
