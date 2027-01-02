import { translateUiText } from './runtimeTranslate';

/**
 * Terapkan terjemahan runtime ID -> EN ke DOM yang tampil.
 *
 * - Hanya text node + atribut placeholder/title/aria-label/alt.
 * - Nilai input/textarea TIDAK disentuh (ketikan pengguna aman).
 * - Elemen `data-no-translate` (mis. pesan pengguna di chat) dan
 *   script/style/code/pre dilewati beserta turunannya.
 * - Teks asli disimpan; saat bahasa kembali Indonesia semua
 *   dikembalikan persis, lalu observer dimatikan.
 * - MutationObserver menerjemahkan konten baru (tab/modal/toast)
 *   tanpa mengutak-atik angka/nominal (lihat runtimeTranslate).
 */

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'INPUT', 'NOSCRIPT']);
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'] as const;

const originalText = new WeakMap<Text, string>();
const originalAttr = new WeakMap<Element, Map<string, string>>();
const touchedText = new Set<Text>();
const touchedAttr = new Set<Element>();

function isSkipped(node: Node): boolean {
  let el: Node | null = node.nodeType === Node.ELEMENT_NODE ? node : node.parentNode;
  while (el && el.nodeType === Node.ELEMENT_NODE) {
    const element = el as Element;
    if (SKIP_TAGS.has(element.tagName)) return true;
    if (element.hasAttribute('data-no-translate')) return true;
    el = element.parentNode;
  }
  return false;
}

function translateTextNode(node: Text): void {
  if (isSkipped(node)) return;
  const current = node.nodeValue ?? '';
  const stored = originalText.get(node);
  // React mengganti teks: bila isi sekarang bukan hasil terjemahan
  // dari simpanan, anggap itu teks asli baru.
  const base = stored !== undefined && translateUiText(stored) === current ? stored : current;
  if (!/[A-Za-zÀ-ÿ]/.test(base)) return;
  const translated = translateUiText(base);
  if (translated !== current) {
    originalText.set(node, base);
    touchedText.add(node);
    node.nodeValue = translated;
  } else if (stored !== undefined && base === current && translated === current) {
    // Teks asli baru yang tidak berubah diterjemahkan: lupakan simpanan lama.
    originalText.delete(node);
    touchedText.delete(node);
  }
}

function translateElementAttrs(element: Element): void {
  if (isSkipped(element)) return;
  for (const attr of ATTRS) {
    const current = element.getAttribute(attr);
    if (!current || !/[A-Za-zÀ-ÿ]/.test(current)) continue;
    let stored = originalAttr.get(element);
    const previous = stored?.get(attr);
    const base =
      previous !== undefined && translateUiText(previous) === current ? previous : current;
    const translated = translateUiText(base);
    if (translated !== current) {
      if (!stored) {
        stored = new Map();
        originalAttr.set(element, stored);
      }
      stored.set(attr, base);
      touchedAttr.add(element);
      element.setAttribute(attr, translated);
    }
  }
}

function translateSubtree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) translateElementAttrs(root as Element);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) translateTextNode(node as Text);
    else translateElementAttrs(node as Element);
  }
}

function restoreAll(): void {
  for (const node of touchedText) {
    const original = originalText.get(node);
    if (original !== undefined && node.isConnected) node.nodeValue = original;
  }
  touchedText.clear();
  for (const element of touchedAttr) {
    const stored = originalAttr.get(element);
    if (!stored || !element.isConnected) continue;
    for (const [attr, original] of stored) element.setAttribute(attr, original);
  }
  touchedAttr.clear();
}

/**
 * Nyalakan terjemahan Inggris. Kembalikan fungsi mematikan yang
 * mengembalikan teks asli persis.
 */
export function installEnglishDomTranslator(): () => void {
  let scheduled = false;
  const pending = new Set<Node>();
  const flush = () => {
    scheduled = false;
    const nodes = [...pending];
    pending.clear();
    observer.disconnect();
    try {
      for (const node of nodes) {
        if (node.isConnected) translateSubtree(node);
      }
    } finally {
      observer.observe(document.body, observerOptions);
    }
  };
  const queue = (node: Node) => {
    pending.add(node);
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  };
  const observerOptions: MutationObserverInit = {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...ATTRS],
  };
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') queue(mutation.target);
      else if (mutation.type === 'attributes') queue(mutation.target);
      else mutation.addedNodes.forEach((node) => queue(node));
    }
  });

  translateSubtree(document.body);
  observer.observe(document.body, observerOptions);

  return () => {
    observer.disconnect();
    pending.clear();
    restoreAll();
  };
}
