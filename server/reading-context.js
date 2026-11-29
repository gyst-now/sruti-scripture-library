import { lookupPassages } from './database.js';
import { includesPassage } from './sources.js';

const vedanta = ['bhagavad-gita', 'brahma-sutras', 'upanishads'];
const vedic = [...vedanta, 'rigveda', 'samaveda', 'white-yajurveda', 'black-yajurveda', 'atharvaveda', 'yoga-sutras'];
const schools = [
  {
    works: vedic, title: 'The six Vedic schools', category: 'Academic reference',
    url: 'https://plato.stanford.edu/archives/sum2023/entries/epistemology-india/',
    content: 'The six classical Vedic schools in a common classification are Nyāya, Vaiśeṣika, Sāṃkhya, Yoga, Mīmāṃsā, and Vedānta. This classification is a way to discuss Vedic schools within the wider landscape of Indian philosophy.',
  },
  {
    works: vedanta, title: 'Śaṅkara and Advaita Vedānta', category: 'Academic reference',
    url: 'https://plato.stanford.edu/entries/shankara/',
    content: 'Śaṅkara is a major interpreter of Advaita Vedānta, a nondual tradition. The Upaniṣads, Bhagavad Gītā, and Brahma Sūtras are its three canonical sources. His commentaries interpret these texts from a nondual perspective.',
  },
  {
    works: vedanta, title: 'Rāmānuja and Madhva', category: 'Academic reference',
    url: 'https://plato.stanford.edu/archives/spr2017/entries/concepts-god/',
    content: 'Rāmānuja represents Viśiṣṭādvaita (qualified nondualism) and Madhva founded Dvaita (dualism). They are both Vaiṣṇava Vedānta interpreters who share scriptural sources while disagreeing on how God and individual selves are related.',
  },
  {
    works: vedanta, title: 'Swami Vivekananda', category: 'Institutional biography',
    url: 'https://vedanta.org/our-teachers/swami-vivekananda/',
    content: 'Vivekananda was a modern-era public teacher of practical Vedānta. He spoke at the 1893 Parliament of Religions in Chicago and lectured in the United States and Europe.',
  },
];

const books = [
  {
    works: ['bhagavad-gita'], title: 'The Bhagavad Gita', category: 'Translator’s organization',
    url: 'https://www.easwaran.org/store/the-bhagavad-gita/',
    content: 'Eknath Easwaran’s English translation of the Bhagavad Gītā is a starting point for a reader who wants readable prose and introductory material.',
  },
  {
    works: ['upanishads'], title: 'The Classical Upaniṣads: A Guide', category: 'Publisher',
    url: 'https://academic.oup.com/book/55777',
    content: 'Signe Cohen, The Classical Upaniṣads: A Guide (Oxford University Press, 2024). A general-reader guide to the older Upaniṣads, their historical setting, and ideas such as ātman, brahman, karma, and liberation.',
  },
  {
    works: ['rigveda'], title: 'The Rigveda', category: 'Publisher',
    url: 'https://academic.oup.com/book/33632',
    content: 'Joel P. Brereton and Stephanie W. Jamison, The Rigveda (Oxford University Press, 2020). An introduction to the hymns, their poetry, gods, ritual, and historical context.',
  },
  {
    works: ['bhagavad-gita'], title: 'The Bhagavad Gita: A Biography', category: 'Publisher',
    url: 'https://press.princeton.edu/books/hardcover/9780691139968/the-bhagavad-gita',
    content: 'Richard H. Davis, The Bhagavad Gita: A Biography (Princeton University Press, 2014). A history of the text and how its interpretations and audiences have changed over time.',
  },
  {
    works: ['yoga-sutras'], title: 'The Yoga Sutras of Patañjali', category: 'Publisher',
    url: 'https://us.macmillan.com/books/9780865477360/theyogasutrasofpatanyjali/',
    content: 'Edwin F. Bryant, The Yoga Sutras of Patañjali (North Point Press, 2009). A verse-by-verse edition with Sanskrit, transliteration, English translation, and commentary drawing on classical interpreters.',
  },
];

