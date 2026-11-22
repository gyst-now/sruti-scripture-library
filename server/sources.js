import { db } from './database.js';
import catalog from '../public/catalog.json' with { type: 'json' };

export const sourceWorkIds = catalog.map(book => book.work);
const knownWorks = new Set(sourceWorkIds);

export function sourceSelection(body) {
  const selected = body?.works === undefined
    ? (body?.work == null ? null : [body.work])
    : body.works;
  if (selected === null) return null;
  if (!Array.isArray(selected) || selected.length > knownWorks.size ||
      selected.some(work => !knownWorks.has(work))) {
    throw new Error('Choose texts from the source list.');
  }

  const scope = { works: [], upanishads: [] };
  for (const work of new Set(selected)) {
    if (work.endsWith('-upanishad') && work !== 'mandukya-upanishad') scope.upanishads.push(work);
    else scope.works.push(work);
  }
  return scope;
}

export function includesPassage(scope, passage) {
  return !scope || scope.works.includes(passage.work) ||
    (passage.work === 'upanishads' && scope.upanishads.includes(passage.section_ref.split('.')[0]));
}

// Both query paths use these aliases so a named Upanishad selects only its own sections.
export const sourceFilter = `(
  $2::text[] is null or e.work = any($2)
  or (e.work = 'upanishads' and split_part(p.section_ref, '.', 1) = any($3::text[]))
)`;

async function scopedQuery(query, params) {
  const client = await db().connect();
  try {
    await client.query("begin read only; set local hnsw.iterative_scan = 'strict_order'; set local hnsw.ef_search = '80'; set local hnsw.max_scan_tuples = '3000'");
    const result = await client.query(query, params);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

// Keep the cosine-distance ordering directly on the indexed relation.
function vectorScope(alias, position) {
  return `(
    ${alias}.edition in (select id from public.scripture_editions where work = any($2::text[]))
    or (cardinality($3::text[]) > 0
        and ${alias}.edition in (select id from public.scripture_editions where work = 'upanishads')
        and exists (
          select from public.scripture_passages p
          where p.edition = ${alias}.edition and p.position = ${position}
            and split_part(p.section_ref, '.', 1) = any($3)
        ))
  )`;
}

export function matchVerses(vector, limit, scope, work = null) {
  if (!scope) {
    return db().query('select * from public.scripture_match_verses($1::extensions.vector, $2, $3)', [vector, limit, work]);
  }

  return scopedQuery(`
    with nearest as materialized (
      select v.edition, v.passage_position,
             v.embedding operator(extensions.<=>) $1::extensions.vector as distance
      from public.scripture_verse_vectors v
      where ${vectorScope('v', 'v.passage_position')}
      order by distance
      limit 3 * $4
    ), distinct_passages as (
      select distinct on (edition, passage_position) edition, passage_position, distance
      from nearest
      order by edition, passage_position, distance
    )
    select e.id as edition, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
           p.position as passage_position, p.section_ref, p.verse_ref, p.verse_through,
           p.kind, p.content, p.source_line, 1.0 - n.distance as similarity
    from distinct_passages n
    join public.scripture_editions e on e.id = n.edition
    join public.scripture_passages p on p.edition = n.edition and p.position = n.passage_position
    order by n.distance, p.edition, p.position
    limit $4
  `, [vector, scope.works, scope.upanishads, limit]);
}

export function matchWindows(vector, limit, scope, work) {
  if (!scope) {
    return db().query('select * from public.scripture_match($1::extensions.vector, $2, $3)', [vector, limit, work]);
  }

  return scopedQuery(`
    with nearest as materialized (
      select c.edition, c.chunk_no, c.first_position, c.last_position,
             c.embedding operator(extensions.<=>) $1::extensions.vector as distance
      from public.scripture_chunks c
      where ${vectorScope('c', 'c.first_position')}
      order by distance
      limit $4
    )
    select e.id as edition, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
           n.chunk_no, 1.0 - n.distance as similarity,
           (select jsonb_agg(jsonb_build_object(
             'position', p.position, 'section_ref', p.section_ref, 'verse_ref', p.verse_ref,
             'verse_through', p.verse_through, 'kind', p.kind, 'content', p.content,
             'source_line', p.source_line
           ) order by p.position)
           from public.scripture_passages p
           where p.edition = n.edition and p.position between n.first_position and n.last_position) as passages
    from nearest n
    join public.scripture_editions e on e.id = n.edition
    order by n.distance, n.edition, n.chunk_no
  `, [vector, scope.works, scope.upanishads, limit]);
}
