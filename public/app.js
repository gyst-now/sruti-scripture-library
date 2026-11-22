import { chapterUrl, displayReference, node, renderPassageText } from './passage.js';

const catalog = await fetch('/catalog.json').then(response => {
  if (!response.ok) throw new Error('Catalog unavailable');
  return response.json();
}).catch(() => []);

const reader = document.querySelector('#reader-form');
const questionForm = document.querySelector('#question-form');
const verseSearch = document.querySelector('#verse-search-form');
const searchWork = document.querySelector('#search-work');
const verseQuery = document.querySelector('#verse-query');
const readerModes = [...document.querySelectorAll('[data-reader-mode]')];
const work = document.querySelector('#work');
const edition = document.querySelector('#edition');
const reference = document.querySelector('#reference');
const question = document.querySelector('#question');
const results = document.querySelector('#results');
const resultWrap = document.querySelector('#result-wrap');
let activeRequest;

for (const book of catalog) {
  work.add(new Option(book.title, book.work));
  searchWork.add(new Option(book.title, book.work));
}

function setReaderMode(mode) {
  reader.hidden = mode !== 'reference';
  verseSearch.hidden = mode !== 'search';
  for (const button of readerModes) {
    button.setAttribute('aria-pressed', String(button.dataset.readerMode === mode));
  }
}

for (const button of readerModes) {
  button.addEventListener('click', () => setReaderMode(button.dataset.readerMode));
}

function updateEditions() {
  const selected = catalog.find(book => book.work === work.value);
  edition.replaceChildren(new Option('All matching editions', ''));
  for (const item of selected?.editions || []) edition.add(new Option(item.label, item.id));
  reference.placeholder = selected?.example || '2.47';
}

work.addEventListener('change', () => {
  reference.value = '';
  updateEditions();
});
updateEditions();

if (!catalog.length) {
  reader.querySelector('button').disabled = true;
  reader.before(node('p', 'The text catalog could not load. Reload the page to try again.'));
}

async function loadContext(row, page = {}) {
  const params = new URLSearchParams({
    edition: row.edition,
    position: row.passage_position,
    ...page,
  });
  const response = await fetch('/api/context?' + params);
  if (!response.ok) throw new Error('The surrounding passages could not load.');
  return response.json();
}

function contextSide(row, index, direction, unit) {
  const earlier = direction === 'before';
  const label = earlier ? 'Previous' : 'Next';
  const group = node('div', null, 'context-neighbors');
  group.id = direction + '-source-' + index;

  const heading = node('p', earlier ? 'Before' : 'After', 'context-heading');
  const list = node('div');
  list.id = group.id + '-verses';
  const controls = node('div', null, 'context-navigation');
  const button = node('button', label, 'context-toggle');
  button.type = 'button';
  button.setAttribute('aria-controls', list.id);
  const status = node('span', null, 'source-meta');
  status.setAttribute('role', 'status');
  controls.append(button, status);
  group.append(heading, list);
  if (earlier) group.prepend(controls);
  else group.append(controls);

  let cursor;
  let hasMore;
  function addPage(data) {
    const rows = data[direction];
    hasMore = data.hasMore[direction];
    button.disabled = !hasMore;
    if (!rows.length) {
      if (cursor === undefined) list.append(node('p', 'No ' + (earlier ? 'earlier ' : 'later ') + unit + ' here.', 'source-meta'));
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const neighbor of rows) {
      const verse = node('div', null, 'context-verse');
      verse.append(node('p', displayReference(neighbor), 'context-reference'), renderPassageText(neighbor));
      fragment.append(verse);
    }
    if (earlier) list.prepend(fragment);
    else list.append(fragment);
    cursor = rows.at(earlier ? 0 : -1).passage_position;
  }

  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Loading…';
    try {
      addPage(await loadContext(row, { direction, cursor }));
      status.textContent = hasMore ? '' : (earlier ? 'Beginning reached.' : 'End reached.');
    } catch {
      status.textContent = 'Could not load more. Try again.';
    } finally {
      button.disabled = !hasMore;
    }
  });

  return { group, addPage };
}

