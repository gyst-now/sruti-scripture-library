from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import os
import re
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "work" / "scripture-index"
MODEL = ROOT / "work" / "embedding-model"
MODEL_REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3"
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "
TARGET_TOKENS = 220
MAX_TOKENS = 512
DIMENSIONS = 384

def json_lines(path):
    with path.open(encoding="utf-8") as source:
        for line in source:
            yield json.loads(line)

def length(tokenizer, text):
    return len(tokenizer.encode(text, add_special_tokens=False).ids)

def chunks_for_group(tokenizer, label, passages):
    # Context goes into the embedding input only. Results use the intact text rows.
    prefix = f"{label} | section {passages[0]['section_ref']}\n\n"
    prefix_tokens = length(tokenizer, prefix)
    width = max(64, TARGET_TOKENS - prefix_tokens)
    entries = []
    for passage in passages:
        text = passage["content"]
        # Sanskrit is retained in Yoga source rows. This English retriever indexes the translation.
        if passage["kind"] == "sutra":
            text = re.sub(r"(?m)^[^\n]*[\u0900-\u097f][^\n]*\n", "", text)
        text = text.strip()
        encoding = tokenizer.encode(text, add_special_tokens=False)
        offsets = encoding.offsets
        if len(offsets) > width:
            # This case affects long prose and long source-numbered groups. Every
            # embedding slice still resolves to the entire original passage.
            step = max(1, width - 24)
            for start in range(0, len(offsets), step):
                stop = min(start + width, len(offsets))
                if start >= stop:
                    break
                begin = 0 if start == 0 else offsets[start][0]
                end = len(text) if stop == len(offsets) else offsets[stop - 1][1]
                entries.append((passage["position"], text[begin:end], stop-start))
                if stop == len(offsets):
                    break
        elif offsets:
            entries.append((passage["position"], text, len(offsets)))

    start = 0
    while start < len(entries):
        size, end = 0, start
        while end < len(entries):
            next_size = entries[end][2] + (2 if end > start else 0)
            if end > start and size + next_size > width:
                break
            size += next_size
            end += 1
        window = entries[start:end]
        text = prefix + "\n\n".join(entry[1] for entry in window)
        token_count = len(tokenizer.encode(text).ids)
        if token_count > MAX_TOKENS:
            raise ValueError(f"Embedding length {token_count} exceeds the model context")
        yield window[0][0], window[-1][0], text, token_count
        if end == len(entries):
            break
        # Reuse one complete neighboring passage, except if it would form an
        # otherwise identical window or is already an oversized text slice.
        overlaps = (end - start >= 2 and window[-1][2] <= width//3 and
                    window[-1][0] != entries[end][0] and
                    window[-1][2] + entries[end][2] + 2 <= width)
        start = end - int(overlaps)

def write_chunks(tokenizer, data_dir):
    editions = {row["id"]: row for row in json.loads((data_dir/"editions.json").read_text(encoding="utf-8"))}
    count = 0
    with (data_dir/"chunks.jsonl").open("w", encoding="utf-8", newline="\n") as file:
        for edition, rows in itertools.groupby(json_lines(data_dir/"passages.jsonl"), lambda row: row["edition"]):
            chunk_no = 0
            def group_key(row):
                return row["section_ref"], row["kind"] == "commentary"
            for _, group in itertools.groupby(rows, group_key):
                for first, last, text, tokens in chunks_for_group(tokenizer, editions[edition]["work"].replace("-", " "), list(group)):
                    chunk_no += 1
                    row = dict(edition=edition, chunk_no=chunk_no, first_position=first, last_position=last,
                               token_count=tokens, text=text)
                    file.write(json.dumps(row, ensure_ascii=False) + "\n")
            count += chunk_no
    return count


def atomic_label(work, title, passage):
    ref = passage["verse_ref"]
    title = title.strip()
    path = ref.split(".")
    if work in {"rigveda","atharvaveda"} and len(path)==3:
        book, hymn, verse = path
        opening = " Opening verse of the work." if ref == "1.1.1" else ""
        return f"{work.title()}, book {book}, hymn {hymn}, verse {verse}.{opening}"
    if work == "yoga-sutras":
        return f"Patanjali's Yoga Sutras, chapter {path[0]}, sutra {path[-1]}"
    if work == "bhagavad-gita":
        return f"Bhagavad Gita, chapter {path[0]}, verse {path[-1]}"
    if work == "upanishads":
        return f"{path[0].replace('-', ' ')}, verse or passage {'.'.join(path[1:])}"
    return f"{work.replace('-', ' ')} · {title}, reference {ref}"

