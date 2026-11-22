import { allowed, db, publicPassage } from '../server/database.js';
import { queryVector } from '../server/embedding.js';

const limit = 6;
const separators = '[[:space:][:punct:]।॥’‘“”–—…]+';

const passageColumns = `
  p.edition, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
  p.position as passage_position, p.section_ref, p.verse_ref, p.verse_through,
  p.kind, p.content, p.source_line
`;

async function findWords(query, work, upanishad) {
  const { rows } = await db().query(`
    with phrase as (
      select btrim(regexp_replace(lower(normalize($1::text)), $4, ' ', 'g')) as needle
    )
    select ${passageColumns}
    from public.scripture_passages p
    join public.scripture_editions e on e.id = p.edition
    cross join phrase
    where p.verse_ref is not null and p.kind <> 'commentary'
      and ($2::text is null or e.work = $2)
      and ($3::text is null or starts_with(p.verse_ref, $3 || '.'))
      and phrase.needle <> ''
      and strpos(lower(normalize(p.content)), split_part(phrase.needle, ' ', 1)) > 0
      and strpos(regexp_replace(lower(normalize(p.content)), $4, ' ', 'g'), phrase.needle) > 0
    order by e.priority, e.id, p.position
    limit $5
  `, [query, work, upanishad, separators, limit]);
  return rows;
}

async function findMeaning(query, work, upanishad) {
  const embedding = await queryVector(query);
  if (!upanishad) {
    const { rows } = await db().query(
      'select * from public.scripture_match_verses($1::extensions.vector, $2, $3)',
      [embedding, limit, work]
    );
    return rows;
  }

  // Search the selected Upanishad even if it isn't in the global top results.
  const { rows } = await db().query(`
    with nearest as (
      select p.edition, p.position,
             min(v.embedding operator(extensions.<=>) $1::extensions.vector) as distance
      from public.scripture_passages p
      join public.scripture_editions e on e.id = p.edition
      join public.scripture_verse_vectors v
        on v.edition = p.edition and v.passage_position = p.position
      where e.work = $2 and starts_with(p.verse_ref, $3 || '.')
      group by p.edition, p.position
      order by distance, p.edition, p.position
      limit $4
    )
    select ${passageColumns}
    from nearest n
    join public.scripture_passages p on p.edition = n.edition and p.position = n.position
    join public.scripture_editions e on e.id = p.edition
    order by n.distance, p.edition, p.position
  `, [embedding, work, upanishad, limit]);
  return rows;
}

export default async function handler(req, res) {
  if (!allowed(req, res, 'POST')) return;
  res.setHeader('Cache-Control', 'no-store');

  const input = req.body?.query;
  const query = typeof input === 'string' ? input.trim() : '';
  const selected = req.body?.work ?? null;
  if (query.length < 4 || query.length > 300 || !/\p{L}/u.test(query) ||
      (selected !== null && (typeof selected !== 'string' || !/^[a-z0-9-]{1,70}$/.test(selected)))) {
    return res.status(400).json({ error: 'Enter a few words from the verse or describe it in 300 characters or fewer.' });
  }

  const upanishad = selected?.endsWith('-upanishad') && selected !== 'mandukya-upanishad' ? selected : null;
  const work = upanishad ? 'upanishads' : selected;
  try {
    const matches = await findWords(query, work, upanishad);
    if (matches.length) return res.json({ mode: 'wording', rows: matches.map(publicPassage) });
    const similar = await findMeaning(query, work, upanishad);
    return res.json({ mode: 'meaning', rows: similar.map(publicPassage) });
  } catch (error) {
    console.error('Verse discovery:', error.code || error.name, error.message?.slice(0, 150));
    return res.status(503).json({ error: 'Verse search is temporarily unavailable. Try again in a moment.' });
  }
}
