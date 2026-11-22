from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

import psycopg

from embed import DATA, MODEL, QUERY_PREFIX, Embedder
from load import vector_text

EXACT_CASES = [
    ("Gita", "2:47", "2.47", "nor be thou to inaction attached"),
    ("Rigveda", "1.1.1", "1.1.1", "The hotar, lavishest of wealth"),
    ("Mandukya", "7", "7", "He should be discerned"),
    ("Chandogya Upanishad", "6.8.7", "chandogya-upanishad.6.8.7", "thou, O Svetaketu, art it"),
    ("Yoga Sutras", "1.2", "1.2", "restraining the mind-stuff"),
    ("Isha Upanishad", "18", "isha-upanishad.18", "offer thee the fullest praise"),
    ("Shatapatha Brahmana", "1.1.1.1", "1.1.1.1", "face turned towards east"),
]

SEMANTIC_CASES = [
    ("How should I do my duty without being attached to the fruits of my actions?",
     "bhagavad-gita", {"2.47","2.48","3.19","18.11"}),
    ("What is the fourth state of consciousness beyond waking, dreaming, and deep sleep?",
     "mandukya-upanishad", {"7"}),
    ("What does Patanjali say about stopping the mental fluctuations?",
     "yoga-sutras", {"1.2"}),
    ("Who is Agni, the priest at the opening of the Rigveda?",
     "rigveda", {"1.1.1"}),
]

def verify_exact(conn):
    for work, reference, expected_id, quote in EXACT_CASES:
        rows = conn.execute(
            "select verse_ref, content, source_line from public.scripture_lookup(%s,%s)",
            (work,reference),
        ).fetchall()
        assert any(ref == expected_id and quote.casefold() in content.casefold() and line > 0
                   for ref, content, line in rows), (work,reference,[(r[0],r[1][:100]) for r in rows])
        print(f"Exact lookup passed: {work} {reference}",flush=True)
    unknown = conn.execute("select count(*) from public.scripture_lookup('Gita','2.999')").fetchone()[0]
    assert unknown == 0
    grouped = conn.execute(
        "select verse_ref, verse_through from public.scripture_lookup('Bhagavata Purana', '9.21.20')"
    ).fetchall()
    assert ("9.21.19","9.21.20") in grouped, "Grouped verse lookup returned no results"
    print("Grouped verse lookup passed: Bhagavata Purana 9.21.20",flush=True)

def verify_semantic(conn, embedder):
    embeddings = embedder.encode([QUERY_PREFIX+case[0] for case in SEMANTIC_CASES])
    scores = []
    for (query, work, expected), embedding in zip(SEMANTIC_CASES,embeddings,strict=True):
        vector = vector_text(embedding)
        verse_hits = conn.execute(
            "select verse_ref, content, similarity from public.scripture_match_verses(%s::extensions.vector,8,%s)",
            (vector,work),
        ).fetchall()
        assert verse_hits and all(ref and content and -1.01 <= score <= 1.01
                                  for ref,content,score in verse_hits), work
        contexts = conn.execute(
            "select chunk_no, similarity, passages from public.scripture_match(%s::extensions.vector,8,%s)",
            (vector,work),
        ).fetchall()
        assert contexts and all(passages for _,_,passages in contexts), work
        verse_rank = next((i for i,(ref,_,_) in enumerate(verse_hits,1) if ref in expected),None)
        context_rank = next((i for i,(_,_,passages) in enumerate(contexts,1)
                         if any(p["verse_ref"] in expected for p in passages)),None)
        scores.append(dict(query=query,work=work,verse_rank=verse_rank,context_rank=context_rank,
                           verses=len(verse_hits),context_windows=len(contexts)))
        print(f"Semantic check: {work}, verse rank {verse_rank}, context rank {context_rank}",flush=True)
    return scores

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--exact-only",action="store_true")
    parser.add_argument("--password-file",type=Path)
    parser.add_argument("--results",type=Path,default=DATA/"semantic-checks.json")
    args=parser.parse_args()
    credentials={"password":args.password_file.read_text().strip()} if args.password_file else {}
    with psycopg.connect(os.environ["SCRIPTURE_DATABASE_URL"],autocommit=True,
                         connect_timeout=15,**credentials) as conn:
        verify_exact(conn)
        if not args.exact_only:
            scores=verify_semantic(conn,Embedder(MODEL,4))
            args.results.write_text(json.dumps(scores,indent=2)+"\n",encoding="utf-8")
            print(f"Expected verse in top 8 for {sum(x['verse_rank'] is not None for x in scores)}/{len(scores)} queries")

if __name__=="__main__":
    main()


