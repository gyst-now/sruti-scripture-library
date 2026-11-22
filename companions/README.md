# Scripture companions

Serve `public/` from the web app and link to `/companions/index.html`. You can also open that HTML file directly. Its relative links open the companion passage page. Maps and source editions open when the reader follows their external links.

- `glossary.json` contains definitions, alternate spellings, and passage IDs.
- `characters.json` contains character summaries, relationships, and passage IDs.
- `places.geojson` contains places and passage IDs. Point coordinates are approximate modern reference points in longitude–latitude order. A null geometry leaves the place unpinned.
- `passages.json` resolves a `passage_id` to an edition, verse or section reference, and a link to the static passage page. Each record has the corpus edition ID and passage position. Numbered public-domain selections show the full verse or sutra. Unnumbered sections use labeled excerpts. Bhagavata Purana selections link to the credited translation at its source.

Edit `entries.py`, then run `python companions/build.py` from the project root. The builder reads the staged `editions.json` and `passages.jsonl` produced by the scripture preparation step described in `rag/README.md`. It validates references and regenerates the six public files. Pass `--audit work/companion-db-audit.json` to export edition, position, verse, and content checksums for a read-only comparison to the loaded corpus. Serving the companions uses neither Supabase requests nor new embeddings.
