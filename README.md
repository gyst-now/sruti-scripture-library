# Śruti

Śruti is a Vercel site for questions and complete-passage lookup in the Indian Scripture RAG corpus. The landing page, text and edition catalog, and companion guides live in `public/`.

## Run locally

1. Install Node 24.x and run `npm ci`.
2. Set `SCRIPTURE_DATABASE_URL` to a read-only Postgres connection for the existing corpus. Use the project's verified CA and a role with access to the scripture tables and lookup and search RPCs. The CA is bundled in `server/supabase-ca.crt`.
3. Set `AI_GATEWAY_API_KEY` or `OPENAI_API_KEY` if you want answer synthesis outside Vercel. Hosted deployments use Vercel AI Gateway with project OIDC by default. `SCRIPTURE_ANSWER_MODEL` can override the model for the configured provider.
4. Start the site with `npx vercel dev`.

The Sources panel controls which texts are searched for questions, quote or meaning lookups, and exact references. The browser remembers any combination, including all or none. An optional edition filter narrows exact reference matches within the selected sources.

The verse reader keeps exact lookup through the reference RPC. Quote and description search first looks for the remembered wording in numbered passages, ignoring punctuation and case, then uses the existing verse vectors for similar meanings. It returns complete corpus rows with their references and adds no database tables or indexes. The question path embeds each question with the same pinned BGE model used to index the corpus and searches both complete verses and contextual windows. The answer cites retrieved sources, and the interface shows matching passages if answer generation is unavailable. The query model downloads on first use and is cached by the function instance. Set `SCRIPTURE_MODEL_CACHE` to a writable cache path when running outside Vercel.

Bhagavata Purana references open Anand Aadhar's translation on the translator's site. The other reader results display the corpus passage with its edition and reference note. The surrounding-text control reads up to two passages on each side in edition order, with numbered Upanishads scoped to the selected text. Previous and Next extend the visible context by up to two passages per click in the same edition. Unnumbered passages use neighbors from the same source section. Read Full Chapter opens a shareable reader for the imported chapter, hymn, or section in that edition and highlights the selected passage. Previous Chapter and Next Chapter follow chapter order within the edition and start at the top of the destination. Named Upanishads stay within the selected work. Source text appears in reading order, with separately indexed commentary excluded. For the Bhagavata Purana, the reader lists verse references and links to the full chapter at the translator's site. Corpus preparation is documented in `rag/README.md`, and static companion generation is documented in `companions/README.md`.

Run `python server/catalog.py` after rebuilding the staged corpus to refresh the reader's static edition menu. Deploy from the project root. Vercel serves `public/` and the functions under `api/`.

## Production deployments

Pushes to `main` in `gyst-now/sruti-scripture-library` automatically deploy to the [Śruti production site](https://sruti-scripture-library.vercel.app) through the existing Vercel project.

The [Production smoke check](https://github.com/gyst-now/sruti-scripture-library/actions/workflows/production-smoke.yml) runs for each push to `main`. It waits for Vercel to deploy that commit, then checks the live homepage and [Bhagavad Gītā 2.47](https://sruti-scripture-library.vercel.app/?work=bhagavad-gita&reference=2.47#reader).
