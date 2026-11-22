const broaderContext = /\b(?:compar\w+|context|before|after|preceding|following|neighbor\w*|surrounding|elsewhere|other|next|parallel)\b/i;

export function directReferenceEvidence(question, groups) {
  if (groups.length !== 1 || broaderContext.test(question)) return [];
  const { reference, selected } = groups[0];
  const referenceKeys = new Set([reference.ref, reference.work + '.' + reference.ref]);
  const verses = selected.filter(row => row.verse_ref &&
    (referenceKeys.has(row.verse_ref) || row.verse_through));
  if (verses.length) return verses.slice(0, 10);

  // A small prose section fits in the prompt in full, including its middle passages.
  // Keep long sections on the ranked path so they do not crowd out relevant evidence.
  const section = selected.filter(row => referenceKeys.has(row.section_ref));
  if (section.length <= 10 && section.every(row => row.content.length <= 1600) &&
      section.reduce((size, row) => size + row.content.length, 0) <= 10000) {
    return section;
  }
  return [];
}
