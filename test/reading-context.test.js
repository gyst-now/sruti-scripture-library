import assert from 'node:assert/strict';
import test from 'node:test';
import { answerEvidence, formatAnswer } from '../server/answer-format.js';
import { readingIntent, readingReferences } from '../server/reading-context.js';
import { sourceSelection } from '../server/sources.js';

test('reading questions are routed by their intent', () => {
  assert.equal(readingIntent('What parts of the scriptures are most relevant today?', []), 'relevance');
  assert.equal(readingIntent('What are the most important principles in the scriptures?', []), 'principles');
  assert.equal(readingIntent('What are the major schools of thought and apologists for the scriptures?', []), 'schools');
  assert.equal(readingIntent('What current books explain the scriptures?', []), 'books');
  assert.equal(readingIntent('What are the best hotels near Kurukṣetra?', []), null);
  assert.equal(readingIntent('What current books explain artificial intelligence?', []), null);
});

test('reading recommendations are scoped and cited as external references', () => {
  const scope = sourceSelection({ works: ['katha-upanishad'] });
  const companions = readingReferences('books', scope, []);
  assert.equal(companions.length, 1);
  assert.equal(readingReferences('books', scope, ['bhagavad-gita']).length, 0);
  const { sources, evidence } = answerEvidence([], null, companions);
  const formatted = formatAnswer([
    { text: 'Signe Cohen introduces the older Upaniṣads.', evidence: [sources[0].spans[0].id] },
  ], evidence, [], { comparison: false, namedWorks: [], exactGroups: [], companions });
  assert.equal(formatted.answer, 'Signe Cohen introduces the older Upaniṣads. [1]');
  assert.equal(formatted.citations[0].kind, 'reference');
  assert.equal(formatted.citations[0].url, 'https://academic.oup.com/book/55777');
});
