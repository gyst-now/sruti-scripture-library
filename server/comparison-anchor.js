// Passage aliases for well-known teachings that can be lost in broad semantic search.
export function comparisonAnchor(question, namedWorks, references) {
  const work = 'bhagavad-gita';
  if (namedWorks.length < 2 || !namedWorks.includes(work) || references.some(reference => reference.work === work)) return null;
  const terms = /\b(?:fruits?|results?|outcomes?|rewards?)(?:\s+of)?\s+(?:(?:one'?s|your|their|our)\s+)?(?:actions?|deeds?|work)\b/i;
  const attachment = /\b(?:attach\w*|detach\w*|expect\w*|without|renounc\w*|focus\w*)\b/i;
  return terms.test(question.replace(/[’‘]/g, "'")) && attachment.test(question)
    ? { work, ref: '2.47' }
    : null;
}
