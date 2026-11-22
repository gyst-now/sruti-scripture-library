from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import os
import time
from pathlib import Path

import numpy as np
import psycopg
from psycopg.types.json import Jsonb

from embed import DATA, DIMENSIONS, MODEL_REVISION, json_lines

EDITION_UPSERT = """
insert into public.scripture_editions
  (id, work, title, edition_label, source_path, reference_note, priority)
select id, work, title, edition_label, source_path, reference_note, priority
from jsonb_to_recordset(%s) as r(
  id text, work text, title text, edition_label text, source_path text, reference_note text, priority integer)
on conflict (id) do update set
  work=excluded.work, title=excluded.title, edition_label=excluded.edition_label,
  source_path=excluded.source_path, reference_note=excluded.reference_note, priority=excluded.priority
"""

PASSAGE_UPSERT = """
insert into public.scripture_passages
  (edition, position, section_ref, verse_ref, verse_through, kind, content, source_line)
select edition, "position", section_ref, verse_ref, verse_through, kind, content, source_line
from jsonb_to_recordset(%s) as r(
  edition text, "position" integer, section_ref text, verse_ref text, verse_through text,
  kind text, content text, source_line integer)
on conflict (edition, position) do update set
  section_ref=excluded.section_ref, verse_ref=excluded.verse_ref, verse_through=excluded.verse_through,
  kind=excluded.kind, content=excluded.content, source_line=excluded.source_line
where (scripture_passages.section_ref, scripture_passages.verse_ref, scripture_passages.verse_through,
       scripture_passages.kind, scripture_passages.content, scripture_passages.source_line)
  is distinct from
      (excluded.section_ref, excluded.verse_ref, excluded.verse_through,
       excluded.kind, excluded.content, excluded.source_line)
"""

CHUNK_UPSERT = """
insert into public.scripture_chunks
  (edition, chunk_no, first_position, last_position, token_count, embedding)
select edition, chunk_no, first_position, last_position, token_count, embedding::extensions.vector
from jsonb_to_recordset(%s) as r(
  edition text, chunk_no integer, first_position integer, last_position integer,
  token_count smallint, embedding text)
on conflict (edition, chunk_no) do update set
  first_position=excluded.first_position, last_position=excluded.last_position,
  token_count=excluded.token_count, embedding=excluded.embedding
where (scripture_chunks.first_position, scripture_chunks.last_position,
       scripture_chunks.token_count, scripture_chunks.embedding::text)
  is distinct from
      (excluded.first_position, excluded.last_position, excluded.token_count, excluded.embedding::text)
"""


VERSE_UPSERT = """
insert into public.scripture_verse_vectors
  (edition, chunk_no, passage_position, token_count, embedding)
select edition, chunk_no, first_position, token_count, embedding::extensions.vector
from jsonb_to_recordset(%s) as r(
  edition text, chunk_no integer, first_position integer, token_count smallint, embedding text)
on conflict (edition, chunk_no) do update set
  passage_position=excluded.passage_position, token_count=excluded.token_count, embedding=excluded.embedding
where (scripture_verse_vectors.passage_position, scripture_verse_vectors.token_count,
       scripture_verse_vectors.embedding::text) is distinct from
      (excluded.passage_position, excluded.token_count, excluded.embedding::text)
"""

def vector_text(vector):
    return "[" + ",".join(format(float(component), ".8g") for component in vector) + "]"

def load_passages(conn, data):
    editions = json.loads((data/"editions.json").read_text(encoding="utf-8"))
    seen = 0
    conn.execute(EDITION_UPSERT, (Jsonb(editions),))
    for rows in itertools.batched(json_lines(data/"passages.jsonl"), 750):
        conn.execute(PASSAGE_UPSERT, (Jsonb(rows),))
        seen += len(rows)
        if seen % 15000 == 0:
            print(f"Loaded {seen:,} passages", flush=True)
    print(f"Loaded {len(editions)} editions and {seen:,} passages", flush=True)

