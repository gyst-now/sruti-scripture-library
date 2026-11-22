export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function displayReference(row) {
  let ref = row.verse_ref || row.section_ref;
  if (row.verse_through) ref += '–' + row.verse_through;
  if (row.work === 'upanishads' && ref.includes('-upanishad.')) {
    const [name, ...numbers] = ref.split('.');
    return titleFromSlug(name) + ' ' + numbers.join('.');
  }
  return row.title + ' ' + ref;
}

export function renderPassageText(row) {
  if (row.external_url) {
    const link = node('a', 'Read the translation at Bhagavata.org ↗');
    link.href = row.external_url;
    return link;
  }
  return node('blockquote', row.content, 'verse');
}

export function titleFromSlug(slug) {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
}

export function chapterUrl(row, highlight = true) {
  const params = new URLSearchParams({ edition: row.edition, position: row.passage_position });
  const target = highlight ? '#passage-' + row.passage_position : '#chapter-title';
  return '/chapter.html?' + params + target;
}
