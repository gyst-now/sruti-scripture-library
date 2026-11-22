create schema if not exists extensions;
create extension if not exists vector with schema extensions;

create table public.scripture_editions (
  id text primary key,
  work text not null,
  title text not null,
  edition_label text not null,
  source_path text not null unique,
  reference_note text not null,
  priority integer not null
);
create index scripture_editions_work_idx on public.scripture_editions (work, priority, id);

create table public.scripture_passages (
  edition text not null references public.scripture_editions(id),
  position integer not null check (position > 0),
  section_ref text not null,
  verse_ref text,
  verse_through text,
  kind text not null check (kind in ('verse','sutra','paragraph','section','passage','commentary')),
  content text not null check (length(content) > 0),
  source_line integer not null check (source_line > 0),
  primary key (edition, position),
  check (verse_through is null or verse_ref is not null)
);
create unique index scripture_passages_verse_idx
  on public.scripture_passages (edition, verse_ref) where verse_ref is not null;
create index scripture_passages_section_idx
  on public.scripture_passages (edition, section_ref, position);

create table public.scripture_chunks (
  edition text not null references public.scripture_editions(id),
  chunk_no integer not null check (chunk_no > 0),
  first_position integer not null,
  last_position integer not null check (last_position >= first_position),
  token_count smallint not null check (token_count between 1 and 512),
  embedding extensions.vector(384) not null,
  primary key (edition, chunk_no),
  foreign key (edition, first_position) references public.scripture_passages(edition, position),
  foreign key (edition, last_position) references public.scripture_passages(edition, position)
);
create index scripture_chunks_first_position_idx on public.scripture_chunks (edition, first_position);
create index scripture_chunks_last_position_idx on public.scripture_chunks (edition, last_position);
comment on column public.scripture_chunks.embedding is
  'BAAI/bge-small-en-v1.5; Xenova revision ea104dacec62c0de699686887e3f920caeb4f3e3; model_quantized.onnx; CLS pooling, L2 normalization';

alter table public.scripture_editions enable row level security;
alter table public.scripture_passages enable row level security;
alter table public.scripture_chunks enable row level security;
revoke all on public.scripture_editions, public.scripture_passages, public.scripture_chunks
  from public, anon, authenticated;
grant select on public.scripture_editions, public.scripture_passages, public.scripture_chunks to service_role;

create function public.scripture_lookup(p_work text, p_reference text, p_edition text default null)
returns table (
  edition text, work text, title text, edition_label text, source_path text, reference_note text,
  passage_position integer, section_ref text, verse_ref text, verse_through text, kind text,
  content text, source_line integer
)
language sql stable security invoker set search_path = ''
as $query$
  with normalized as (
    select
      case pg_catalog.regexp_replace(lower(trim(p_work)), '[^a-z0-9]+', '-', 'g')
        when 'gita' then 'bhagavad-gita'
        when 'bhagavadgita' then 'bhagavad-gita'
        when 'rig-veda' then 'rigveda'
        when 'sama-veda' then 'samaveda'
        when 'atharva-veda' then 'atharvaveda'
        when 'srimad-bhagavatam' then 'bhagavata-purana'
        when 'bhagavatam' then 'bhagavata-purana'
        when 'ramayana' then 'valmiki-ramayana'
        when 'satapatha-brahmana' then 'shatapatha-brahmana'
        when 'vedanta-sutras' then 'brahma-sutras'
        when 'mandukya' then 'mandukya-upanishad'
        else pg_catalog.regexp_replace(lower(trim(p_work)), '[^a-z0-9]+', '-', 'g')
      end as work_key,
      lower(pg_catalog.regexp_replace(trim(p_reference), '[[:space:]]*[:.][[:space:]]*', '.', 'g')) as ref
  ), eligible as (
    select e.*, n.ref, n.work_key
    from public.scripture_editions e cross join normalized n
    where (e.work = n.work_key or
          (e.work = 'upanishads' and n.work_key like '%-upanishad' and n.work_key <> 'mandukya-upanishad'))
      and (p_edition is null or e.id = p_edition)
  ), keys as (
    select *, case when work = 'upanishads' and work_key <> work
      then work_key || '.' || ref else ref end as lookup_ref
    from eligible
  )
  select e.id, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
    p.position, p.section_ref, p.verse_ref, p.verse_through, p.kind, p.content, p.source_line
  from keys e join public.scripture_passages p on p.edition = e.id
  where p.kind <> 'commentary' and (
    p.verse_ref = e.lookup_ref or p.section_ref = e.lookup_ref or
    (p.verse_through is not null and
     pg_catalog.regexp_replace(p.verse_ref, '[0-9]+$', '') =
       pg_catalog.regexp_replace(e.lookup_ref, '[0-9]+$', '') and
     nullif(substring(e.lookup_ref from '[0-9]+$'), '')::numeric between
       substring(p.verse_ref from '[0-9]+$')::numeric and
       substring(p.verse_through from '[0-9]+$')::numeric)
  )
  order by e.priority, e.id, p.position;
$query$;

create function public.scripture_match(
  p_embedding extensions.vector(384), p_limit integer default 8, p_work text default null
)
returns table (
  edition text, work text, title text, edition_label text, source_path text, reference_note text,
  chunk_no integer, similarity double precision, passages jsonb
)
language sql stable security invoker set search_path = ''
as $query$
  with nearest as materialized (
    select c.edition, c.chunk_no, c.first_position, c.last_position,
      c.embedding operator(extensions.<=>) p_embedding as distance
    from public.scripture_chunks c
    where (p_work is null or c.edition in (select id from public.scripture_editions where work = p_work))
    order by c.embedding operator(extensions.<=>) p_embedding
    limit greatest(1, least(coalesce(p_limit, 8), 50))
  )
  select e.id, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
    n.chunk_no, 1.0 - n.distance,
    (select jsonb_agg(jsonb_build_object('position', p.position, 'section_ref', p.section_ref,
            'verse_ref', p.verse_ref, 'verse_through', p.verse_through, 'kind', p.kind,
            'content', p.content, 'source_line', p.source_line) order by p.position)
     from public.scripture_passages p
     where p.edition = n.edition and p.position between n.first_position and n.last_position)
  from nearest n join public.scripture_editions e on e.id = n.edition
  order by n.distance, e.id, n.chunk_no;
$query$;

revoke all on function public.scripture_lookup(text, text, text) from public, anon, authenticated;
revoke all on function public.scripture_match(extensions.vector, integer, text) from public, anon, authenticated;
grant execute on function public.scripture_lookup(text, text, text) to service_role;
grant execute on function public.scripture_match(extensions.vector, integer, text) to service_role;


