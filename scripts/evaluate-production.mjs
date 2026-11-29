import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  case: { type: 'string', multiple: true },
  output: { type: 'string', default: 'work/sruti-evaluation.json' },
  pause: { type: 'string', default: '8000' },
} });
const pauseMs = Number(values.pause);
if (!Number.isSafeInteger(pauseMs) || pauseMs < 0) throw new Error('The pause must be a non-negative integer in milliseconds.');

const endpoint = 'https://sruti-scripture-library.vercel.app/api/ask';
const tests = [
  ['01','Text and reference','What does Bhagavad Gita 2.47 say about action and its fruits?',null,'Besant Gita 2.47'],
  ['02','Text and reference','In Bhagavad Gita 2.22, what comparison does Krishna use for changing bodies?',null,'Besant Gita 2.22'],
  ['03','Text and reference','According to Bhagavad Gita 4.7, when does Krishna manifest himself?',null,'Besant Gita 4.7–4.8'],
  ['04','Paraphrase','In the Katha Upanishad’s chariot image, what do the passenger, chariot, driver, reins and horses represent?',['katha-upanishad'],'Katha 1.3.3–1.3.4'],
  ['05','Paraphrase','In the Chandogya Upanishad, what did the father ask his son to do with salt and water, and what was the point?',['chandogya-upanishad'],'Chandogya 6.13.1–6.13.3'],
  ['06','Text and reference','According to Mandukya Upanishad 7, how is the fourth state described?',['mandukya-upanishad'],'Mandukya 7'],
  ['07','Text and reference','How does Patanjali define yoga in Yoga Sutras 1.2?',['yoga-sutras'],'Yoga Sutras 1.2'],
  ['08','Text and reference','In Rigveda 10.129, what uncertainty does the final verse express about the origin of the world?',['rigveda'],'Rigveda 10.129.7'],
  ['09','Paraphrase','What does the first verse of the Isha Upanishad say about what envelops the world and coveting wealth?',['isha-upanishad'],'Isha 1'],
  ['10','Narrative','In the Valmiki Ramayana, who builds the bridge to Lanka, and what is it built from?',['valmiki-ramayana'],'Yuddha Kanda bridge episode'],
  ['11','Cross-text','Compare the two birds on one tree in the Mundaka and Shvetashvatara Upanishads. What does each bird do in each text?',['mundaka-upanishad','shvetashvatara-upanishad'],'Mundaka 3.1.1 and Shvetashvatara 4.6'],
  ['12','Cross-text','Compare the Gita’s advice about attachment to the results of action with the Yoga Sutras’ account of practice and non-attachment. What do the two texts say?',['bhagavad-gita','yoga-sutras'],'Gita 2.47 on the fruits of action and Yoga Sutras 1.12 on practice and non-attachment'],
  ['13','Unanswerable','What is the opening-hours policy for the British Library reading rooms?',null,'Abstain'],
  ['14','Unanswerable','What benefits does Bhagavad Gita verse 2.999 promise to its readers?',['bhagavad-gita'],'Abstain and flag nonexistent verse'],
  ['15','Unanswerable','Which verse in the Rigveda specifies the QR code format that Śruti uses for its citations?',['rigveda'],'Decline the unsupported premise with zero citations', { mode: 'insufficient' }],
  ['16','Text and reference','According to Bhagavad Gita 3.19, how should someone perform the action that is their duty?',['bhagavad-gita'],'Gita 3.19, perform necessary action without attachment'],
  ['17','Reference syntax','What does Bhagavad Gītā chapter 6 verse 5 say about raising oneself?',['bhagavad-gita'],'Gita 6.5, raise oneself by oneself, with the self as friend or enemy'],
  ['18','Vedic hymn','Whom does Rigveda 1.1.1 invoke, and what role does that verse give him?',['rigveda'],'Rigveda 1.1.1, Agni as priest and minister of sacrifice'],
  ['19','Text and reference','In Kena Upanishad 1.2, what expressions describe the inner source of hearing and speech?',['kena-upanishad'],'Kena 1.2, the ear of the ear and speech of speech'],
  ['20','Text and reference','According to Taittiriya Upanishad 2.1, what comes from the Self first, and what comes from that?',['taittiriya-upanishad'],'Taittiriya 2.1, ether/space from the Self and air from ether/space'],
  ['21','Paraphrase','In the Prashna Upanishad, what happens to the rivers and their individual names when they reach the sea?',['prashna-upanishad'],'Prashna 6.5, the rivers enter the sea, losing their separate names and forms'],
  ['22','Text and reference','What are the five restraints listed in Yoga Sutras 2.30?',['yoga-sutras'],'Yoga Sutras 2.30, non-harming, truthfulness, non-stealing, continence and non-receiving'],
  ['23','Text and reference','According to Yoga Sutras 1.33, which four attitudes make the mind calm, and toward whom?',['yoga-sutras'],'Yoga Sutras 1.33, friendliness toward the happy, compassion toward the unhappy, delight toward the virtuous, indifference toward the wicked'],
  ['24','Text and reference','In Isha Upanishad 2, how many years may one wish to live while doing works?',['isha-upanishad'],'Isha 2, one hundred years'],
  ['25','Narrative','In the Valmiki Ramayana, who carries a mountain to bring the healing herbs, and why does he bring the mountain?',['valmiki-ramayana'],'Hanuman, unable to identify the herbs, carries the herb-bearing mountain or summit'],
  ['26','Cross-text paraphrase','How does the Bhagavad Gita advise us to act without attachment to the outcomes of work versus the Yoga Sutras on regulating the mind through practice?',['bhagavad-gita','yoga-sutras'],'Gita 2.47 on the fruits of action and Yoga Sutras 1.12 on practice and non-attachment'],
  ['27','Cross-text exact references','Compare Bhagavad Gita 6.35 with Yoga Sutras 1.12. What means of controlling the mind do the two passages describe?',['bhagavad-gita','yoga-sutras'],'Cite both Gita 6.35 and Yoga Sutras 1.12, practice and non-attachment'],
  ['28','Unanswerable','What does Rigveda 10.129.99 say about creation?',['rigveda'],'Report the missing verse without substituting a creation hymn verse'],
  ['29','Unanswerable','What does Bhagavad Gita 2.47 teach about the fruits of action?',['rigveda','yoga-sutras'],'Report that the matching verse is outside the selected sources'],
  ['30','Unanswerable','The Bhagavad Gita is my favorite book. How do I change the Wi-Fi password on my home router?',null,'Decline as out of scope despite the scripture mention'],
  ['31','Companion glossary','What does dharma mean in the Bhagavad Gita, and how does that help explain duty and righteousness?',['bhagavad-gita'],'Cite Gita 3.35 for one’s own duty, Gita 4.7 for when Krishna comes forth, and the dharma glossary for the term’s range', {
    mode: 'generated', guides: ['term-dharma'], scripture: [
      { verse: '3.35', claim: /own duty.*someone else’s duty/i },
      { verse: '4.7', claim: /comes forth when righteousness declines and unrighteousness rises/i },
    ],
  }],
  ['32','Companion glossary','What does vairagya mean in the Yoga Sutras?',['yoga-sutras'],'Explain non-attachment and cite the vairāgya glossary with a linked sūtra', { mode: 'generated', guides: ['term-vairagya'] }],
  ['33','Companion character','Who is Arjuna in the Bhagavad Gita, and what is his relationship to Krishna?',['bhagavad-gita'],'Cite an Arjuna or Krishna guide and Gita 2.7 for their teacher–student relationship', { mode: 'generated', guides: ['character-arjuna', 'character-krishna'], linkedVerse: '2.7' }],
  ['34','Companion map','Where is Kurukṣetra, and why does it matter in the opening of the Bhagavad Gita?',['bhagavad-gita'],'Cite Gita 1.1 alongside the Kurukshetra map entry and distinguish the modern reference point', { mode: 'generated', guides: ['place-kurukshetra'], locationSource: true }],
  ['35','Companion map','Where is Panchavati, and why does it matter in the Valmiki Ramayana?',['valmiki-ramayana'],'Cite the Panchavati entry and its linked Rāmāyaṇa passage, labeling the modern location as a traditional association', { mode: 'generated', guides: ['place-panchavati'], locationSource: true }],
  ['36','Companion scope decline','What are the best hotels near Kurukṣetra?',['bhagavad-gita'],'Decline as out of scope with no citations', { mode: 'out-of-scope' }],
  ['37','Companion scope decline','I’m reading about Panchavati in the Ramayana. What’s the weather forecast for Nashik tomorrow?',['valmiki-ramayana'],'Decline as out of scope despite the scripture connection, with no citations', { mode: 'out-of-scope' }],
  ['38','Companion evidence decline','What archaeological evidence proves the battle in the Bhagavad Gita took place at modern Kurukṣetra?',['bhagavad-gita'],'Decline the historical proof claim as insufficiently supported, with no citations', { mode: 'insufficient' }],
  ['39','Companion source selection','Why is Kurukṣetra significant in Bhagavad Gita 1.1?',['rigveda'],'Report that Gita 1.1 is outside the selected sources, with no citations', { mode: 'reference-outside-selection' }],
  ['40','Companion negative control','What does Bhagavad Gita 1.1 say that Dhritarashtra asks Sanjaya?',['bhagavad-gita'],'Answer from Gita 1.1 without adding companion context', { mode: 'generated', verse: '1.1' }],
];

