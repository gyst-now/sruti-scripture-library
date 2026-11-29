import assert from 'node:assert/strict';
import test from 'node:test';
import { focusForQuestion, topicEvidence } from '../server/topic-evidence.js';

test('the salt lesson requires the passage that states the analogy', () => {
  const focus = focusForQuestion('What does the Chāndogya Upanishad illustrate with salt dissolved in water?',
    ['chandogya-upanishad']);
  assert.ok(focus);
  assert.equal(focus.containsKeyEvidence([
    { verse_ref: 'chandogya-upanishad.6.13.1', content: 'Place this salt in water.' },
  ]), false);
  assert.equal(focus.containsKeyEvidence([
    { verse_ref: 'chandogya-upanishad.6.13.2', content: 'You do not perceive the True (Sat), my son; but there indeed it is.' },
  ]), true);
  assert.equal(focusForQuestion('What does the Taittiriya Upanishad illustrate with salt in water?',
    ['taittiriya-upanishad']), null);
});

test('the Hanumān evidence must be from the summit episode', () => {
  const focus = focusForQuestion('Why did Hanumān carry the mountain to bring back the healing herbs?', []);
  assert.ok(focus);
  const episodeStart = { passage_position: 3010, content: 'Save Raghu’s noble sons. To far Himálaya’s summits flee.' };
  assert.equal(focus.containsKeyEvidence([episodeStart, {
    passage_position: 3013,
    content: 'They hid them from his eager eyes. And from the trembling mountain rent\nHis huge head with the life it bore. His burthen through the air conveyed.',
  }]), true);
  assert.equal(focus.containsKeyEvidence([episodeStart, {
    passage_position: 3013, content: 'From its broad base the mount he tore.',
  }]), false);
  assert.equal(focusForQuestion('Why did Hanumān carry Mount Mahodaya for the herbs?', []), null);
});

test('explicit references and comparisons keep their normal evidence route', async () => {
  const question = 'What is the point of the salt and water experiment?';
  const namedWorks = ['chandogya-upanishad'];
  assert.equal(await topicEvidence(question, {
    namedWorks, references: [{ work: namedWorks[0], ref: '6.13.2' }], comparison: false,
  }), null);
  assert.equal(await topicEvidence(question, { namedWorks, references: [], comparison: true }), null);
});

test('the Gītā dharma definition requires evidence for both senses', () => {
  const question = 'What does dharma mean in the Bhagavad Gītā, and how does that help explain duty and righteousness?';
  const named = ['bhagavad-gita'];
  const focus = focusForQuestion(question, named);
  assert.ok(focus);
  const duty = { verse_ref: '3.35', content: "Better one's own duty, though destitute of merit, than the duty of another, well discharged." };
  const righteousness = { verse_ref: '4.7', content: 'Whenever there is decay of righteousness, O Bhârata, and there is exaltation of unrighteousness, then I Myself come forth;' };
  assert.equal(focus.containsKeyEvidence([duty, righteousness]), true);
  assert.equal(focus.containsKeyEvidence([duty]), false);
  assert.equal(focus.containsKeyEvidence([duty, { ...righteousness, verse_ref: '4.8' }]), false);
  assert.equal(focusForQuestion(question, ['bhagavad-gita', 'yoga-sutras']), null);
  assert.equal(focusForQuestion('What does dharma mean in the Bhagavad Gītā 18.47?', named), null);
});
