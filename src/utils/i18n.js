import { useMemo, useEffect } from 'react';
import { ID_LOCALE as idLocale, EN_LOCALE as enLocale } from '../locales/core.js';

export const SUPPORTED_LANGUAGES = [
  { code: 'ID', name: 'Indonesian', nativeName: 'Bahasa Indonesia', locale: 'id-ID', rtl: false },
  { code: 'EN', name: 'English', nativeName: 'English', locale: 'en-US', rtl: false },
];

const LANG_INDEX = new Map(SUPPORTED_LANGUAGES.map((item) => [item.code, item]));

export function normalizeLangCode(code) {
  const upper = String(code || 'ID').trim().toUpperCase();
  if (LANG_INDEX.has(upper)) return upper;
  return 'ID';
}

export function getLanguageMeta(code) {
  return LANG_INDEX.get(normalizeLangCode(code)) || SUPPORTED_LANGUAGES[0];
}

export function resolveBcp47Locale(code) {
  return getLanguageMeta(code).locale;
}

export function usesCommaDecimal(code) {
  return normalizeLangCode(code) === 'ID';
}

function interpolateVars(template, vars) {
  if (!vars || typeof template !== 'string') return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
    vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : match
  ));
}

const lowerPhraseCache = new WeakMap();
const compiledTplCache = new WeakMap();
const tplResultMemoCache = new WeakMap();

const NUMERIC_UNIT_TPL_RE = /^\{v0\}\s+(?:kkal|kcal|g|mg|mcg|mL|ml|konsumsi|latihan|porsi|bahan|hari|minggu|bulan|jam|menit|detik|langkah|nilai|bahasa tersedia)$/;

function getLowerPhraseMap(phrasesMap) {
  if (!phrasesMap || typeof phrasesMap !== 'object') return new Map();
  let cached = lowerPhraseCache.get(phrasesMap);
  if (cached) return cached;
  cached = new Map();
  for (const [k, v] of Object.entries(phrasesMap)) {
    if (!k || typeof v !== 'string') continue;
    const lk = k.toLowerCase();
    if (!cached.has(lk)) cached.set(lk, v);
  }
  lowerPhraseCache.set(phrasesMap, cached);
  return cached;
}