def load_vectors(conn, data, follow, *, verses=False):
    upsert = VERSE_UPSERT if verses else CHUNK_UPSERT
    count_sql = ("select count(*) from public.scripture_verse_vectors" if verses else
                 "select count(*) from public.scripture_chunks")
    source = data/"chunks.jsonl"
    chunks = [{key: value for key, value in row.items() if key != "text"} for row in json_lines(source)]
    vector_dir = data/"vectors"
    manifest = vector_dir/"manifest.json"
    if not manifest.exists() and follow:
        for _ in range(18):
            if manifest.exists():
                break
            time.sleep(5)
    config = json.loads(manifest.read_text(encoding="utf-8"))
    with source.open("rb") as file:
        digest = hashlib.file_digest(file,"sha256").hexdigest()
    if digest != config["chunks_sha256"] or config["model_revision"] != MODEL_REVISION:
        raise ValueError("Embedding manifest does not match the current chunk and model build")
    batch_size = config["batch_size"]
    starts = list(range(0,len(chunks),batch_size))
    checkpoint_path = data/"loaded-vectors.json"
    identity = conn.info.host + "/" + conn.info.dbname + ":" + digest
    checkpoint = json.loads(checkpoint_path.read_text()) if checkpoint_path.exists() else {}
    completed = set(checkpoint.get(identity,[]))
    if completed and conn.execute(count_sql).fetchone()[0] < sum(
        min(batch_size, len(chunks)-i) for i in completed
    ):
        completed.clear()
    wait_started = time.monotonic()
    batches_since_message = 0
    while len(completed)<len(starts):
        expected = [i for i in starts if i not in completed]
        pending = [i for i in expected if (vector_dir/f"{i:07}.npz").exists()][:12]
        if not pending:
            if not follow:
                raise ValueError(f"Missing vector shards beginning at {expected[0]}")
            if time.monotonic()-wait_started > 180:
                raise TimeoutError("No new embedding batch for 3 minutes")
            time.sleep(4)
            continue
        wait_started = time.monotonic()
        payload = []
        for start in pending:
            with np.load(vector_dir/f"{start:07}.npz") as batch:
                rows, vectors = batch["rows"], batch["vectors"]
                if vectors.shape != (len(rows),DIMENSIONS) or not np.isfinite(vectors).all():
                    raise ValueError(f"Invalid vectors in shard {start}")
                for row, vector in zip(rows,vectors,strict=True):
                    payload.append({**chunks[int(row)],"embedding":vector_text(vector)})
        conn.execute(upsert,(Jsonb(payload),))
        completed.update(pending)
        checkpoint[identity] = sorted(completed)
        temp = checkpoint_path.with_suffix(".tmp")
        temp.write_text(json.dumps(checkpoint),encoding="utf-8")
        os.replace(temp,checkpoint_path)
        batches_since_message += len(pending)
        if batches_since_message >= 45 or len(completed)==len(starts):
            count = sum(min(batch_size,len(chunks)-i) for i in completed)
            print(f"Loaded {count:,}/{len(chunks):,} vector windows",flush=True)
            batches_since_message = 0
    stored = conn.execute(count_sql).fetchone()[0]
    if stored != len(chunks):
        raise ValueError(f"Database has {stored:,} vector windows, expected {len(chunks):,}")

def main():
    parser=argparse.ArgumentParser(description="Load complete source passages and chunk embeddings to Supabase Postgres.")
    parser.add_argument("action",choices=("passages","vectors","verses","all"))
    parser.add_argument("--data",type=Path,default=DATA)
    parser.add_argument("--follow",action="store_true",help="Wait for embeddings still being produced")
    parser.add_argument("--password-file",type=Path,help="Read a temporary database password without putting it on the command line")
    args=parser.parse_args()
    credentials = {"password":args.password_file.read_text().strip()} if args.password_file else {}
    with psycopg.connect(os.environ["SCRIPTURE_DATABASE_URL"],autocommit=True,connect_timeout=15,
                         **credentials) as conn:
        if args.action in {"all","passages"}:
            load_passages(conn,args.data)
        if args.action in {"all","vectors"}:
            load_vectors(conn,args.data,args.follow)
        if args.action in {"all","verses"}:
            load_vectors(conn,args.data/"verse-search",args.follow,verses=True)

if __name__=="__main__":
    main()


