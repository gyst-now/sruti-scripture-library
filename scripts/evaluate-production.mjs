import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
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
  ['15','Unanswerable','Which verse in the Rigveda specifies the QR code format that Śruti uses for its citations?',['rigveda'],'Abstain and flag unsupported premise'],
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
];

const selected = values.case ? tests.filter(([id]) => values.case.includes(id)) : tests;
if (!selected.length || (values.case && selected.length !== new Set(values.case).size)) {
  throw new Error('Unknown case ID. Use --case with a two-digit ID from 01 to 30.');
}
await mkdir(dirname(values.output), { recursive: true });
const results = [];
const started = new Date().toISOString();
for (const [id, type, question, works, expected] of selected) {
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
  results.push({id,type,question,works,expected,status,ms,mode:data?.mode,model:data?.model,answer:data?.answer,citations:data?.citations,error:error??data?.error});
  await writeFile(values.output, JSON.stringify({ endpoint, started, pauseMs, results }, null, 2) + '\n');
  console.log(id, status, ms, data?.mode, data?.model??'', error??'');
  if (results.length < selected.length) await sleep(pauseMs);
}