function escapeRegexLiteral(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getCompiledTemplates(templatesMap) {
  if (!templatesMap || typeof templatesMap !== 'object') return [];
  let cached = compiledTplCache.get(templatesMap);
  if (cached) return cached;

  const entries = Object.entries(templatesMap)
    .filter(([src, dst]) => typeof src === 'string' && typeof dst === 'string' && src.includes('{v0}') && src !== dst)
    .sort((a, b) => {
      const aStatic = a[0].replace(/\{v\d+\}/g, '').length;
      const bStatic = b[0].replace(/\{v\d+\}/g, '').length;
      return bStatic - aStatic || b[0].length - a[0].length;
    });

  cached = [];
  for (const [src, dst] of entries) {
    const tokenRe = /\{v(\d+)\}/g;
    const parts = [];
    const argOrder = [];
    let lastIdx = 0;
    let m;
    while ((m = tokenRe.exec(src)) !== null) {
      parts.push(src.slice(lastIdx, m.index));
      argOrder.push(Number(m[1]));
      lastIdx = m.index + m[0].length;
    }
    parts.push(src.slice(lastIdx));
    if (argOrder.length === 0) continue;

    let mustInclude = '';
    for (const p of parts) {
      if (p.length > mustInclude.length) mustInclude = p;
    }
    const trimmedMust = mustInclude.trim();
    if (trimmedMust.length < 1 && !NUMERIC_UNIT_TPL_RE.test(src)) continue;

    const isNumericOnly = NUMERIC_UNIT_TPL_RE.test(src);
    let pattern = '^';
    for (let i = 0; i < argOrder.length; i++) {
      pattern += escapeRegexLiteral(parts[i]);
      const isTrailing = i === argOrder.length - 1 && parts[i + 1] === '';
      if (isNumericOnly) {
        pattern += '([+-]?\\d[\\d.,]*)';
      } else if (isTrailing) {
        pattern += '(.+)';
      } else {
        pattern += '(.+?)';
      }
    }
    pattern += `${escapeRegexLiteral(parts[argOrder.length])}$`;

    try {
      cached.push({
        regex: new RegExp(pattern),
        argOrder,
        dst,
        mustInclude: trimmedMust,
      });
    } catch {
      // Abaikan template dengan regex invalid
    }
  }

  compiledTplCache.set(templatesMap, cached);
  return cached;
}

export function translateRawString(raw, phrasesMap, templatesMap = {}, isId = false) {
  if (!raw || typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2) return raw;
  if (isId) return raw;

  const pMap = phrasesMap || {};
  const exact = pMap[trimmed];
  let translated = exact && exact !== trimmed ? exact : null;

  const isAllUpper = !translated && trimmed.length >= 2 && /[A-Za-zÀ-ÿ]/.test(trimmed) && trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase();
  if (isAllUpper) {
    const lc = getLowerPhraseMap(pMap).get(trimmed.toLowerCase());
    if (lc && lc !== trimmed) translated = lc.toUpperCase();
  }

  if (!translated && templatesMap && typeof templatesMap === 'object') {
    let memo = tplResultMemoCache.get(templatesMap);
    if (!memo) {
      memo = new Map();
      tplResultMemoCache.set(templatesMap, memo);
    }
    if (memo.has(trimmed)) {
      const hit = memo.get(trimmed);
      if (hit && hit !== trimmed) translated = hit;
    } else {
      const compiled = getCompiledTemplates(templatesMap);
      let matchedResult = null;
      for (let i = 0; i < compiled.length; i++) {
        const tpl = compiled[i];
        if (tpl.mustInclude && !trimmed.includes(tpl.mustInclude)) continue;
        const m = tpl.regex.exec(trimmed);
        if (!m) continue;
        const args = {};
        for (let k = 0; k < tpl.argOrder.length; k++) {
          const cap = m[k + 1] ?? '';
          const capTrim = cap.trim();
          const sub = capTrim ? (pMap[capTrim] || getLowerPhraseMap(pMap).get(capTrim.toLowerCase())) : null;
          args[`v${tpl.argOrder[k]}`] = sub || cap;
        }
        matchedResult = tpl.dst.replace(/\{v(\d+)\}/g, (tok, idx) => (
          args[`v${idx}`] !== undefined ? args[`v${idx}`] : tok
        ));
        break;
      }
      if (memo.size > 2500) memo.clear();
      memo.set(trimmed, matchedResult || '');
      if (matchedResult && matchedResult !== trimmed) translated = matchedResult;
    }
  }

  if (!translated && trimmed.length >= 2) {
    const lc = getLowerPhraseMap(pMap).get(trimmed.toLowerCase());
    if (lc && lc !== trimmed) translated = lc;
  }

  if (!translated || translated === trimmed) return raw;
  const startIdx = raw.indexOf(trimmed);
  const leading = raw.slice(0, startIdx);
  const trailing = raw.slice(startIdx + trimmed.length);
  return `${leading}${translated}${trailing}`;
}

export function buildLangObject(code, customBundle) {
  const normCode = normalizeLangCode(code);
  const meta = getLanguageMeta(normCode);
  const fallbackUi = normCode === 'ID' ? idLocale.ui : enLocale.ui;
  const activeUi = {
    ...idLocale.ui,
    ...fallbackUi,
    ...(customBundle?.ui || {}),
  };
  const phrases = normCode === 'ID'
    ? {}
    : { ...(enLocale.phrases || {}), ...(customBundle?.phrases || {}) };
  const templates = normCode === 'ID'
    ? {}
    : { ...(enLocale.templates || {}), ...(customBundle?.templates || {}) };
  const faqItems = Array.isArray(customBundle?.faq) && customBundle.faq.length > 0
    ? customBundle.faq
    : (normCode === 'ID' ? idLocale.faq : enLocale.faq);

  const tr = (key, fallback, vars) => {
    let raw = key && activeUi[key] !== undefined ? activeUi[key] : undefined;
    if (raw === undefined && fallback !== undefined) {
      raw = normCode === 'ID' ? fallback : translateRawString(fallback, phrases, templates, false);
    }
    if (raw === undefined) raw = '';
    return interpolateVars(raw, vars);
  };

  return {
    ...activeUi,
    id: normCode,
    code: normCode,
    locale: meta.locale,
    languageName: meta.name,
    nativeName: meta.nativeName,
    rtl: Boolean(meta.rtl),
    faqItems,
    phrases,
    templates,
    tr,
  };
}

export function useI18n(languageCode) {
  const norm = normalizeLangCode(languageCode);
  return useMemo(() => buildLangObject(norm), [norm]);
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE']);
const TRANSLATED_ATTRS = ['placeholder', 'title', 'aria-label'];
const origTextMap = new WeakMap();
const lastAppliedTextMap = new WeakMap();
const origAttrMap = new WeakMap();
const lastAppliedAttrMap = new WeakMap();

function shouldSkipElement(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (cur.hasAttribute('data-no-i18n')) return true;
    cur = cur.parentElement;
  }
  return false;
}

export function useDomPhraseTranslator(languageCode, phrasesMap, templatesMap) {
  const norm = normalizeLangCode(languageCode);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.documentElement.lang = resolveBcp47Locale(norm);
    const root = document.body || document.getElementById('root');
    if (!root) return undefined;

    const isId = norm === 'ID';
    const map = isId ? {} : (phrasesMap || {});
    const tplMap = isId ? {} : (templatesMap || {});
    let rafId = null;
    let isApplying = false;

    const processNode = () => {
      if (isApplying) return;
      isApplying = true;
      try {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        let node = walker.currentNode;
        while (node) {
          if (node.nodeType === 3) {
            const parent = node.parentElement;
            if (parent && !shouldSkipElement(parent)) {
              const current = node.nodeValue || '';
              const lastApplied = lastAppliedTextMap.get(node);
              let orig = origTextMap.get(node);
              if (orig === undefined || current !== lastApplied) {
                orig = current;
                origTextMap.set(node, orig);
              }
              const target = isId ? orig : translateRawString(orig, map, tplMap, false);
              if (current !== target) {
                lastAppliedTextMap.set(node, target);
                node.nodeValue = target;
              } else {
                lastAppliedTextMap.set(node, current);
              }
            }
          } else if (node.nodeType === 1 && !shouldSkipElement(node)) {
            let attrOrigs = origAttrMap.get(node);
            let attrApplied = lastAppliedAttrMap.get(node);
            for (const attr of TRANSLATED_ATTRS) {
              if (!node.hasAttribute(attr)) continue;
              const currentAttr = node.getAttribute(attr) || '';
              if (!attrOrigs) {
                attrOrigs = {};
                origAttrMap.set(node, attrOrigs);
              }
              if (!attrApplied) {
                attrApplied = {};
                lastAppliedAttrMap.set(node, attrApplied);
              }
              if (attrOrigs[attr] === undefined || currentAttr !== attrApplied[attr]) {
                attrOrigs[attr] = currentAttr;
              }
              const origVal = attrOrigs[attr];
              const targetVal = isId ? origVal : translateRawString(origVal, map, tplMap, false);
              if (currentAttr !== targetVal) {
                attrApplied[attr] = targetVal;
                node.setAttribute(attr, targetVal);
              } else {
                attrApplied[attr] = currentAttr;
              }
            }
          }
          node = walker.nextNode();
        }
      } finally {
        isApplying = false;
      }
    };

    const schedulePass = () => {
      if (isApplying || rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        processNode();
      });
    };

    processNode();

    const observer = new MutationObserver(() => {
      if (!isApplying) schedulePass();
    });
    observer.observe(root, {
      characterData: true,
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [norm, phrasesMap, templatesMap]);
}
