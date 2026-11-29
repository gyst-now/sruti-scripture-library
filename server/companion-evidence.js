import { readFileSync } from 'node:fs';
import glossary from '../public/companions/glossary.json' with { type: 'json' };
import characters from '../public/companions/characters.json' with { type: 'json' };
import passageIndex from '../public/companions/passages.json' with { type: 'json' };
import { includesPassage } from './sources.js';
import { lookupPassages } from './database.js';

const places = JSON.parse(readFileSync(new URL('../public/companions/places.geojson', import.meta.url), 'utf8'));
const links = new Map(passageIndex.map(passage => [passage.id, passage]));
const entries = [
  ...glossary.map(entry => ({ ...entry, category: 'Glossary', prefix: 'term' })),
  ...characters.map(entry => ({ ...entry, category: 'Character guide', prefix: 'character' })),
  ...places.features.map(({ properties }) => ({ ...properties, category: 'Maps and places', prefix: 'place' })),
];
const associations = {
  narrative_setting: 'Narrative setting',
  traditional_association: 'Traditional association',
  textual_place: 'Textual place',
  river: 'River',
};

const normalized = text => ' ' + text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
const key = (edition, position) => edition + '/' + position;
const intent = /\b(?:context|background|histor\w*|cultur\w*|archaeolog\w*|tradition\w*|custom\w*|ritual\w*|significan\w*|meaning|mean\b|relationship\w*|related to|who\s+(?:is|was|are|were)|where\s+(?:is|was|are|were)|why\b.*\b(?:important|matter\w*)|what\s+(?:is|was|are|were|does)\s+(?:the\s+)?(?:role|meaning|significance)|(?:define|explain the term)\b)/;
const definition = /^\s*(?:what (?:is|are|was|were)|tell me about) (?:the (?:term|concept) )?/;
const unrelated = /\b(?:hotels?|restaurants?|flights?|tickets?|weather|itinerar\w*|shopping|traffic|router|password|wifi|wi fi|stock price|opening hours|fuel price|population|mayor)\b/;
const discipleship = 'bhagavad-gita-besant-verse-numbered--2-7';
const relationship = /\b(?:relationship\w*|related to|teacher\w*|student\w*|disciple\w*|instruct\w*|mentor\w*|guidance)\b/;

function directlyAsked(query, entry, labels) {
  if (entry.prefix === 'place') return Boolean(entry.location_source) &&
    labels.some(label => query.startsWith(' where is' + label) || query.startsWith(' where is the' + label));
  if (entry.prefix === 'character') return labels.some(label =>
    query.startsWith(' who is' + label) || query.startsWith(' who was' + label));
  return labels.some(label => query.startsWith(' define' + label) || query.startsWith(' what is' + label) ||
    (query.startsWith(' what does' + label) && /\bmean\b/.test(query)));
}

function anchorWork(passage) {
  return passage.work === 'upanishads' ? passage.reference.split('.')[0] : passage.work;
}

const indexed = entries.map(entry => ({
  entry,
  name: normalized(entry.name),
  // Generic English aliases may denote entirely different subjects without scripture context.
  aliases: entry.aliases.map(normalized).filter(alias => alias.trim().length > 2),
  passages: entry.passage_ids.map(id => links.get(id)).filter(Boolean),
}));

export function selectCompanions(question, { scope, namedWorks, exactGroups }) {
  const query = normalized(question);
  if (unrelated.test(query)) return [];
  const exactKeys = new Set(exactGroups.flatMap(group => group.selected.map(row => key(row.edition, row.passage_position))));
  const contextual = intent.test(query);
  const opening = query.match(definition);
  const subject = opening ? ' ' + query.slice(opening[0].length) : '';
  if (!contextual && !subject) return [];

  const topic = contextual ? query : subject;
  const matches = label => contextual ? topic.includes(label) : topic.startsWith(label);
  const candidates = indexed.map(item => ({
    ...item, matched: matches(item.name) ? 2 : namedWorks.length && item.aliases.some(matches) ? 1 : 0,
  }));
  const relationshipQuery = !exactKeys.size && namedWorks.length <= 1 && relationship.test(query) &&
    ['krishna', 'arjuna'].every(id => candidates.some(({ entry, matched }) => entry.id === id && matched));
  const referenceOnly = contextual && exactKeys.size && !candidates.some(item => item.matched);
  return candidates.flatMap(({ entry, name, aliases, passages, matched }) => {
    if (!matched && !referenceOnly) return [];
    const relationshipAnchor = relationshipQuery && ['krishna', 'arjuna'].includes(entry.id);
    const connected = passages.filter(passage => includesPassage(scope, { ...passage, section_ref: passage.reference }) &&
      (!namedWorks.length || namedWorks.includes(anchorWork(passage))) &&
      (!exactKeys.size || exactKeys.has(key(passage.edition, passage.position))) &&
      (!relationshipAnchor || passage.id === discipleship));
    if (!connected.length) return [];
    return [{ entry, passages: connected.slice(0, 2), matched,
      relationshipAnchor,
      directTopic: relationshipAnchor || directlyAsked(query, entry, namedWorks.length ? [name, ...aliases] : [name]) }];
  }).sort((a, b) => b.matched - a.matched || b.entry.name.length - a.entry.name.length).slice(0, 3);
}

export async function companionEvidence(question, options, scripture) {
  const selected = selectCompanions(question, options);
  if (!selected.length) return { passages: scripture, companions: [] };

  const rows = new Map(scripture.map(row => [key(row.edition, row.passage_position), row]));
  const missing = new Map();
  for (const { passages } of selected) {
    for (const { edition, position } of passages) {
      if (rows.has(key(edition, position))) continue;
      if (!missing.has(edition)) missing.set(edition, new Set());
      missing.get(edition).add(position);
    }
  }
  const fetched = await Promise.all([...missing].map(([edition, positions]) => lookupPassages(edition, [...positions])));
  for (const row of fetched.flat()) {
    if (row.content && includesPassage(options.scope, row)) rows.set(key(row.edition, row.passage_position), row);
  }
  const companions = selected.flatMap(({ entry, passages, directTopic }) => {
    const anchors = passages.map(passage => key(passage.edition, passage.position)).filter(id => rows.has(id));
    if (!anchors.length) return [];
    return [{
      title: entry.name,
      category: entry.category,
      content: entry.description,
      association: associations[entry.association] ?? null,
      url: '/companions/index.html#' + entry.prefix + '-' + entry.id,
      location_source: entry.location_source?.startsWith('https://') ? entry.location_source : null,
      anchors,
      directTopic,
    }];
  });
  const target = links.get(discipleship);
  const candidate = selected.some(item => item.relationshipAnchor) && target
    ? rows.get(key(target.edition, target.position))
    : null;
  const relationshipPassage = /\bI am thy disciple\b[^.!?]*\bteach me\b/i.test(candidate?.content ?? '') ? candidate : null;
  return { passages: [...rows.values()], companions, relationshipPassage };
}
