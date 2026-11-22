import { chapterUrl, node, renderPassageText, titleFromSlug } from './passage.js';

const heading = document.querySelector('#chapter-title');
const status = document.querySelector('#chapter-status');
const edition = document.querySelector('#chapter-edition');
const links = document.querySelector('#chapter-links');
const text = document.querySelector('#chapter-text');
const navigation = document.querySelectorAll('.chapter-nav');

const unitNames = {
  atharvaveda: 'Hymn',
  rigveda: 'Hymn',
  mahabharata: 'Section',
  'valmiki-ramayana': 'Canto',
  'devi-mahatmya': 'Canto',
  'shatapatha-brahmana': 'Section',
  samaveda: 'Section',
  'brahma-sutras': 'Section',
  'black-yajurveda': 'Section',
};

function chapterTitle(chapter) {
  const ref = chapter.section_ref;
  if (chapter.work === 'upanishads') {
    const [name, ...parts] = ref.split('.');
    return titleFromSlug(name) + (parts.length ? ' · Section ' + parts.join('.') : '');
  }
  if (!ref) return chapter.title;

  const unit = chapter.edition === 'valmiki-ramayana-uttara-kanda-dutt' ? 'Section' : unitNames[chapter.work] || 'Chapter';
  return chapter.title + ' · ' + unit + ' ' + ref;
}

function passageLabel(passage, chapter) {
  let ref = passage.verse_ref;
  if (!ref) return '';
  let end = passage.verse_through;
  if (chapter.work === 'upanishads') {
    ref = ref.substring(ref.indexOf('.') + 1);
    if (end) end = end.substring(end.indexOf('.') + 1);
  }
  return end ? ref + '–' + end : ref;
}

function renderNavigation(chapter) {
  const directions = [
    ['Previous Chapter', chapter.previous_position, 'previous'],
    ['Next Chapter', chapter.next_position, 'next'],
  ];
  if (!directions.some(([, position]) => position)) return;

  for (const nav of navigation) {
    for (const [label, position, side] of directions) {
      if (!position) continue;
      const link = node('a', label, 'context-toggle chapter-' + side);
      link.href = chapterUrl({ edition: chapter.edition, passage_position: position }, false);
      nav.append(link);
    }
    nav.hidden = false;
  }
}

function renderChapter(chapter) {
  const title = chapterTitle(chapter);
  heading.textContent = title;
  document.title = title + ' · Śruti';
  edition.append(node('p', chapter.edition_label, 'source-meta'));
  if (chapter.reference_note) edition.append(node('p', chapter.reference_note, 'source-meta'));

  const readingFromTop = location.hash === '#chapter-title';
  let selected;
  const passages = document.createDocumentFragment();
  for (const passage of chapter.passages) {
    const article = node('article', null, 'chapter-passage');
    article.id = 'passage-' + passage.passage_position;
    const label = passageLabel(passage, chapter);
    if (!readingFromTop && passage.passage_position === chapter.selected_position) {
      selected = article;
      article.classList.add('chapter-selected');
      article.tabIndex = -1;
      article.setAttribute('aria-current', 'location');
      const marker = passage.verse_ref ? 'Selected verse' : 'Selected passage';
      article.append(node('p', label ? marker + ' · ' + label : marker, 'context-heading'));
    } else if (label) {
      article.append(node('p', label, 'context-reference'));
    }
    article.append(renderPassageText(passage));
    passages.append(article);
  }
  text.append(passages);
  status.remove();
  renderNavigation(chapter);

  const start = chapter.passages.find(passage => passage.passage_position === chapter.selected_position);
  if (start?.external_url) {
    const external = node('a', 'Read the full chapter at Bhagavata.org ↗', 'context-toggle');
    const url = new URL(start.external_url);
    if (readingFromTop) url.hash = '';
    external.href = url.href;
    links.append(external);
  }
  if (selected) {
    const jump = node('a', start.verse_ref ? 'Jump to selected verse' : 'Jump to selected passage', 'context-toggle');
    jump.href = '#' + selected.id;
    links.append(jump);
    requestAnimationFrame(() => {
      selected.focus({ preventScroll: true });
      selected.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }
}

try {
  const params = new URLSearchParams(location.search);
  const response = await fetch('/api/chapter?' + params);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  renderChapter(data);
} catch {
  status.textContent = 'The chapter could not load. Check the link or return to the verse reader and try again.';
}
