create table public.scripture_verse_vectors (
  edition text not null,
  chunk_no integer not null check (chunk_no > 0),
  passage_position integer not null,
  token_count smallint not null check (token_count between 1 and 512),
  embedding extensions.vector(384) not null,
  primary key (edition, chunk_no),
  foreign key (edition, passage_position) references public.scripture_passages(edition, position)
);
create index scripture_verse_vectors_passage_idx
  on public.scripture_verse_vectors (edition, passage_position);
comment on column public.scripture_verse_vectors.embedding is
  'BAAI/bge-small-en-v1.5; Xenova revision ea104dacec62c0de699686887e3f920caeb4f3e3; model_quantized.onnx; CLS pooling, L2 normalization';

alter table public.scripture_verse_vectors enable row level security;
revoke all on public.scripture_verse_vectors from public, anon, authenticated;
grant select on public.scripture_verse_vectors to service_role;

create function public.scripture_match_verses(
  p_embedding extensions.vector(384), p_limit integer default 8, p_work text default null
)
returns table (
  edition text, work text, title text, edition_label text, source_path text, reference_note text,
  passage_position integer, section_ref text, verse_ref text, verse_through text, kind text,
  content text, source_line integer, similarity double precision
)
language sql stable security invoker set search_path = ''
set hnsw.iterative_scan = 'strict_order' set hnsw.ef_search = '80'
as $query$
  with nearest as materialized (
    select v.edition, v.passage_position, v.embedding operator(extensions.<=>) p_embedding as distance
    from public.scripture_verse_vectors v
    where (p_work is null or v.edition in (select id from public.scripture_editions where work = p_work))
    order by v.embedding operator(extensions.<=>) p_embedding
    limit 3 * greatest(1, least(coalesce(p_limit, 8), 50))
  ), best_per_passage as (
    select distinct on (n.edition, n.passage_position) n.edition, n.passage_position, n.distance
    from nearest n
    order by n.edition, n.passage_position, n.distance
  ), results as (
    select * from best_per_passage
    order by distance, edition, passage_position
    limit greatest(1, least(coalesce(p_limit, 8), 50))
  )
  select e.id, e.work, e.title, e.edition_label, e.source_path, e.reference_note,
    p.position, p.section_ref, p.verse_ref, p.verse_through, p.kind, p.content, p.source_line,
    1.0 - r.distance
  from results r join public.scripture_editions e on e.id = r.edition
  join public.scripture_passages p on p.edition = r.edition and p.position = r.passage_position
  order by r.distance, r.edition, r.passage_position;
$query$;

revoke all on function public.scripture_match_verses(extensions.vector,integer,text)
  from public, anon, authenticated;
grant execute on function public.scripture_match_verses(extensions.vector,integer,text) to service_role;
