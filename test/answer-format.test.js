import assert from 'node:assert/strict';
import test from 'node:test';
import { answerEvidence, citationFreeText, comparisonRequested, formatAnswer } from '../server/answer-format.js';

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