def write_atomic_chunks(tokenizer, data_dir):
    edition_rows = json.loads((data_dir/"editions.json").read_text(encoding="utf-8"))
    editions = {row["id"]: row for row in edition_rows}
    target = data_dir/"verse-search"
    target.mkdir(exist_ok=True)
    total = 0
    with (target/"chunks.jsonl").open("w",encoding="utf-8",newline="\n") as file:
        groups = itertools.groupby(json_lines(data_dir/"passages.jsonl"),lambda row: row["edition"])
        for edition, rows in groups:
            item = editions[edition]
            chunk_no = 0
            for passage in rows:
                if not passage["verse_ref"] or passage["kind"] not in {"verse","sutra"}:
                    continue
                label = atomic_label(item["work"],item["title"],passage)
                for first,last,text,tokens in chunks_for_group(tokenizer,label,[passage]):
                    chunk_no += 1
                    row = dict(edition=edition,chunk_no=chunk_no,first_position=first,last_position=last,
                               token_count=tokens,text=text)
                    file.write(json.dumps(row,ensure_ascii=False)+"\n")
            total += chunk_no
    return total

class Embedder:
    def __init__(self, model_dir, threads):
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        self.model = ort.InferenceSession(str(model_dir/"model_quantized.onnx"), options,
                                          providers=["CPUExecutionProvider"])
        self.inputs = {item.name for item in self.model.get_inputs()}
        self.tokenizer = Tokenizer.from_file(str(model_dir/"tokenizer.json"))
        self.tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")

    def encode(self, texts):
        encoded = self.tokenizer.encode_batch(texts)
        if max(len(item.ids) for item in encoded) > MAX_TOKENS:
            raise ValueError("Input outside BGE's 512-token window")
        inputs = {
            "input_ids": np.array([item.ids for item in encoded], dtype=np.int64),
            "attention_mask": np.array([item.attention_mask for item in encoded], dtype=np.int64),
            "token_type_ids": np.array([item.type_ids for item in encoded], dtype=np.int64),
        }
        result = self.model.run(None, {key: value for key, value in inputs.items() if key in self.inputs})[0]
        if result.ndim == 3:
            result = result[:,0,:]
        normalized = result / np.linalg.norm(result, axis=1, keepdims=True)
        if normalized.shape != (len(texts),DIMENSIONS) or not np.all(np.isfinite(normalized)):
            raise ValueError("Unexpected embedding output")
        return normalized.astype(np.float32)

def embed_chunks(data_dir, model_dir, threads, batch_size, reverse=False):
    chunk_file = data_dir/"chunks.jsonl"
    coverage_hash = hashlib.file_digest(chunk_file.open("rb"), "sha256").hexdigest()
    data = list(json_lines(chunk_file))
    if not data:
        raise ValueError("No chunks to embed")
    vector_dir = data_dir/"vectors"
    vector_dir.mkdir(exist_ok=True)
    manifest = vector_dir/"manifest.json"
    fingerprint = dict(chunks_sha256=coverage_hash, model_revision=MODEL_REVISION, batch_size=batch_size)
    if manifest.exists() and json.loads(manifest.read_text()) != fingerprint:
        raise ValueError("Existing vectors belong to a different chunk build or batch size")
    manifest.write_text(json.dumps(fingerprint), encoding="utf-8")
    ordered = sorted(enumerate(data), key=lambda pair: pair[1]["token_count"])
    embedder = Embedder(model_dir,threads)
    started = time.monotonic()
    starts = range(0, len(ordered), batch_size)
    for start in reversed(starts) if reverse else starts:
        shard = vector_dir/f"{start:07}.npz"
        if shard.exists():
            continue
        group = ordered[start:start+batch_size]
        matrix = embedder.encode([chunk["text"] for _, chunk in group])
        temporary = shard.with_suffix(f".{os.getpid()}.tmp.npz")
        np.savez(temporary, rows=np.array([i for i, _ in group], dtype=np.int32), vectors=matrix)
        os.replace(temporary,shard)
        if start % (batch_size*25) == 0 or start+batch_size >= len(ordered):
            completed = min(start+batch_size,len(ordered)) if not reverse else len(ordered)-start
            print(f"Embedded {completed:,}/{len(ordered):,} chunk positions "
                  f"in {time.monotonic()-started:.0f} seconds", flush=True)

def main():
    parser = argparse.ArgumentParser(description="Build verse-aware retrieval windows and produce BGE embeddings.")
    parser.add_argument("action",choices=("chunk","verse-chunk","embed","query"))
    parser.add_argument("--data",type=Path,default=DATA)
    parser.add_argument("--model",type=Path,default=MODEL)
    parser.add_argument("--threads",type=int,default=8)
    parser.add_argument("--batch-size",type=int,default=32)
    parser.add_argument("--text")
    parser.add_argument("--reverse",action="store_true",help="Process unembedded shards from the end")
    args=parser.parse_args()
    if args.action=="chunk":
        tokenizer=Tokenizer.from_file(str(args.model/"tokenizer.json"))
        print(f"{write_chunks(tokenizer,args.data):,} retrieval windows",flush=True)
    elif args.action=="verse-chunk":
        tokenizer=Tokenizer.from_file(str(args.model/"tokenizer.json"))
        print(f"{write_atomic_chunks(tokenizer,args.data):,} verse-only windows",flush=True)
    elif args.action=="embed":
        embed_chunks(args.data,args.model,args.threads,args.batch_size,args.reverse)
    else:
        if not args.text:
            parser.error("--text is required for query")
        print(json.dumps(Embedder(args.model,args.threads).encode([QUERY_PREFIX+args.text])[0].tolist()))

if __name__=="__main__":
    main()
