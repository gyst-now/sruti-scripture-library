import catalog from '../public/catalog.json' with { type: 'json' };

const aliases = {
  'bhagavad-gita': 'bhagavad[- ]?gita|gita',
  'rigveda': 'rig[ -]?veda',
  'samaveda': 'sama[ -]?veda',
  'atharvaveda': 'atharva[ -]?veda',
  'white-yajurveda': '(?:white|shukla|sukla) yajur[ -]?veda',
  'black-yajurveda': '(?:black|krishna|krsna) yajur[ -]?veda',
  'yoga-sutras': 'yoga[- ]sutras?',
  'brahma-sutras': '(?:brahma|vedanta)[- ]sutras?',
  'mandukya-karika': '(?:gaudapada(?:[’\x27]s)? )?mandukya karika|gaudapada(?:[’\x27]s)? karika',
  'valmiki-ramayana': '(?:valmiki )?ramayana',
  'bhagavata-purana': 'bhagavata purana|(?:srimad )?bhagavatam',
  'devi-mahatmya': 'devi mahatmya|markandeya purana',
  'shatapatha-brahmana': '(?:shatapatha|satapatha) brahmana',
  'brihadaranyaka-upanishad': '(?:brihadaranyaka|brhadaranyaka)(?: upanishad)?',
  'shvetashvatara-upanishad': '(?:shvetashvatara|svetasvatara)(?: upanishad)?',
  'isha-upanishad': '(?:isha|isa)(?: upanishad)?',
};

const names = catalog.map(({ work, title }) => {
  const pattern = aliases[work] ?? (work.endsWith('-upanishad')
    ? work.replace('-upanishad', '(?: upanishad)?')
    : work.replaceAll('-', ' '));
  return { work, title, pattern: new RegExp('\\b(?:' + pattern + ')\\b', 'g') };
});
const titles = new Map(names.map(({ work, title }) => [work, title]));
const number = String.raw`\d{1,9}(?:\s*[.:]\s*\d{1,9}){0,3}`;
const label = '(?:verses?|sutras?|mantras?|hymns?|chapters?|cantos?|sections?|books?)';
const qualified = new RegExp(
  String.raw`\b(?:chapter|canto|book)\s+(\d{1,9})\s*[,;]?\s*(?:verse|sutra|chapter|hymn)\s+(\d{1,9})\b|\b` +
  label + String.raw`\s+(?:no\.\s*)?(` + number + String.raw`)\b`, 'g');
const following = new RegExp(String.raw`^\s*(?:[,#(]\s*)?(?:` + label +
  String.raw`\s+(?:no\.\s*)?)?(` + number + String.raw`)\b`);
const dotted = new RegExp(String.raw`\b` + number.replace('{0,3}', '{1,3}') + String.raw`\b`, 'g');
const nextReference = new RegExp(String.raw`^\s*(?:[-–—]|\bthrough\b|\bto\b|,|\band\b)\s*(` + number + String.raw`)\b`);

function normalizedReference(value) {
  return value.split(/[.:]/).map(part => String(Number(part))).join('.');
}

export function questionReferences(question, scope) {
  const plain = question.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\bupanisads?\b/g, text => text.replace('nis', 'nish'));
  const mentions = names.flatMap(({ work, pattern }) => [...plain.matchAll(pattern)]
    .map(match => ({ work, start: match.index, end: match.index + match[0].length })))
    .sort((a, b) => a.start - b.start || b.end - a.end)
    .filter((mention, index, all) => !all.slice(0, index).some(earlier => earlier.end > mention.start));
  const works = [...new Set(mentions.map(({ work }) => work))];
  const selected = scope ? [...scope.works, ...scope.upanishads] : [];
  const onlyWork = works.length === 1 ? works[0] : null;
  const references = new Map();
  const labeled = [...plain.matchAll(qualified)];
  const standalone = plain.match(new RegExp('^\\s*(' + number + ')\\s*[?!.]?\\s*$'))?.[1];
  const referenceLead = /^(?:\s*|(?:what does|explain|read|quote|look up|find|in)\s+(?:the\s+)?)$/;
  const unqualified = labeled.find(match => referenceLead.test(plain.slice(0, match.index)));

  function add(work, reference) {
    const ref = normalizedReference(reference);
    references.set(work + '/' + ref, { work, ref, label: titles.get(work) + ' ' + ref });
  }

  function addFollowing(work, reference, after) {
    add(work, reference);
    for (let match = after.match(nextReference); match; match = after.match(nextReference)) {
      const next = match[1];
      if (/^\d{4,}$/.test(next) && !/[-–—]/.test(after.trim()[0])) break;
      const prefix = normalizedReference(reference).split('.').slice(0, -1);
      add(work, /^[0-9]+$/.test(next) ? [...prefix, next].join('.') : next);
      after = after.slice(match[0].length);
    }
  }

  for (const mention of mentions) {
    const after = plain.slice(mention.end);
    const explicit = labeled.find(match =>
      match.index >= mention.end && /^[\s,(]*$/.test(plain.slice(mention.end, match.index)));
    if (explicit) {
      addFollowing(mention.work, explicit[3] ?? explicit[1] + '.' + explicit[2],
        plain.slice(explicit.index + explicit[0].length));
    } else {
      const match = after.match(following);
      // An immediate bare year is more likely historical context than a verse.
      if (match && !/^\d{4,}$/.test(match[1])) addFollowing(mention.work, match[1], after.slice(match[0].length));
    }
  }
  if (onlyWork) {
    for (const match of labeled) add(onlyWork, match[3] ?? match[1] + '.' + match[2]);
  }
  const numbered = [...plain.matchAll(dotted)];
  for (const match of numbered) {
    const end = match.index + match[0].length;
    const beforeName = mentions.find(mention => mention.start >= end &&
      /^[\s,)]*(?:in|of|from)\s+(?:the\s+)?$/.test(plain.slice(end, mention.start)));
    const afterName = mentions.findLast(mention => mention.end <= match.index);
    const between = afterName ? plain.slice(afterName.end, match.index) : '';
    const linkedToWork = between.length <= 80 && /\b(?:in|at)\s+$/.test(between) &&
      !/\b(?:published|printed|dated|time|page|edition)\b/.test(between);
    const named = beforeName ?? (linkedToWork ? afterName : null);
    if (named) addFollowing(named.work, match[0], plain.slice(end));
  }

  const bare = numbered.find(match => referenceLead.test(plain.slice(0, match.index)) &&
    /^\s*(?:[?,.]|$|say\b|mean\b|teach\b)/.test(plain.slice(match.index + match[0].length)));
  const implicit = unqualified ? unqualified[3] ?? unqualified[1] + '.' + unqualified[2] : standalone ?? bare?.[0];
  if (!works.length && selected.length === 1 && implicit) add(selected[0], implicit);
  const needsSource = !works.length && selected.length !== 1 && Boolean(implicit);

  const retrievalWork = works.length === 1 ? works[0] : null;
  return {
    references: [...references.values()],
    needsSource,
    namedWorks: works,
    work: retrievalWork?.endsWith('-upanishad') && retrievalWork !== 'mandukya-upanishad'
      ? 'upanishads' : retrievalWork,
  };
}
