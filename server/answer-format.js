import { publicPassage } from './database.js';
import catalog from '../public/catalog.json' with { type: 'json' };

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const titles = new Map(catalog.map(({ work, title }) => [work, title]));
const internalId = String.raw`\be\d+x\d+\b`;
const numberedLabel = String.raw`\b(?:sources?|spans?|evidence|passages?)(?:[\s_-]+(?:ids?|numbers?|no\.?))?[\s_:#-]*\d+`;
const internalLabel = new RegExp(internalId + '|' + numberedLabel + String.raw`|[\[【〔]\s*\d+(?:\s*[,–-]\s*\d+)*\s*[\]】〕]`, 'i');
const labelGroup = new RegExp(
  String.raw`\s*\(\s*(?:` + internalId + '|' + numberedLabel + String.raw`)[\d\s_,.:;#x–-]*(?:(?:sources?|spans?|evidence|passages?|ids?|numbers?)\b[\d\s_,.:;#x–-]*|e\d+x\d+\b[\s,;]*)*\)`,
  'gi',
);

export function citationFreeText(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(labelGroup, '').trim();
  return internalLabel.test(text.normalize('NFKC')) ? '' : text;
}

export function comparisonRequested(question, namedWorks) {
  return namedWorks.length > 1 ||
    /^(?:please\s+)?(?:compare|contrast)\b|\b(?:differences?|similarities?)\s+between\b|\b(?:compare with|differ from|have in common)\b|\bhow\s+(?:do|does|did|are|were)\b[^?]*\b(?:compare|differ|similar|different)\b/i.test(question);
}

function excerptSpans(row) {
  const excerpt = row.content.slice(0, 1600).replace(/\s+/gu, ' ').trim();
  const bilingual = row.verse_ref && excerpt.length <= 700 &&
    /\p{Script=Devanagari}/u.test(excerpt) && /\n\s*\d+[.]\s*\p{Script=Latin}/u.test(row.content);
  if (bilingual) return [excerpt];
  return [...segmenter.segment(excerpt)].map(({ segment }) => segment.trim());
}

export function answerEvidence(passages, preferredPassage, companions = []) {
  const evidence = new Map();
  const sources = passages.map((row, index) => ({
    work: titles.get(workKey(row)) ?? row.title,
    reference: row.verse_ref || row.section_ref,
    translation: row.edition_label,
    quotable: row.work !== 'bhagavata-purana',
    ...(row === preferredPassage ? { directTopicMatch: true } : {}),
    spans: excerptSpans(row).map((text, offset) => {
        const span = { id: 'e' + (index + 1) + 'x' + (offset + 1), text };
        evidence.set(span.id, { text: span.text, index });
        return span;
      }),
  }));
  for (const [offset, companion] of companions.entries()) {
    const index = passages.length + offset;
    const id = 'e' + (index + 1) + 'x1';
    evidence.set(id, { text: companion.content, index });
    sources.push({
      kind: companion.kind ?? 'companion',
      title: companion.title,
      category: companion.category,
      association: companion.association,
      linkedEvidence: passages.flatMap((row, index) => companion.anchors?.includes(row.edition + '/' + row.passage_position)
        ? sources[index].spans.map(span => span.id) : []),
      spans: [{ id, text: companion.content }],
    });
  }
  return { sources, evidence };
}

function workKey(row) {
  return row.work === 'upanishads' ? row.section_ref.split('.')[0] : row.work;
}

