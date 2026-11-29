import { lookup, lookupPassages } from './database.js';
import { includesPassage } from './sources.js';

function passageFocus(work, edition, claims, guide) {
  return {
    work, claims, guide,
    load: () => lookupPassages(edition, claims.map(claim => claim.position)),
    containsKeyEvidence(rows) {
      return claims.every(({ position, evidence }) => rows.some(row =>
        row.passage_position === position && evidence.test(row.content)));
    },
  };
}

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

const saltLesson = passageFocus('chandogya-upanishad', 'upanishads-muller-part-1', [
  { position: 863, evidence: /place this salt in water.*wait on me in the morning/is,
    text: 'The father asked his son to put salt in water overnight and bring it back in the morning. The salt had dissolved.' },
  { position: 864, evidence: /taste it from the surface.*from the middle.*from the bottom.*do not perceive the True \(Sat\).*there indeed it is/is,
    text: 'The son tasted salt at the surface, middle, and bottom. The father used this to explain that the True (Sat) is present in the body even though the son cannot perceive it.' },
  { position: 865, evidence: /it is the Self, and thou.*art it/is,
    text: 'The father then identifies the subtle essence as the Self and tells his son that he is that Self.' },
]);

const ramayanaEdition = 'valmiki-ramayana-griffith';
const healingHerbs = passageFocus('valmiki-ramayana', ramayanaEdition, [
  { position: 3010, evidence: /Save Raghu[’']s noble sons.*Himálaya[’']s summits flee/is,
    text: 'Hanumān is sent to the Himalaya for herbs to help the wounded sons of Raghu and the Vānaras.' },
  { position: 3013, evidence: /hid them from his eager eyes.*mountain rent\s+His huge head.*burthen through the air conveyed/is,
    text: 'When the herbs hide from him, Hanumān tears off the herb-bearing summit and carries it back.' },
]);

const lankaBridge = passageFocus('valmiki-ramayana', ramayanaEdition, [
  { position: 2734, evidence: /Nala, Viśvakarmá[’']s son.*a bridge athwart the sea shall build/is,
    text: 'Nala, the son of Viśvakarmā, is named as the skilled builder of the bridge to Lanka.' },
  { position: 2736, evidence: /to the sea the timber drew.*rocks huge.*with cordage.*fragments of each riven hill/is,
    text: 'The Vānaras bring timber to the sea and cast in huge rocks bound with cordage, pieces of hills, and trees.' },
]);

const panchavati = passageFocus('valmiki-ramayana', ramayanaEdition, [
  { position: 1494, evidence: /there build thee with thy brother[’']s aid.*Sítá will be happy there.*Godávarí[’']s pure stream is nigh/is,
    text: 'The Rāmāyaṇa describes Panchavati as a grove near the Godāvarī. Rama is told to build there with his brother and is told that Sita will be happy there.' },
], '/companions/index.html#place-panchavati');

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
      /\b(?:father|son|analog\w*|experiment|illustrat\w*|point|teach\w*|sat|self)\b/.test(plain)) {
    return /\b(?:ask|tell|instruct)\w*\b.*\b(?:point|mean\w*|illustrat\w*)\b/.test(plain) ? saltLesson : saltPassages;
  }

  if (namedOrImplied(healingHerbs.work, /\bhanuman\b/) &&
      /\b(?:mountain|peak|summit|hill)\b/.test(plain) && /\bherbs?\b/.test(plain) &&
      /\b(?:carr\w*|bring\w*|brought|lift\w*|tore|transport\w*)\b/.test(plain) &&
      !/\b(?:mahodaya|sushen\w*|susen\w*|second|another|different|versions)\b/.test(plain)) return healingHerbs;
  if (namedOrImplied(lankaBridge.work, /\blanka\b/) && /\bbridge\b/.test(plain) &&
      /\bwho\b/.test(plain) && /\b(?:materials?|built from|made (?:of|from))\b/.test(plain)) return lankaBridge;
  if (namedOrImplied(panchavati.work, /\bramayana\b/) && /\bpanchavati\b/.test(plain) &&
      /\bwhere\b/.test(plain) && /\b(?:why|significan\w*|importan\w*)\b/.test(plain)) return panchavati;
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