const examples = [
  ['bhagavad-gita', 'bhagavad-gita-besant-verse-numbered', [94, 154]],
  ['yoga-sutras', 'yoga-sutras-vivekananda', [240]],
  ['katha-upanishad', 'upanishads-muller-part-2', [100, 101]],
  ['chandogya-upanishad', 'upanishads-muller-part-1', [864, 865]],
  ['isha-upanishad', 'upanishads-muller-part-1', [2446]],
];

const applications = new Map([
  ['bhagavad-gita-besant-verse-numbered/94', 'set a goal for the care you put into a task even when the outcome is uncertain'],
  ['bhagavad-gita-besant-verse-numbered/154', 'make time for a responsibility you have already accepted before taking on someone else’s'],
  ['yoga-sutras-vivekananda/240', 'practice truthfulness by correcting an error you notice in your own public statement'],
  ['upanishads-muller-part-2/100', 'use the chariot image to reflect on the different roles of attention, judgment, and the body when making a decision'],
  ['upanishads-muller-part-2/101', 'notice which sights or sounds draw your attention during a routine task'],
  ['upanishads-muller-part-1/864', 'try the saltwater experiment as a starting point for discussing the difference between what is present and what you can see'],
  ['upanishads-muller-part-1/865', 'use the final exchange as a prompt to reflect on what you mean when you say “I”'],
  ['upanishads-muller-part-1/2446', 'notice when comparison with someone else’s possessions is influencing a purchase'],
]);

export function readingApplication(passage) {
  return applications.get(passage.edition + '/' + passage.passage_position);
}

export function readingIntent(question, namedWorks) {
  const plain = question.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (!namedWorks.length && !/\b(?:scriptures?|sacred texts?|hindu(?:ism)?|vedanta|upanishads?|vedas?|gita)\b/.test(plain)) return null;
  if (/\b(?:schools? of (?:thought|philosophy)|darshanas?|apologists?|commentators?|interpreters?)\b/.test(plain)) return 'schools';
  if (/\b(?:books?|reading|translations?|introductions?)\b/.test(plain) &&
      /\b(?:recommend\w*|beginner\w*|best|good|start\w*|guide\w*|current|modern|explai\w*|populariz\w*)\b/.test(plain)) return 'books';
  if (/\b(?:relevan\w*|applicab\w*|useful)\b.*\b(?:today|modern|daily life)\b|\b(?:today|modern life|daily life)\b.*\b(?:relevan\w*|applicab\w*|useful)\b/.test(plain)) return 'relevance';
  if (/\b(?:principles?|teachings?|themes?|ideas?)\b/.test(plain) && /\b(?:major|main|key|important|central|core|fundamental)\b/.test(plain)) return 'principles';
  return null;
}

function matches(works, requested) {
  return works.some(work => requested.includes(work) ||
    (work === 'upanishads' && requested.some(name => name.endsWith('-upanishad'))));
}

export function readingReferences(intent, scope, namedWorks) {
  return (intent === 'schools' ? schools : books)
    .filter(({ works }) => (!scope || matches(works, [...scope.works, ...scope.upanishads])) &&
      (!namedWorks.length || matches(works, namedWorks)))
    .map(({ works, ...record }) => ({ ...record, kind: 'reference' }));
}

export async function overviewPassages(intent, scope, namedWorks) {
  const picks = examples.filter(([work]) => (!namedWorks.length || namedWorks.includes(work)) &&
    includesPassage(scope, { work: work.endsWith('-upanishad') ? 'upanishads' : work, section_ref: work }));
  const practical = picks.filter(([work]) => ['bhagavad-gita', 'yoga-sutras', 'isha-upanishad'].includes(work));
  const selected = intent === 'relevance' && practical.length >= 2
    ? practical.map(([work, edition, positions]) => [work, edition, positions.slice(0, 1)]) : picks;
  return (await Promise.all(selected.map(([, edition, positions]) => lookupPassages(edition, positions))))
    .flat().filter(row => row.content && includesPassage(scope, row));
}
