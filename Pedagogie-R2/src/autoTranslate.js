import { PATTERNS, PHRASES, WORDS } from "./i18nPhrases.js";

/* -------------------------------------------------------------------------- */
/*  Traduction de l'interface (FR → EN / AR)                                   */
/*                                                                            */
/*  Le français est la langue source des composants. Ce module traduit tout   */
/*  le texte visible (nœuds texte + placeholder / title / aria-label / alt)   */
/*  à partir du catalogue i18nPhrases.js :                                     */
/*    1. correspondance exacte d'une phrase ;                                  */
/*    2. modèles avec paramètres (« Absences de {} ») — paramètres traduits ;  */
/*    3. règles génériques : dates, « Groupe 2 », « 12 séances », listes       */
/*       séparées par « · » ou « — ».                                         */
/*  Un MutationObserver traduit aussi tout ce que React affiche ensuite ;     */
/*  le texte source est conservé pour revenir au français sans recharger.     */
/*  Exclusion : tout élément [translate="no"], code, champ de saisie.         */
/* -------------------------------------------------------------------------- */

const LANG_INDEX = { en: 1, ar: 2 };
const exact = { en: new Map(), ar: new Map() };
const words = { en: new Map(), ar: new Map() };

for (const row of PHRASES) {
  const key = normalize(row[0]);
  exact.en.set(key, row[1]);
  exact.ar.set(key, row[2]);
}
for (const row of WORDS) {
  words.en.set(row[0].toLowerCase(), row[1]);
  words.ar.set(row[0].toLowerCase(), row[2]);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const compiledPatterns = PATTERNS.map(([fr, en, ar]) => {
  const parts = normalize(fr).split("{}").map(escapeRegex);
  return {
    regex: new RegExp(`^${parts.join("(.+?)")}$`),
    en,
    ar,
  };
});

function normalize(text) {
  return String(text).replace(/\s+/g, " ").trim();
}

/* ------------------------------ Dates ------------------------------------ */

const MONTHS = {
  "janv.": 0, janvier: 0, "févr.": 1, février: 1, mars: 2, "avr.": 3, avril: 3,
  mai: 4, juin: 5, "juil.": 6, juillet: 6, août: 7, "sept.": 8, septembre: 8,
  "oct.": 9, octobre: 9, "nov.": 10, novembre: 10, "déc.": 11, décembre: 11,
};
const MONTH_NAMES = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ar: ["جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان", "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
};
const MONTH_LONG_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = {
  dimanche: ["Sunday", "الأحد"], lundi: ["Monday", "الاثنين"], mardi: ["Tuesday", "الثلاثاء"],
  mercredi: ["Wednesday", "الأربعاء"], jeudi: ["Thursday", "الخميس"], vendredi: ["Friday", "الجمعة"],
  samedi: ["Saturday", "السبت"],
};
const MONTH_RE = Object.keys(MONTHS).map(escapeRegex).sort((a, b) => b.length - a.length).join("|");
const DATE_RE = new RegExp(
  `^(?:(${Object.keys(DAYS).join("|")}) )?(\\d{1,2}) (${MONTH_RE})(?: (\\d{4}))?(?:(?:,| ·)? (?:à )?(\\d{1,2}:\\d{2}))?$`,
  "i",
);

function translateDate(text, lang) {
  const match = DATE_RE.exec(text);
  if (!match) return null;
  const [, day, num, monthWord, year, time] = match;
  const month = MONTHS[monthWord.toLowerCase()];
  const long = !monthWord.endsWith(".") && lang === "en";
  const monthLabel = long ? MONTH_LONG_EN[month] : MONTH_NAMES[lang][month];
  const dayLabel = day ? DAYS[day.toLowerCase()][LANG_INDEX[lang] - 1] : "";
  let out =
    lang === "en"
      ? `${dayLabel ? `${dayLabel}, ` : ""}${monthLabel} ${Number(num)}${year ? `, ${year}` : ""}`
      : `${dayLabel ? `${dayLabel} ` : ""}${Number(num)} ${monthLabel}${year ? ` ${year}` : ""}`;
  if (time) out += ` · ${time}`;
  return out;
}

/* --------------------------- Moteur de traduction ------------------------- */

const DECOR_END = /^(.*?[^\s:：→←…·(—–\-])([\s:：→←…·(—–\-]+)$/s;
const DECOR_START = /^([\s(·—–\-]+)(.+)$/s;
const SEPARATORS = [" · ", " — ", " • ", " / ", " – "];

function mirror(decor, lang) {
  // Typographie : pas d'espace avant « : » en anglais ni en arabe.
  const tidy = decor.replace(/^\s+:/, ":");
  return lang === "ar" ? tidy.replace(/→/g, "←") : tidy;
}

function translateCore(text, lang, depth = 0) {
  if (!text || depth > 4) return null;
  const hit = exact[lang].get(text);
  if (hit !== undefined) return hit;

  const word = words[lang].get(text.toLowerCase());
  if (word !== undefined) return word;

  const date = translateDate(text, lang);
  if (date) return date;

  // Décorations : « Motif : », « Voir tout → », « (pièce jointe »…
  const end = DECOR_END.exec(text);
  if (end && end[2].trim()) {
    const inner = translateCore(end[1], lang, depth + 1);
    if (inner !== null) return inner + mirror(end[2], lang);
  }
  const start = DECOR_START.exec(text);
  if (start && start[1].trim()) {
    const inner = translateCore(start[2], lang, depth + 1);
    if (inner !== null) return mirror(start[1], lang) + inner;
  }

  // Modèles paramétrés.
  for (const pattern of compiledPatterns) {
    const match = pattern.regex.exec(text);
    if (!match) continue;
    const values = match.slice(1).map((value) => translateCore(value, lang, depth + 1) ?? value);
    return pattern[lang].replace(/\{(\d)\}/g, (_, index) => values[Number(index)] ?? "");
  }

  // Listes : « Licence 3 · Groupe 1 », « Dr. X — Algorithmique ».
  for (const separator of SEPARATORS) {
    if (!text.includes(separator)) continue;
    const parts = text.split(separator);
    let changed = false;
    const out = parts.map((part) => {
      const translated = translateCore(part.trim(), lang, depth + 1);
      if (translated !== null) changed = true;
      return translated ?? part.trim();
    });
    if (changed) return out.join(separator);
  }

  // « Groupe 2 », « Licence 3 », « Semestre 1 », « Salle B-04 »…
  const tail = /^(.+?) ((?:[A-Z]{1,3}-?)?\d[\w-]{0,5})$/.exec(text);
  if (tail) {
    const head = translateCore(tail[1], lang, depth + 1);
    if (head !== null) return `${head} ${tail[2]}`;
  }
  // « 12 séances », « 3 absences », « 40 places »…
  const lead = /^(\d+(?:[.,]\d+)?(?:\s?%)?) (.+)$/.exec(text);
  if (lead) {
    const rest = translateCore(lead[2], lang, depth + 1);
    if (rest !== null) return `${lead[1]} ${rest}`;
  }

  return null;
}

/** Traduit une chaîne française (espaces de bord conservés). */
export function translatePhrase(text, lang) {
  if (!text || lang === "fr" || !LANG_INDEX[lang]) return text;
  const raw = String(text);
  if (!/[A-Za-zÀ-ÿ]/.test(raw)) return raw;
  const lead = raw.match(/^\s*/)[0];
  const trail = raw.match(/\s*$/)[0];
  const core = normalize(raw);
  const translated = translateCore(core, lang);
  return translated === null ? raw : `${lead}${translated}${trail}`;
}

/* ------------------------------ Couche DOM -------------------------------- */

const ATTRIBUTES = ["placeholder", "title", "aria-label", "alt"];
const SKIP_SELECTOR = '[translate="no"], script, style, textarea, code, pre, [contenteditable="true"]';
const textRecords = new WeakMap();
const attrRecords = new WeakMap();
let activeLang = "fr";
let observer = null;

function skipped(element) {
  return !element || Boolean(element.closest?.(SKIP_SELECTOR));
}

function translateTextNode(node) {
  const value = node.nodeValue;
  let record = textRecords.get(node);
  if (!record || value !== record.out) {
    if (!value || !/[A-Za-zÀ-ÿ]/.test(value)) return;
    if (skipped(node.parentElement)) return;
    record = { src: value, out: value };
  }
  const out = activeLang === "fr" ? record.src : translatePhrase(record.src, activeLang);
  record.out = out;
  textRecords.set(node, record);
  if (node.nodeValue !== out) node.nodeValue = out;
}

function translateAttribute(element, name) {
  const value = element.getAttribute(name);
  if (value === null) return;
  let records = attrRecords.get(element);
  if (!records) {
    records = {};
    attrRecords.set(element, records);
  }
  let record = records[name];
  if (!record || value !== record.out) {
    if (!/[A-Za-zÀ-ÿ]/.test(value) || skipped(element)) return;
    record = { src: value, out: value };
  }
  const out = activeLang === "fr" ? record.src : translatePhrase(record.src, activeLang);
  record.out = out;
  records[name] = record;
  if (value !== out) element.setAttribute(name, out);
}

function translateTree(root) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  if (root.matches?.(SKIP_SELECTOR)) return;
  ATTRIBUTES.forEach((name) => root.hasAttribute(name) && translateAttribute(root, name));
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE && node.matches(SKIP_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
    else ATTRIBUTES.forEach((name) => node.hasAttribute(name) && translateAttribute(node, name));
    node = walker.nextNode();
  }
}

function onMutations(mutations) {
  for (const mutation of mutations) {
    if (mutation.type === "characterData") translateTextNode(mutation.target);
    else if (mutation.type === "attributes") translateAttribute(mutation.target, mutation.attributeName);
    else mutation.addedNodes.forEach((node) => translateTree(node));
  }
}

/** Démarre (une fois) puis applique la langue à toute la page. */
export function applyPageLanguage(lang) {
  activeLang = LANG_INDEX[lang] ? lang : "fr";
  if (typeof document === "undefined" || !document.body) return;
  if (!observer) {
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRIBUTES,
    });
  }
  translateTree(document.body);
}
