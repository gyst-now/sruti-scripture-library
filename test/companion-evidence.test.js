import assert from 'node:assert/strict';
import test from 'node:test';
import { answerEvidence, formatAnswer } from '../server/answer-format.js';
import { companionEvidence, selectCompanions } from '../server/companion-evidence.js';
import { sourceSelection } from '../server/sources.js';

const gita = 'bhagavad-gita';
const book = 'bhagavad-gita-besant-verse-numbered';
const open = { scope: null, namedWorks: [gita], exactGroups: [] };
const question = 'Why is Kurukṣetra significant in the opening of the Bhagavad Gita?';
const passage = (ref, position, content) => ({
  work: gita, edition: book, passage_position: position, section_ref: '1', verse_ref: ref, content,
});
const opening = passage('1.1', 1, 'The two armies assembled on the field of Kuru.');
const another = passage('1.2', 2, 'Another scripture passage.');

test('context is selected for linked scripture topics in each companion category', () => {
  assert.equal(selectCompanions(question, open)[0].entry.id, 'kurukshetra');
  assert.ok(selectCompanions('What does dharma mean in the Bhagavad Gita?', open)
    .some(({ entry }) => entry.id === 'dharma'));
  assert.ok(selectCompanions('Who is Arjuna in the Bhagavad Gita?', open)
    .some(({ entry }) => entry.id === 'arjuna'));
  assert.ok(selectCompanions('What is dharma?', { ...open, namedWorks: [] })
    .some(({ entry }) => entry.id === 'dharma'));
});

test('travel questions, unrelated references, and excluded sources get no companion context', () => {
  for (const prompt of [
    'What hotels near Kurukshetra are best?',
    'What is the weather in Kurukshetra where the Gita takes place?',
    'What is the best neighborhood in Kurukshetra?',
    'What does Bhagavad Gita 2.47 say about the fruits of action?',
  ]) assert.deepEqual(selectCompanions(prompt, open), []);
  assert.deepEqual(selectCompanions(question, { ...open,
    scope: sourceSelection({ works: ['rigveda'] }),
  }), []);
  assert.deepEqual(selectCompanions(question, { ...open, exactGroups: [{ selected: [another] }] }), []);
  assert.ok(selectCompanions('What is the context of Bhagavad Gita 1.1?', {
    ...open, exactGroups: [{ selected: [opening] }],
  }).some(({ entry }) => entry.id === 'kurukshetra'));
});

test('a companion citation requires a linked scripture citation on the same paragraph', async () => {
  const { passages, companions } = await companionEvidence(question, open, [opening, another]);
  const { sources, evidence } = answerEvidence(passages, null, companions);
  assert.deepEqual(sources[2].linkedEvidence, ['e1x1']);
  const options = { namedWorks: [gita], exactGroups: [], companions, comparison: false };
  const scripture = { text: 'The armies gather on the field of Kuru.', evidence: ['e1x1'] };
  const context = { text: 'The map proves the battle happened.', evidence: ['e1x1', 'e3x1'] };
  const accepted = formatAnswer([scripture, context], evidence, passages, options);
  assert.match(accepted.answer, /Context\n.*modern reference point for Kurukshetra in Haryana\. \[1\] \[2\]/);
  assert.doesNotMatch(accepted.answer, /proves the battle happened/);
  assert.equal(accepted.citations[1].url, '/companions/index.html#place-kurukshetra');
  assert.equal(accepted.citations[1].kind, 'companion');
  assert.equal(accepted.citations[1].anchors, undefined);
  assert.equal(accepted.citations[1].association, 'Narrative setting');
  assert.match(accepted.citations[1].location_source, /^https:\/\//);
  for (const IDs of [['e3x1'], ['e2x1', 'e3x1']]) {
    const rejected = formatAnswer([scripture, { ...context, evidence: IDs }], evidence, passages, options);
    assert.equal(rejected.answer, 'The armies gather on the field of Kuru. [1]');
    assert.equal(rejected.citations.length, 1);
  }
});

test('direct location questions can display the linked guide note alongside a cited scripture answer', async () => {
  const question = 'Where is Kurukṣetra, and why does it matter in the Bhagavad Gita?';
  const { passages, companions } = await companionEvidence(question, open, [opening, another]);
  const { evidence } = answerEvidence(passages, null, companions);
  const options = { namedWorks: [gita], exactGroups: [], companions, comparison: false };
  const direct = formatAnswer([{ text: 'The armies gather on the field of Kuru.', evidence: ['e1x1'] }], evidence, passages, options);
  assert.match(direct.answer, /modern reference point for Kurukshetra in Haryana\. \[1\] \[2\]/);
  assert.equal(direct.citations[1].directTopic, undefined);
  const unlinked = formatAnswer([{ text: 'An unrelated reference.', evidence: ['e2x1'] }], evidence, passages, options);
  assert.equal(unlinked.citations.length, 1);
});

test('direct definitions and character questions identify the requested guide', () => {
  for (const [question, id] of [
    ['What does dharma mean in the Bhagavad Gita?', 'dharma'],
    ['Who is Arjuna in the Bhagavad Gita?', 'arjuna'],
  ]) {
    assert.ok(selectCompanions(question, open).some(candidate => candidate.entry.id === id && candidate.directTopic));
  }
});

test('Krishna and Arjuna’s relationship uses the shared evidence in Gita 2.7', async () => {
  const question = 'Who is Arjuna in the Bhagavad Gita, and what is his relationship to Krishna?';
  const section = '2.7';
  const expected = selectCompanions(question, open);
  assert.deepEqual(expected.map(({ entry }) => entry.id).sort(), ['arjuna', 'krishna']);
  assert.ok(expected.every(row => row.passages.length === 1 && row.passages[0].reference === section));
  const source = expected[0].passages[0];
  const row = passage(section, source.position, 'I am Thy disciple, suppliant to Thee; teach me.');
  const result = await companionEvidence(question, open, [row]);
  assert.equal(result.relationshipPassage, row);
  const { evidence } = answerEvidence(result.passages, row, result.companions);
  const formatted = formatAnswer([{ text: 'Arjuna asks Krishna to teach him.', evidence: ['e1x1'] }],
    evidence, result.passages, { ...open, exactGroups: [[row]], companions: result.companions, comparison: false });
  assert.equal(formatted.citations[0].verse_ref, section);
  assert.match(formatted.answer, /disciple|teach/);
  assert.equal(formatted.citations[1].kind, 'companion');
});
