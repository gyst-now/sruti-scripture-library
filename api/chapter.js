import { allowed, db, passageLocation, publicPassage } from '../server/database.js';

const query = `
  with anchor as (
    select edition, position, section_ref
    from public.scripture_passages
    where edition = $1 and position = $2 and kind <> 'commentary'
  ),
  chapter as materialized (
    select e.id as edition, e.work, e.title, e.edition_label, e.reference_note, a.section_ref,
           a.position as selected_position,
           prev.position as previous_boundary, prev.section_ref as previous_ref,
           nxt.position as next_boundary, nxt.section_ref as next_ref
    from anchor a
    join public.scripture_editions e on e.id = a.edition
    left join lateral (
      select p.position, p.section_ref
      from public.scripture_passages p
      where p.edition = a.edition and p.position < a.position
        and p.kind <> 'commentary' and p.section_ref <> a.section_ref
      order by p.position desc
      limit 1
    ) prev on true
    left join lateral (
      select p.position, p.section_ref
      from public.scripture_passages p
      where p.edition = a.edition and p.position > a.position
        and p.kind <> 'commentary' and p.section_ref <> a.section_ref
      order by p.position
      limit 1
    ) nxt on true
  )
  select a.edition, a.work, a.title, a.edition_label, a.reference_note, a.selected_position,
         case when a.work <> 'upanishads'
                or split_part(a.previous_ref, '.', 1) = split_part(a.section_ref, '.', 1)
              then a.previous_boundary end as previous_position,
         case when a.work <> 'upanishads'
                or split_part(a.next_ref, '.', 1) = split_part(a.section_ref, '.', 1)
              then a.next_boundary end as next_position,
         p.position as passage_position, p.section_ref, p.verse_ref, p.verse_through, p.content
  from chapter a
  join public.scripture_passages p
    on p.edition = a.edition and p.section_ref = a.section_ref
  where p.kind <> 'commentary'
    and (a.previous_boundary is null or p.position > a.previous_boundary)
    and (a.next_boundary is null or p.position < a.next_boundary)
  order by p.position
`;

export default async function handler(req, res) {
  if (!allowed(req, res, 'GET')) return;
  const location = passageLocation(req.query);
  if (!location) return res.status(400).json({ error: 'Choose a verse or passage to open its chapter.' });

  try {
    const { rows } = await db().query(query, [location.edition, location.position]);
    if (!rows.length) return res.status(404).json({ error: 'This chapter could not be found.' });

    const { edition, work, title, edition_label, reference_note, section_ref, selected_position, previous_position, next_position } = rows[0];
    const passages = rows.map(row => {
      const { passage_position, verse_ref, verse_through, content, external_url } = publicPassage(row);
      return { passage_position, verse_ref, verse_through, content, external_url };
    });
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=3600');
    return res.json({ edition, work, title, edition_label, reference_note, section_ref, selected_position, previous_position, next_position, passages });
  } catch (error) {
    console.error('Chapter lookup:', error.code || error.name);
    return res.status(503).json({ error: 'The chapter is temporarily unavailable. Try again in a moment.' });
  }
}
