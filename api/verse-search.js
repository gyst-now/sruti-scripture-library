import { allowed, db, publicPassage } from '../server/database.js';
import { queryVector } from '../server/embedding.js';
import { matchVerses, sourceFilter, sourceSelection } from '../server/sources.js';

const limit = 6;
const separators = '[[:space:][:punct:]।॥’‘“”–—…]+';

const passageColumns = `
  p.edition, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
  p.position as passage_position, p.section_ref, p.verse_ref, p.verse_through,
  p.kind, p.content, p.source_line
`;

async function findWords(query, scope) {
  const { rows } = await db().query(`
    with phrase as (
      select btrim(regexp_replace(lower(normalize($1::text)), $4, ' ', 'g')) as needle
    )
    select ${passageColumns}
    from public.scripture_passages p
    join public.scripture_editions e on e.id = p.edition
    cross join phrase
    where p.verse_ref is not null and p.kind <> 'commentary'
      and ${sourceFilter}
      and phrase.needle <> ''
      and strpos(lower(normalize(p.content)), split_part(phrase.needle, ' ', 1)) > 0
      and strpos(regexp_replace(lower(normalize(p.content)), $4, ' ', 'g'), phrase.needle) > 0
    order by e.priority, e.id, p.position
    limit $5
  `, [query, scope?.works ?? null, scope?.upanishads ?? null, separators, limit]);
  return rows;
}

export default async function handler(req, res) {
  if (!allowed(req, res, 'POST')) return;
  res.setHeader('Cache-Control', 'no-store');

  const input = req.body?.query;
  const query = typeof input === 'string' ? input.trim() : '';
  if (query.length < 4 || query.length > 300 || !/\p{L}/u.test(query)) {
    return res.status(400).json({ error: 'Enter a few words from the verse or describe it in 300 characters or fewer.' });
  }

  let scope;
  try {
    scope = sourceSelection(req.body);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  if (scope && !scope.works.length && !scope.upanishads.length) {
    return res.json({ mode: 'no-sources', rows: [] });
  }
  try {
    const matches = await findWords(query, scope);
    if (matches.length) return res.json({ mode: 'wording', rows: matches.map(publicPassage) });
    const { rows: similar } = await matchVerses(await queryVector(query), limit, scope);
    return res.json({ mode: 'meaning', rows: similar.map(publicPassage) });
  } catch (error) {
    console.error('Verse discovery:', error.code || error.name, error.message?.slice(0, 150));
    return res.status(503).json({ error: 'Verse search is temporarily unavailable. Try again in a moment.' });
  }
}
