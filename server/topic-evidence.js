import { lookup, lookupPassages } from './database.js';
import { includesPassage } from './sources.js';

const saltPassages = {
  work: 'chandogya-upanishad',
  instructions: 'Separate the experiment from its stated point. If both are asked for, explain the method and then give the analogy that the father explicitly draws in the cited passage. Attribute the father’s speech and the narrator’s description accurately.',
  async load() {
    return lookup('chandogya-upanishad', '6.13', null);
  },
  containsKeyEvidence(rows) {
    return rows.some(row => row.verse_ref === 'chandogya-upanishad.6.13.2' &&
      /you do not perceive the True \(Sat\)/i.test(row.content));
  },
};

const healingHerbs = {
  work: 'valmiki-ramayana',
  instructions: 'Keep this episode distinct from other rescues. State exactly which part of the mountain the cited passage says was carried. Use the same episode for why it was taken. Identify the people to be rescued only as specifically as the cited passages do.',
  async load() {
    return lookupPassages('valmiki-ramayana-griffith', [3010, 3013]);
  },
  containsKeyEvidence(rows) {
    return rows.length === 2 && rows.some(row => row.passage_position === 3013 &&
      /mountain rent\s+His huge head/i.test(row.content) && /hid them from his eager eyes/i.test(row.content));
  },
};

const gitaDharma = {
  work: 'bhagavad-gita',
  guide: '/companions/index.html#term-dharma',
  claims: [
    {
      reference: '3.35',
      evidence: /better one['’]s own duty, though destitute of merit, than the duty of another, well discharged/i,
      text: 'The Gītā says it is better to do one’s own duty imperfectly than to do someone else’s duty well.',
    },
    {
      reference: '4.7',
      evidence: /decay of righteousness.*exaltation of unrighteousness.*I Myself come forth/is,
      text: 'Krishna says he comes forth when righteousness declines and unrighteousness rises.',
    },
  ],
  async load() {
    const edition = 'bhagavad-gita-besant-verse-numbered';
    return (await Promise.all(this.claims.map(({ reference }) => lookup(this.work, reference, edition)))).flat();
  },
  containsKeyEvidence(rows) {
    return this.claims.every(({ reference, evidence }) => rows.some(row =>
      row.verse_ref === reference && evidence.test(row.content)));
  },
};

export function focusForQuestion(question, namedWorks) {
  const plain = question.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const namedOrImplied = (work, clue) => namedWorks.length ? namedWorks.length === 1 && namedWorks[0] === work : clue.test(plain);
  if (namedOrImplied(saltPassages.work, /\b(?:upanishad|upanisad|uddalaka|svetaketu|shvetaketu)\b/) &&
      /\bsalt\b/.test(plain) && /\b(?:water|dissolv\w*|experiment|analogy)\b/.test(plain) &&
      /\b(?:father|son|analog\w*|experiment|illustrat\w*|point|teach\w*|sat|self)\b/.test(plain)) return saltPassages;

  if (namedOrImplied(healingHerbs.work, /\bhanuman\b/) &&
      /\b(?:mountain|peak|summit|hill)\b/.test(plain) && /\bherbs?\b/.test(plain) &&
      /\b(?:carr\w*|bring\w*|brought|lift\w*|tore|transport\w*)\b/.test(plain) &&
      !/\b(?:mahodaya|sushen\w*|susen\w*|second|another|different|versions)\b/.test(plain)) return healingHerbs;
  if (namedWorks.length === 1 && namedWorks[0] === gitaDharma.work &&
      /^(?:what does (?:the term )?dharma mean|what is (?:the meaning of )?dharma|(?:define|explain the term) dharma)\s+in\s+(?:the\s+)?(?:bhagavad\s+)?gita(?:\s*,?\s+and how does that help explain duty and righteousness)?[?.]?$/i.test(plain)) return gitaDharma;
  return null;
}

export async function topicEvidence(question, { scope, namedWorks, references, comparison }) {
  if (references.length || comparison) return null;
  const focus = focusForQuestion(question, namedWorks);
  if (!focus) return null;
  const rows = (await focus.load()).filter(row => row.content && includesPassage(scope, row));
  if (!focus.containsKeyEvidence(rows)) return null;
  return { rows, instructions: focus.instructions, claims: focus.claims, guide: focus.guide };
}