function comparisonBlock(items, passages) {
  const indexes = [...new Set(items.map(item => item.index))];
  if (indexes.length > 2 || items.length > 3 || indexes.some(index => !publicPassage(passages[index]).content)) return '';
  const first = passages[indexes[0]];
  if (indexes.some(index => workKey(passages[index]) !== workKey(first) || passages[index].edition !== first.edition)) return '';
  const title = titles.get(workKey(first)) ?? first.title;
  const quotes = items.map(({ text }) => text
    .replace(/\s*\[\d+\]\s*/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trim());
  if (quotes.some(quote => !quote) || quotes.join(' ').length > 850) return '';
  const text = title + '\n' + quotes.map(quote => '“' + quote + '”').join(' ');
  const clean = citationFreeText(text);
  return clean ? { text: clean, sources: indexes } : null;
}

function comparisonBlocks(paragraphs, evidence, passages, namedWorks, preferredPassage) {
  const groups = new Map();
  for (const paragraph of paragraphs) {
    if (!Array.isArray(paragraph?.evidence) || !paragraph.evidence.length) return [];
    for (const id of new Set(paragraph.evidence)) {
      const item = evidence.get(id);
      if (!item) return [];
      const row = passages[item.index];
      const work = workKey(row);
      if (!publicPassage(row).content || (namedWorks.length > 1 && !namedWorks.includes(work))) continue;
      // Group by source identity rather than letting a model-written paragraph assign attribution.
      const key = namedWorks.length > 1 ? work : work + '/' + paragraph.evidence[0];
      const group = groups.get(key) ?? [];
      const first = group[0] && passages[group[0].index];
      if (!first || (row.edition === first.edition && group.length < 3 &&
        new Set([...group.map(item => item.index), item.index]).size <= 2)) {
        if (!group.includes(item)) group.push(item);
      }
      groups.set(key, group);
    }
  }
  // Use the verified verse for a curated topic when both sides have usable evidence.
  if (preferredPassage && namedWorks.length > 1 && groups.has(workKey(preferredPassage))) {
    const index = passages.indexOf(preferredPassage);
    if (index >= 0) groups.set(workKey(preferredPassage), [{ index, text: preferredPassage.content.replace(/\s+/g, ' ').trim() }]);
  }
  return [...groups.values()].map(items => comparisonBlock(items, passages)).filter(Boolean);
}

export function formatAnswer(paragraphs, evidence, passages, { comparison, namedWorks, exactGroups, preferredPassage, companions = [], reading }) {
  if (!Array.isArray(paragraphs) || !paragraphs.length || paragraphs.length > 4) return null;
  const ordinary = [];
  const contextual = [];
  for (const paragraph of paragraphs) {
    if (!Array.isArray(paragraph?.evidence) || !paragraph.evidence.length) return null;
    const items = [...new Set(paragraph.evidence)].map(id => evidence.get(id));
    if (items.some(item => !item)) return null;
    const companionItems = items.filter(item => item.index >= passages.length &&
      companions[item.index - passages.length].kind !== 'reference');
    if (!companionItems.length && comparison) {
      ordinary.push(paragraph);
      continue;
    }
    const sources = [...new Set(items.map(item => item.index))];
    if (!companionItems.length) {
      if (reading === 'principles' || reading === 'relevance') {
        if (sources.length !== 1 || sources[0] >= passages.length || items.length > 2 ||
            ordinary.some(block => block.sources.includes(sources[0]))) continue;
        const quoted = comparisonBlock(items, passages);
        if (!quoted) continue;
        if (reading === 'relevance') {
          const application = citationFreeText(paragraph.text);
          if (!application) continue;
          quoted.text += '\nOne possible application today is to ' + application[0].toLowerCase() +
            application.slice(1).replace(/[.!?]+$/, '') + '.';
        }
        ordinary.push(quoted);
        if (ordinary.length === 3) break;
        continue;
      }
      const text = citationFreeText(paragraph.text);
      if (!text) return null;
      ordinary.push({ text, sources });
      continue;
    }
    const anchors = new Map(items.filter(item => item.index < passages.length).map(({ index }) => {
      const row = passages[index];
      return [row.edition + '/' + row.passage_position, index];
    }));
    for (const { index } of companionItems) {
      const companion = companions[index - passages.length];
      const linked = companion.anchors.find(anchor => anchors.has(anchor));
      if (!linked || contextual.some(paragraph => paragraph.sources.includes(index))) continue;
      contextual.push({ text: 'Context\n' + companion.content, sources: [anchors.get(linked), index] });
    }
  }
  const checked = comparison ? comparisonBlocks(ordinary, evidence, passages, namedWorks, preferredPassage) : ordinary;
  if (!checked.length && !contextual.length) return null;
  const ordinaryPassages = [...new Set(checked.flatMap(paragraph => paragraph.sources))].map(index => passages[index]);
  if (comparison && (checked.length < 2 || ordinaryPassages.length < 2 ||
    checked.some((paragraph, index) => !paragraph.sources.some(source =>
      !checked.some((other, otherIndex) => otherIndex !== index && other.sources.includes(source)))) ||
    namedWorks.some(work => !ordinaryPassages.some(row => workKey(row) === work)))) return null;
  // A directly requested note can supplement an answer that cites its linked passage.
  const coveredCategories = new Set(contextual.flatMap(paragraph => paragraph.sources)
    .filter(index => index >= passages.length).map(index => companions[index - passages.length].category));
  for (const [offset, companion] of companions.entries()) {
    const index = passages.length + offset;
    if (!companion.directTopic || coveredCategories.has(companion.category)) continue;
    const linked = ordinaryPassages.find(row => companion.anchors.includes(row.edition + '/' + row.passage_position));
    if (!linked) continue;
    contextual.push({
      text: 'Context\n' + companion.content,
      sources: [passages.indexOf(linked), index],
    });
    coveredCategories.add(companion.category);
  }
  checked.push(...contextual);
  const used = [...new Set(checked.flatMap(paragraph => paragraph.sources))];
  const citedPassages = used.filter(index => index < passages.length).map(index => passages[index]);
  const citedKeys = new Set(citedPassages.map(row => row.edition + '/' + row.passage_position));
  if (exactGroups.some(rows => !rows.some(row => citedKeys.has(row.edition + '/' + row.passage_position)))) return null;
  return {
    answer: checked.map(({ text, sources }) => text + ' ' +
      sources.map(index => '[' + (used.indexOf(index) + 1) + ']').join(' ')).join('\n\n'),
    citations: used.map(index => {
      if (index < passages.length) return publicPassage(passages[index]);
      const { anchors, directTopic, ...entry } = companions[index - passages.length];
      return { ...entry, kind: entry.kind ?? 'companion' };
    }),
  };
}