function renderContext(row, index) {
  const panel = node('div', null, 'passage-context');
  const unit = row.verse_ref ? 'verses' : 'passages';
  const button = node('button', 'Read surrounding ' + unit, 'context-toggle');
  button.type = 'button';
  const status = node('div', null, 'source-meta');
  status.setAttribute('role', 'status');
  const before = contextSide(row, index, 'before', unit);
  const after = contextSide(row, index, 'after', unit);
  const selection = node('p', 'Selected ' + (row.verse_ref ? 'verse' : 'passage') + ' · ' + displayReference(row), 'context-heading');
  const match = node('div', null, 'context-match');
  match.append(selection, renderPassageText(row));
  const chapter = node('a', 'Read Full Chapter', 'context-toggle');
  chapter.href = chapterUrl(row);
  const actions = node('div', null, 'context-actions');
  actions.append(button, chapter);
  panel.append(actions, status, before.group, match, after.group);
  button.setAttribute('aria-controls', before.group.id + ' ' + after.group.id);

  let loaded = false;
  function showContext(open) {
    before.group.hidden = !open;
    after.group.hidden = !open;
    selection.hidden = !open;
    panel.classList.toggle('context-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = (open ? 'Hide surrounding ' : 'Read surrounding ') + unit;
  }
  showContext(false);

  button.addEventListener('click', async () => {
    if (loaded) {
      showContext(before.group.hidden);
      return;
    }

    button.disabled = true;
    status.textContent = 'Loading surrounding ' + unit + '…';
    try {
      const data = await loadContext(row);
      before.addPage(data);
      after.addPage(data);
      loaded = true;
      showContext(true);
      status.textContent = '';
    } catch {
      status.textContent = 'The surrounding ' + unit + ' could not load. Select the button to try again.';
    } finally {
      button.disabled = false;
    }
  });

  return panel;
}

function renderPassage(row, index, expand) {
  const card = node('details');
  card.id = 'source-' + index;
  card.open = expand;
  card.append(node('summary', (expand ? '' : '[' + index + '] ') + displayReference(row)));
  card.append(node('p', row.edition_label, 'source-meta'));
  card.append(renderContext(row, index));
  if (row.reference_note) card.append(node('p', row.reference_note, 'source-meta'));
  return card;
}

function renderAnswer(data) {
  results.append(node('h2', 'Answer'));
  const paragraph = node('p', null, 'answer');
  const markers = /\[(\d+)\]/g;
  let last = 0;
  for (const match of data.answer.matchAll(markers)) {
    paragraph.append(data.answer.slice(last, match.index));
    const link = node('a', match[0]);
    link.href = '#source-' + match[1];
    link.addEventListener('click', () => {
      const detail = document.getElementById('source-' + match[1]);
      if (detail) detail.open = true;
    });
    paragraph.append(link);
    last = match.index + match[0].length;
  }
  paragraph.append(data.answer.slice(last));
  results.append(paragraph);
  if (data.citations.length) {
    const citations = node('div', null, 'citations');
    data.citations.forEach((row, index) => citations.append(renderPassage(row, index + 1, false)));
    results.append(citations);
  }
}

function renderLookup(data) {
  const discovery = data.mode === 'wording' || data.mode === 'meaning';
  const heading = discovery ? 'Matching verses' : 'Passage reader';
  results.append(node('h2', data.rows.length ? heading : 'No passage found'));
  if (!data.rows.length) {
    const message = discovery
      ? 'Try a different phrase or broaden the search to all texts.'
      : 'Check the numbering or select another edition. Some editions only have section or canto numbers.';
    results.append(node('p', message));
    return;
  }
  if (discovery) {
    results.append(node('p', data.mode === 'wording'
      ? 'These passages contain the wording you entered.'
      : 'These passages are ranked by similarity to what you described.', 'source-meta'));
  }
  const citations = node('div', null, 'citations');
  data.rows.forEach((row, index) => citations.append(renderPassage(row, index + 1, true)));
  results.append(citations);
  if (data.truncated) results.append(node('p', 'Showing the first 100 passages. Use a more specific reference to narrow the results.'));
}

async function run(form, url, options, loading, render) {
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  resultWrap.hidden = false;
  const status = node('p', loading);
  status.setAttribute('role', 'status');
  results.replaceChildren(status);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
    if (activeRequest !== controller) return;
    results.replaceChildren();
    render(data);
  } catch (error) {
    if (controller.signal.aborted) return;
    results.replaceChildren(node('h2', 'Please try again'), node('p', error instanceof SyntaxError ? 'The site did not receive a response.' : error.message));
  } finally {
    button.disabled = false;
    if (activeRequest === controller) {
      results.focus({ preventScroll: true });
      results.scrollIntoView({ block: 'start' });
      activeRequest = undefined;
    }
  }
}

reader.addEventListener('submit', event => {
  event.preventDefault();
  const query = new URLSearchParams({ work: work.value, reference: reference.value.trim() });
  if (edition.value) query.set('edition', edition.value);
  history.replaceState(null, '', '?' + query + '#reader');
  run(reader, '/api/lookup?' + query, {}, 'Finding the passage…', renderLookup);
});

verseSearch.addEventListener('submit', event => {
  event.preventDefault();
  const query = verseQuery.value.trim();
  if (!query) return verseQuery.focus();
  history.replaceState(null, '', location.pathname + '#reader');
  run(verseSearch, '/api/verse-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, work: searchWork.value || null }),
  }, 'Searching for verses…', renderLookup);
});

questionForm.addEventListener('submit', event => {
  event.preventDefault();
  const prompt = question.value.trim();
  if (!prompt) return question.focus();
  run(questionForm, '/api/ask', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: prompt }),
  }, 'Searching the library…', renderAnswer);
});

document.querySelectorAll('[data-question]').forEach(button => button.addEventListener('click', () => {
  question.value = button.dataset.question;
  question.focus();
}));
document.querySelector('[data-reference]').addEventListener('click', event => {
  setReaderMode('reference');
  work.value = 'bhagavad-gita';
  updateEditions();
  reference.value = event.currentTarget.dataset.reference;
  reader.requestSubmit();
});

const params = new URLSearchParams(location.search);
if (catalog.some(book => book.work === params.get('work')) && params.get('reference')) {
  work.value = params.get('work');
  updateEditions();
  reference.value = params.get('reference');
  if ([...edition.options].some(option => option.value === params.get('edition'))) edition.value = params.get('edition');
  reader.requestSubmit();
}
