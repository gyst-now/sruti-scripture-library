# Scripture retrieval

The hosted Supabase project is **Indian Scripture RAG** in the Primary account (project ref `ipxsytxhpjxfuuklrjgm`, US East). The schema exposes server-only RPCs for exact reference lookup, verse search, and contextual semantic search. The tables have RLS and the RPCs execute with the caller's privileges.

## Passage and chunk design

`scripture_passages` contains the source text in citation-sized units. Where an edition supplies reliable numbering, the complete verse, sūtra, or prose paragraph gets its own row. The row carries the work via its edition, a source section, exact verse reference, optional end reference, content type, source file, and source line. A translation that presents several verses as one block remains intact and can be found by any number in that block. In editions with chapter-only or irregular numbering, the citation stays at the level the source supports. The Dvivedi Karika OCR is indexed by chapter. The Besant Gita is the default for verse lookup and uses that edition's chapter 13 numbering.

`scripture_chunks` stores an embedding and pointers to contiguous passage rows. Each embedding window is confined to one edition and one source section, and published commentary is grouped independently where it is separable. The generator aims for roughly 220 model tokens, with one complete neighboring passage reused when it fits. A long passage can have several search windows, all of which resolve back to the complete original passage. Each chunk carries a local work and section prefix in its embedding input.

`scripture_verse_vectors` adds a semantic representation for individual numbered verses and sūtras. Ranking a verse directly helps short passages compete with longer commentary and reduces matches driven by unrelated neighbors. Every hit returns the original full passage, including a grouped translation or all lines of an unusually long verse.

These retrieval paths serve different reader needs. A direct reference can be retrieved deterministically using a B-tree and edition-specific numbering. A thematic query needs the scene or argument around terse verses and pronouns, which the semantic window supplies. Retrieving the source rows as the result also preserves the line breaks and verse boundaries even when the match came from only part of a long passage. This matches the requirement to return complete, citable passages through either search path.

Legacy English editions add complications. Griffith's Ramayana has canto-level references. Ganguli's Mahabharata has book and section references. Arnold and Telang do not provide verse-level Gita numbering in our files. OCR, omissions, and numbering shifts are documented in the corpus catalog. English is the focus of the embedding model. Sanskrit retained in the Yoga Sutras can be returned with its English translation.

## Using the database

Call these RPCs from a trusted server integration. The Supabase service role can read the corpus and execute both RPCs.

- `scripture_lookup(p_work, p_reference, p_edition)` accepts a work name or recognized alias, a dotted or colon-separated source reference, and an optional edition ID. For example, use `Gita` and `2:47`, `Rigveda` and `10.129.1`, or `Chandogya Upanishad` and `6.8.7`. To compare named editions, pass the intended edition ID and preserve any differences in numbering.
- `scripture_match(p_embedding, p_limit, p_work)` accepts a normalized 384-dimensional query vector, a result limit, and an optional canonical work slug. It returns a cosine score, source information, and the underlying passages in source order. If two windows overlap, deduplicate by edition and passage position when composing the answer.
- `scripture_match_verses(p_embedding, p_limit, p_work)` uses the same query embedding to rank complete numbered verses and sūtras directly. It keeps one hit per source passage even when several search slices exist for a long passage.
- The query and document vectors use the same BAAI BGE small English v1.5 model. Query inputs get the model's retrieval instruction. Document inputs contain the work and section plus the source text. Both use first-token pooling and L2 normalization.

## Reproducing ingestion

The original editions live under `corpus/`. The text parser, model code, import scripts, and Postgres DDL live here. Generated JSONL documents and embedding shards are under `work/scripture-index/`. Use Python 3.13 or 3.14 with the packages in `requirements.txt`. The model artifacts are `tokenizer.json` and `onnx/model_quantized.onnx`, both from the [pinned Xenova revision](https://huggingface.co/Xenova/bge-small-en-v1.5/tree/ea104dacec62c0de699686887e3f920caeb4f3e3). Store them as `tokenizer.json` and `model_quantized.onnx` under `work/embedding-model/`.

1. On an empty project, apply `schema.sql` and `verse-search.sql`.
2. Run `python rag/prepare.py`, then `python rag/embed.py chunk` and `python rag/embed.py embed`. Build individual verse windows with `python rag/embed.py verse-chunk` followed by `python rag/embed.py embed --data work/scripture-index/verse-search`.
3. With a write-authorized Postgres connection in `SCRIPTURE_DATABASE_URL`, run `python rag/load.py all`. The import can resume the same build after interruption through stable passage and chunk keys and a vector checkpoint.
4. Apply `index.sql` and `verse-index.sql` to build the cosine HNSW indexes after bulk loading.
5. Run `python rag/verify.py` with a connection allowed to execute the RPCs.

Use a fresh dataset or reconcile obsolete rows when changing the parser or corpus version. The upsert path is intended to resume the same build.
