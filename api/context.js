import { allowed, db, parsePosition, passageLocation, publicPassage } from '../server/database.js';

const pageSize = 2;

const query = `
  with anchor as materialized (
    select p.edition, p.position, p.section_ref, p.verse_ref,
           e.work, e.title, e.edition_label, e.source_path
    from public.scripture_passages p
    join public.scripture_editions e on e.id = p.edition
    where p.edition = $1 and p.position = $2 and p.kind <> 'commentary'
  ),
  eligible as not materialized (
    select p.position as passage_position, p.section_ref, p.verse_ref, p.verse_through,
           p.kind, p.content, p.source_line
    from anchor a
    join public.scripture_passages p on p.edition = a.edition
    where p.kind <> 'commentary' and (
      (a.verse_ref is null and p.verse_ref is null and p.section_ref = a.section_ref)
      or
      (a.verse_ref is not null and p.verse_ref is not null and
        (a.work <> 'upanishads' or split_part(a.verse_ref, '.', 1) = split_part(p.verse_ref, '.', 1)))
    )
  )
  select a.edition, a.work, a.title, a.edition_label, a.source_path, n.*
  from anchor a
  left join lateral (
    (select 'before' as side, p.* from eligible p
     where ($3::text is null or $3 = 'before')
       and p.passage_position < coalesce($4::int, a.position)
     order by p.passage_position desc limit $5)
    union all
    (select 'after' as side, p.* from eligible p
     where ($3::text is null or $3 = 'after')
       and p.passage_position > coalesce($4::int, a.position)
     order by p.passage_position limit $5)
  ) n on true
  order by n.passage_position
`;

export default async function handler(req, res) {
  if (!allowed(req, res, 'GET')) return;
  const location = passageLocation(req.query);
  if (!location) return res.status(400).json({ error: 'Choose a passage to see what comes before and after.' });

  const { edition, position } = location;
  const { direction, cursor } = req.query;
  const pagePosition = parsePosition(cursor);
  const paging = direction !== undefined || cursor !== undefined;
  const validPage = pagePosition !== null &&
    ((direction === 'before' && pagePosition < position) ||
     (direction === 'after' && pagePosition > position));
  if (paging && !validPage) {
    return res.status(400).json({ error: 'Choose a passage to see what comes before and after.' });
  }
  try {
    const { rows } = await db().query(query, [edition, position, direction ?? null, pagePosition, pageSize + 1]);
    if (!rows.length) return res.status(404).json({ error: 'This passage could not be found.' });

    const context = { before: [], after: [] };
    for (const { side, ...passage } of rows) {
      if (side) context[side].push(publicPassage(passage));
    }
    const hasMore = {
      before: context.before.length > pageSize,
      after: context.after.length > pageSize,
    };
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=3600');
    return res.json({
      before: context.before.slice(-pageSize),
      after: context.after.slice(0, pageSize),
      hasMore,
    });
  } catch (error) {
    console.error('Passage context:', error.code || error.name);
    return res.status(503).json({ error: 'The surrounding passages are temporarily unavailable. Try again in a moment.' });
  }
}
