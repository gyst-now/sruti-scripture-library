create index if not exists scripture_chunks_embedding_idx on public.scripture_chunks
  using hnsw (embedding extensions.vector_cosine_ops);
alter function public.scripture_match(extensions.vector, integer, text)
  set hnsw.iterative_scan = 'strict_order';
analyze public.scripture_editions;
analyze public.scripture_passages;
analyze public.scripture_chunks;
