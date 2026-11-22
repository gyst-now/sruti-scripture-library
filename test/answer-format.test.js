import assert from 'node:assert/strict';
import test from 'node:test';
import { answerEvidence, citationFreeText, comparisonRequested, formatAnswer } from '../server/answer-format.js';
import { comparisonAnchor } from '../server/comparison-anchor.js';

const passages = [
  { work: 'upanishads', edition: 'first', title: 'Upanishads', passage_position: 1,
    section_ref: 'mundaka-upanishad.3.1', verse_ref: 'mundaka-upanishad.3.1.1', content: 'One bird eats. The other watches without eating.' },
  { work: 'upanishads', edition: 'first', title: 'Upanishads', passage_position: 2,
    section_ref: 'shvetashvatara-upanishad.4', verse_ref: 'shvetashvatara-upanishad.4.6', content: 'One bird eats. The other watches without eating.' },
  { work: 'bhagavata-purana', edition: 'second', title: 'Bhagavata Purana', passage_position: 1,
    section_ref: '1.1', verse_ref: '1.1.1', content: 'This passage links to the translator.' },
];
const { evidence } = answerEvidence(passages);
const options = { comparison: true, namedWorks: ['mundaka-upanishad', 'shvetashvatara-upanishad'], exactGroups: [] };

test('comparisons display only verified excerpts and server-generated links for both works', () => {
  const paragraphs = [
    { text: 'Unsupported symbolism (source 1, span 1)', evidence: ['e1x1', 'e1x2'] },
    { text: 'Unsupported historical assertion', evidence: ['e2x1', 'e2x2'] },
  ];
  const answer = formatAnswer(paragraphs, evidence, passages, options);
  assert.match(answer.answer, /Mundaka Upanishad\n“One bird eats\.” “The other watches without eating\.” \[1\]/);
  assert.match(answer.answer, /Shvetashvatara Upanishad[\s\S]*\[2\]/);
  assert.doesNotMatch(answer.answer, /Unsupported|source 1|e1x1/);
  assert.deepEqual(answer.citations.map(row => row.passage_position), [1, 2]);
  assert.equal(formatAnswer(paragraphs.slice(0, 1), evidence, passages, options), null);
  assert.equal(formatAnswer([paragraphs[0], { evidence: ['e1x2'] }], evidence, passages, options), null);
  assert.equal(formatAnswer([paragraphs[0], { evidence: ['e2x9'] }], evidence, passages, options), null);
  assert.equal(formatAnswer([paragraphs[0], { evidence: ['e3x1'] }], evidence, passages,
    { ...options, namedWorks: ['mundaka-upanishad', 'bhagavata-purana'] }), null);
});

test('only server-generated citation labels reach public answers', () => {
  assert.equal(citationFreeText('The bird eats (source 5, span 1; source 4, span 1).'), 'The bird eats.');
  assert.equal(citationFreeText('The bird eats (e1x1).'), 'The bird eats.');
  assert.equal(citationFreeText('Source #2 says the bird eats.'), '');
  assert.equal(citationFreeText('The bird eats (contexts include source 2).'), '');
  assert.equal(citationFreeText('Evidence e1x2 says the bird eats.'), '');
  assert.equal(citationFreeText('The bird eats【１】.'), '');
  assert.equal(citationFreeText('The Bhagavad Gītā (2.47) discusses action.'), 'The Bhagavad Gītā (2.47) discusses action.');
});

test('a single verse’s simile stays on the ordinary answer path', () => {
  assert.equal(comparisonRequested('What comparison does Krishna use for changing bodies?', ['bhagavad-gita']), false);
  assert.equal(comparisonRequested('How do the two verses differ?', ['bhagavad-gita']), true);
  assert.equal(comparisonRequested('What do the two birds do?', options.namedWorks), true);
});

test('a fruits-of-action comparison uses verified Gītā 2.47 and preserves the other side', () => {
  const gita = 'bhagavad-gita';
  const yoga = 'yoga-sutras';
  const namedWorks = [gita, yoga];
  const query = 'Compare the Gītā’s advice about attachment to the results of action with practice in the Yoga Sūtras.';
  assert.deepEqual(comparisonAnchor(query, namedWorks, []), { work: gita, ref: '2.47' });
  assert.equal(comparisonAnchor(query, namedWorks, [{ work: gita, ref: '2.48' }]), null);
  assert.equal(comparisonAnchor(query, [gita], []), null);
  assert.equal(comparisonAnchor('Compare the Gītā and Yoga Sūtras on concentration.', namedWorks, []), null);

  const makeRow = (work, ref, content) => ({ work, edition: work, verse_ref: ref,
    section_ref: ref.split('.')[0], passage_position: Number(ref.split('.')[1]), content });
  const preferredPassage = makeRow(gita, '2.47', 'Thy business is with the action only, never with its fruits; so let not the fruit of action be thy motive, nor be thou to inaction attached.');
  const rows = [
    makeRow(gita, '5.11', 'Yogis perform action for purification.'), preferredPassage,
    makeRow(yoga, '1.12', 'Their control is by practice and non-attachment.'),
  ];
  const { sources, evidence } = answerEvidence(rows, preferredPassage);
  assert.equal(sources[1].directTopicMatch, true);
  const response = formatAnswer([{ evidence: ['e1x1'] }, { evidence: ['e3x1'] }], evidence, rows,
    { comparison: true, namedWorks, exactGroups: [], preferredPassage });
  assert.deepEqual(response.citations.map(row => row.verse_ref), ['2.47', '1.12']);
  assert.match(response.answer, /never with its fruits/);
  assert.doesNotMatch(response.answer, /purification|e1x1/);
  assert.equal(formatAnswer([{ evidence: ['e1x1'] }], evidence, rows,
    { comparison: true, namedWorks, exactGroups: [], preferredPassage }), null);
});
