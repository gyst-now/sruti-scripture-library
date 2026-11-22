import assert from 'node:assert/strict';
import test from 'node:test';
import { answerEvidence, formatAnswer } from '../server/answer-format.js';
import { directReferenceEvidence } from '../server/reference-evidence.js';

const work = 'taittiriya-upanishad';
const reference = { work, ref: '2.1' };
const question = 'According to Taittiriya Upanishad 2.1, what comes from the Self first, and what comes from that?';
const contents = [
  'Second Vallī',
  'The chapter on bliss',
  'May we work together.',
  'First Anuvāka',
  'He who knows Brahman attains the highest.',
  'He who knows Brahman enjoys all blessings.',
  'From that Self sprang ether; from ether air; from air fire.',
  'This is his right arm.',
  'On this there is also the following śloka.',
];
const section = contents.map((content, index) => ({
  work: 'upanishads', edition: 'test-edition', section_ref: work + '.2.1', verse_ref: null,
  passage_position: index + 1, content,
}));

test('a short referenced prose section supplies the middle passage and permits citing it', () => {
  const groups = [{ reference, selected: section }];
  const passages = directReferenceEvidence(question, groups);
  assert.deepEqual(passages, section);
  const { evidence } = answerEvidence(passages);
  const result = formatAnswer([{ text: 'Ether came from the Self. Air came from ether.', evidence: ['e7x1'] }],
    evidence, passages, { comparison: false, namedWorks: [work], exactGroups: [section] });
  assert.deepEqual(result.citations.map(row => row.passage_position), [7]);
});

test('long sections and questions requiring surrounding context still use ranked retrieval', () => {
  const more = [...section, ...section.slice(0, 2)];
  assert.deepEqual(directReferenceEvidence(question, [{ reference, selected: more }]), []);
  assert.deepEqual(directReferenceEvidence('What happens after Taittiriya Upanishad 2.1?',
    [{ reference, selected: section }]), []);
});

test('a verse reference still uses the verse before any section context', () => {
  const verse = { ...section[6], verse_ref: work + '.2.1' };
  assert.deepEqual(directReferenceEvidence(question, [{ reference, selected: [...section, verse] }]), [verse]);
});