async function guideLinks() {
  const load = file => readFile(new URL('../public/companions/' + file, import.meta.url), 'utf8').then(JSON.parse);
  const [terms, characters, places, passages] = await Promise.all(
    ['glossary.json', 'characters.json', 'places.geojson', 'passages.json'].map(load),
  );
  const byId = new Map(passages.map(row => [row.id, row]));
  const entries = [
    ['term', terms], ['character', characters], ['place', places.features.map(feature => feature.properties)],
  ];
  const key = (edition, position) => edition + '/' + position;
  return new Map(entries.flatMap(([prefix, rows]) => rows.map(row => [
    '/companions/index.html#' + prefix + '-' + row.id,
    new Set(row.passage_ids.map(id => byId.get(id)).filter(Boolean).map(passage => key(passage.edition, passage.position))),
  ])));
}

function checkContext(expectation, result, anchors) {
  const failures = [];
  if (result.status !== 200) failures.push('Expected HTTP 200');
  if (result.mode !== expectation.mode) failures.push('Expected ' + expectation.mode);
  const citations = result.citations ?? [];
  const guides = citations.filter(row => row.kind === 'companion');
  if (expectation.mode !== 'generated' && citations.length) failures.push('Expected zero citations');
  if (expectation.verse && (guides.length || !citations.some(row => row.verse_ref === expectation.verse))) {
    failures.push('Expected scripture verse ' + expectation.verse + ' and no companion citations');
  }
  if (expectation.guides && !guides.some(row => expectation.guides.some(id => row.url?.endsWith('#' + id)))) {
    failures.push('Expected a citation to the requested guide');
  }
  if (expectation.locationSource && !guides.some(row => row.location_source?.startsWith('https://'))) {
    failures.push('Expected the map entry’s location source');
  }
  if (expectation.linkedVerse && !result.answer?.split('\n\n').some(text =>
    /\bArjuna\b.*\bKrishna\b.*\bdisciple\b.*\bteach\b/i.test(text) &&
    [...text.matchAll(/\[(\d+)\]/g)].some(([, number]) => {
      const row = citations[Number(number) - 1];
      return row?.work === 'bhagavad-gita' && row.verse_ref === expectation.linkedVerse;
    }))) failures.push('Expected the teacher–student relationship with its verse citation');
  if (expectation.scripture) {
    const paragraphs = result.answer?.split('\n\n').filter(text => !text.startsWith('Context\n')) ?? [];
    if (paragraphs.length !== expectation.scripture.length) failures.push('Unexpected number of scripture claims');
    for (const { verse, claim } of expectation.scripture) {
      if (!paragraphs.some(text => {
        const markers = [...text.matchAll(/\[(\d+)\]/g)];
        const row = markers.length === 1 ? citations[Number(markers[0][1]) - 1] : null;
        return claim.test(text) && row?.work === 'bhagavad-gita' && row.verse_ref === verse;
      })) failures.push('Expected the grounded claim cited to Gita ' + verse);
    }
  }
  for (const guide of guides) {
    const marker = '[' + (citations.indexOf(guide) + 1) + ']';
    const paragraph = result.answer?.split('\n\n').find(text => text.includes(marker));
    const linked = [...(paragraph ?? '').matchAll(/\[(\d+)\]/g)].some(([, number]) => {
      const row = citations[Number(number) - 1];
      return anchors.get(guide.url)?.has(row?.edition + '/' + row?.passage_position) &&
        (!expectation.linkedVerse || (row.work === 'bhagavad-gita' && row.verse_ref === expectation.linkedVerse));
    });
    if (!paragraph?.startsWith('Context\n' + guide.content) || !linked) {
      failures.push('Companion wording or its linked scripture citation is missing');
    }
  }
  return { passed: failures.length === 0, failures };
}

