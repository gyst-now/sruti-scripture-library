import { readFileSync } from 'node:fs';
import { Pool } from 'pg';

const ca = readFileSync(new URL('./supabase-ca.crt', import.meta.url), 'utf8');

let pool;
export function db() {
  if (!pool) {
    if (!process.env.SCRIPTURE_DATABASE_URL) throw new Error('Database connection is unavailable');
    pool = new Pool({
      connectionString: process.env.SCRIPTURE_DATABASE_URL,
      ssl: { rejectUnauthorized: true, ca },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 4500,
      statement_timeout: 12000,
      application_name: 'sruti',
    });
    pool.on('error', error => console.error('Idle database connection:', error.code || error.name));
  }
  return pool;
}

export async function lookup(work, reference, edition) {
  const { rows } = await db().query(
    'select * from public.scripture_lookup($1, $2, $3) limit 101',
    [work, reference, edition]
  );
  return rows;
}

export async function lookupSources(works, reference, edition) {
  const { rows } = await db().query(`
    select p.*
    from unnest($1::text[]) with ordinality as source(work, position)
    cross join lateral public.scripture_lookup(source.work, $2, $3) p
    order by (p.verse_ref is null), source.position, p.edition, p.passage_position
    limit 101
  `, [works, reference, edition]);
  return rows;
}

export async function lookupPassages(edition, positions) {
  const { rows } = await db().query(`
    select e.id as edition, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
           p.position as passage_position, p.section_ref, p.verse_ref, p.verse_through,
           p.kind, p.content, p.source_line
    from public.scripture_passages p
    join public.scripture_editions e on e.id = p.edition
    where p.edition = $1 and p.position = any($2::int[]) and p.kind <> 'commentary'
    order by p.position
  `, [edition, positions]);
  return rows;
}

export async function nextNarrativePassages(anchors) {
  if (!anchors.length) return [];
  const { rows } = await db().query(`
    select e.id as edition, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
           p.position as passage_position, p.section_ref, p.verse_ref, p.verse_through,
           p.kind, p.content, p.source_line
    from unnest($1::text[], $2::int[], $3::text[]) as a(edition, position, section_ref)
    join public.scripture_editions e on e.id = a.edition
    join public.scripture_passages p on p.edition = a.edition and p.position between a.position + 1 and a.position + 2
      and p.section_ref = a.section_ref and p.kind <> 'commentary'
    order by a.edition, p.position
  `, [
    anchors.map(row => row.edition),
    anchors.map(row => row.passage_position),
    anchors.map(row => row.section_ref),
  ]);
  return rows;
}

export function publicPassage({ content, ...source }) {
  if (source.work === 'bhagavata-purana') {
    const [canto, chapter] = source.section_ref.split('.');
    const verse = source.verse_ref?.split('.').at(-1);
    return {
      ...source,
      content: null,
      external_url: 'https://bhagavata.org/canto' + canto + '/chapter' + chapter.padStart(2, '0') + '.html' + (verse ? '#Text_' + verse : ''),
    };
  }
  return { ...source, content };
}

export function parsePosition(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) return null;
  const position = Number(value);
  return position <= 2147483647 ? position : null;
}

export function passageLocation({ edition, position: value }) {
  const position = parsePosition(value);
  if (typeof edition !== 'string' || !/^[a-z0-9-]{1,100}$/.test(edition) || position === null) return null;
  return { edition, position };
}

export function allowed(req, res, method) {
  if (req.method === method) return true;
  res.setHeader('Allow', method);
  res.status(405).json({ error: 'Method not allowed.' });
  return false;
}
