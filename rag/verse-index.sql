create index if not exists scripture_verse_vectors_embedding_idx on public.scripture_verse_vectors
  using hnsw (embedding extensions.vector_cosine_ops);
analyze public.scripture_verse_vectors;