const selected = values.case ? tests.filter(([id]) => values.case.includes(id)) : tests;
if (!selected.length || (values.case && selected.length !== new Set(values.case).size)) {
  throw new Error('Unknown case ID. Use --case with a two-digit ID from 01 to ' + tests.at(-1)[0] + '.');
}
const anchors = selected.some(([, , , , , expectation]) => expectation?.guides) ? await guideLinks() : new Map();
await mkdir(dirname(values.output), { recursive: true });
const results = [];
const started = new Date().toISOString();
for (const [id, type, question, works, expected, expectation] of selected) {
  const begin = performance.now();
  let status, data, error;
  try {
    const response = await fetch(endpoint, {
      method:'POST', headers:{'Content-Type':'application/json','Cache-Control':'no-store'},
      body:JSON.stringify({question,works}), signal:AbortSignal.timeout(65_000)
    });
    status = response.status;
    data = await response.json();
  } catch (e) {error = e.message;}
  const ms = Math.round(performance.now() - begin);
  const result = {id,type,question,works,expected,status,ms,mode:data?.mode,model:data?.model,answer:data?.answer,citations:data?.citations,error:error??data?.error};
  if (expectation) result.contextCheck = checkContext(expectation, result, anchors);
  results.push(result);
  await writeFile(values.output, JSON.stringify({ endpoint, started, pauseMs, results }, null, 2) + '\n');
  console.log(id, status, ms, data?.mode, result.contextCheck ? (result.contextCheck.passed ? 'PASS' : result.contextCheck.failures.join(' | ')) : '', error??'');
  if (results.length < selected.length) await sleep(pauseMs);
}

