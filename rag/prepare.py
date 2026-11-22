from __future__ import annotations

import argparse
from bisect import bisect_left
import json
import re
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROMAN = dict(zip("IVXLCDM", (1, 5, 10, 50, 100, 500, 1000)))
ORDINAL = {value: index for index, value in enumerate(("first", "second", "third", "fourth"), 1)}
FOOTNOTES = re.compile(r"(?im)^\s*Footnotes\s*$")
PAGE = re.compile(r"\[p\. [^\]\n]+\]")
PROSE_LIMIT = 1000

def slug(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")

def numeral(token: str) -> int:
    if token.isdecimal():
        return int(token)
    digits = [ROMAN[letter] for letter in token.upper()]
    return sum(-value if i + 1 < len(digits) and value < digits[i + 1] else value
               for i, value in enumerate(digits))

def dotted(*parts):
    return ".".join(str(value) for value in parts)

def sections(text: str, pattern: str):
    """Yield (heading match, unmodified body), plus offsets into the source file."""
    matches = list(re.finditer(pattern, text, re.MULTILINE | re.IGNORECASE))
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        yield match, text[match.end():end], match.end()

def clean(text):
    return re.sub(r"\n{3,}", "\n\n", PAGE.sub("", text).replace("[paragraph continues] ", "")).strip()

def paragraphs(text: str):
    for paragraph in re.split(r"\n\s*\n", text):
        paragraph = paragraph.strip()
        if not paragraph:
            continue
        if len(paragraph) <= PROSE_LIMIT:
            yield paragraph
            continue
        # Sentences/lines make useful prose retrieval boundaries. The call sites
        # use this only for contextual material without verse identifiers.
        sentences = re.split(r"(?<=[.!?])\s+|\n(?=\s*\n)", paragraph)
        buffer = ""
        for sentence in sentences:
            if buffer and len(buffer) + len(sentence) > PROSE_LIMIT:
                yield buffer
                buffer = ""
            buffer = " ".join(filter(None, (buffer, sentence)))
        if buffer:
            yield buffer

@dataclass
class Passage:
    section_ref: str
    verse_ref: str | None
    kind: str
    content: str
    source_line: int
    verse_through: str | None = None

class Document:
    def __init__(self, path: Path, corpus: Path):
        self.path = path.relative_to(corpus).as_posix()
        self.key = path.stem
        self.text = path.read_text(encoding="utf-8-sig")
        self.newlines = [match.start() for match in re.finditer("\n", self.text)]
        self.passages: list[Passage] = []
        self.work = self.key
        self.title = self.text.splitlines()[0]
        self.edition = next((line for line in self.text.splitlines()[1:] if line.strip()), self.key)
        self.reference_note = "Source numbering"
        self.priority = 100

    def line(self, offset: int) -> int:
        return self.text.count("\n", 0, offset) + 1

    def add(self, section, content, offset, verse=None, kind=None, through=None):
        content = clean(content)
        if content and re.search(r"\w", content):
            self.passages.append(Passage(section, verse, kind or ("verse" if verse else "passage"),
                                         content, self.line(offset), through))


    def prose(self, section, text, offset, kind="passage"):
        cursor = 0
        for paragraph in paragraphs(text):
            begin = text.find(paragraph, cursor)
            if begin == -1:
                anchor = paragraph.split("\n")[0].split(" ")[:4]
                begin = max(cursor, text.find(" ".join(anchor), cursor))
            self.add(section, paragraph, offset + begin, kind=kind)
            cursor = min(len(text), begin + len(paragraph))

    def numbered(self, section, text, offset, marker, *, kind="verse", min_markers=1, tail_kind="passage"):
        parts = list(sections(text, marker))
        if len(parts) < min_markers:
            self.prose(section, text, offset, tail_kind)
            return
        prefix = text[:parts[0][0].start()]
        self.prose(section, prefix, offset, tail_kind)
        for match, body, start in parts:
            value = str(int(match[1]))
            self.add(section, body, offset + match.start(), dotted(section, value).strip("."), kind)

def strip_notes(text, offset):
    match = FOOTNOTES.search(text)
    if match:
        return text[:match.start()], (text[match.end():], offset + match.end())
    return text, None

def numbered_section(doc, key, text, offset, marker, **kwargs):
    body, notes = strip_notes(text, offset)
    doc.numbered(key, body, offset, marker, **kwargs)
    if notes:
        doc.prose(key, *notes, kind="commentary")

def parse_besant(doc):
    doc.work, doc.priority = "bhagavad-gita", 1
    doc.reference_note = "Besant fourth edition; the opening verse of chapter 13 is numbered 13.1"
    for match, body, offset in sections(doc.text, r"^=== Discourse (\d+) ===$"):
        chapter = match[1]
        for verse, passage, start in sections(body, fr"^{chapter}\.(\d+)[ \t]+"):
            doc.add(chapter, passage, offset + verse.start(), dotted(chapter, verse[1]))

def parse_vedic_hymns(doc):
    doc.work = doc.key.removesuffix("-griffith")
    text = doc.text
    pattern = r"^(?:=== Book (\d+) ===|--- Hymn (\d+\.\d+) ---)$"
    for match, body, offset in sections(text, pattern):
        if match[2]:
            numbered_section(doc, match[2], body, offset, r"^(\d{1,3})\.?[ \t]+")

def parse_samaveda(doc):
    doc.work = "samaveda"
    part, book, chapter = 1, 1, 1
    ordinal = {"first": 1, "second": 2}
    pattern = (r"^(?:PART (FIRST|SECOND)|BOOK ([IVX]+)|CHAPTER ([IVX]+)|"
               r"(DECADE|HYMN) ([IVXLC]+)(?:[. \t]+[^\n]*)?|([IVXLC]+)\.?[ \t]+[^\n]{1,70}(?=\n+[ \t]*1[.,]?[ \t]))\.?[ \t]*$")
    for match, body, offset in sections(doc.text, pattern):
        if match[1]:
            part = ordinal[match[1].lower()]
        elif match[2]:
            book = numeral(match[2])
        elif match[3]:
            chapter = numeral(match[3])
        else:
            unit = match[4].lower() if match[4] else "hymn"
            key = f"{part}.{book}.{chapter}.{unit}-{numeral(match[5] or match[6])}"
            numbered_section(doc, key, body, offset, r"^(\d{1,3})\.[ \t]+")

def parse_bhagavata(doc):
    doc.work = "bhagavata-purana"
    doc.reference_note = "Anand Aadhar edition; some verses are translated as a numbered group"
    canto, chapter = "", ""
    pattern = r"^(?:=== CANTO (\d+):[^\n]+===|Chapter (\d+)\b[^\n]*)$"
    marker = r"(?<![\w\[(])\((\d{1,3})(?:[ \t]*[-–—][ \t]*(\d{1,3}))?\)[ \t]+"
    for match, body, offset in sections(doc.text, pattern):
        if match[1]:
            canto = match[1]
            continue
        chapter = match[2]
        key = dotted(canto, chapter)
        # Cross-references in the translator's parentheticals can look like verse
        # markers. Require increasing source labels and a verse 1 for exact lookup.
        if key == "12.13":
            body = re.split(r"(?mi)^\s*(?:Copyright|Creative Commons|Translation:)\b", body, maxsplit=1)[0]
        footnote = re.search(r"(?mi)^\s*(?:\*(?:\*|\d)*:|Thus (?:the |ends ))", body)
        if footnote:
            notes = (body[footnote.start():], offset + footnote.start())
            body = body[:footnote.start()]
        else:
            notes = None
        last = 0
        boundaries = []
        for candidate in re.finditer(marker, body):
            first = int(candidate[1])
            end = int(candidate[2] or candidate[1])
            if 1 <= first - last <= (1 if last == 0 else 4) and first <= end <= first + 10:
                boundaries.append((candidate, first, end))
                last = end
        if not boundaries:
            doc.prose(key, body, offset)
            continue
        doc.prose(key, body[:boundaries[0][0].start()], offset)
        for i, (candidate, first, end) in enumerate(boundaries):
            stop = boundaries[i+1][0].start() if i+1 < len(boundaries) else len(body)
            doc.add(key, body[candidate.end():stop], offset + candidate.start(), dotted(key, first),
                    through=dotted(key, end) if end > first else None)
        if notes:
            doc.prose(key, *notes, kind="commentary")

def parse_muller(doc):
    doc.work = "upanishads"
    work_name = ""
    titles = r"^##### (.+?) #####\s*$|^=== (.+?) ===[ \t]*$"
    for match, body, offset in sections(doc.text, titles):
        if match[1]:
            work_name = slug(match[1])
            continue
        label = match[2]
        parts = re.findall(r"\b(?:[IVX]+|\d+)\b", label)
        if parts:
            ref = dotted(*(numeral(value) for value in parts))
        elif "question" in label.lower() or "prap" in label.lower():
            sequence = ("first","second","third","fourth","fifth","sixth","seventh")
            ref = str(sequence.index(label.split()[0].lower())+1)
        elif work_name == "isha-upanishad":
            ref = ""
        else:
            ref = slug(label)
        key = work_name if not ref else dotted(work_name, ref)
        if work_name == "isha-upanishad":
            editorial = re.search(r"(?m)^_{5,}[ 	]*$", body)
            if editorial:
                numbered_section(doc, key, body[:editorial.start()], offset, r"^(\d{1,3})\.[ 	]+")
                doc.prose(key, body[editorial.end():], offset + editorial.end(), "commentary")
                continue
        numbered_section(doc, key, body, offset, r"^(\d{1,3})\.[ \t]+")

def parse_yoga(doc):
    doc.work = "yoga-sutras"
    for match, body, offset in sections(doc.text, r"^=== Chapter ([IVX]+) ===$"):
        key = str(numeral(match[1]))
        markers = list(sections(body, r"^([^\n]*[\u0900-\u097f][^\n]*?॥[०-९]+॥[^\n]*)\s*$"))
        if not markers:
            doc.prose(key, body, offset)
            continue
        doc.prose(key, body[:markers[0][0].start()], offset)
        for numbered, text, start in markers:
            label = re.search(r"॥([०-९]+)॥", numbered[1])
            verse = str(int(label[1]))
            english = re.search(fr"(?m)^\s*{verse}\.[ \t]+.*$", text)
            if not english:
                doc.prose(key, body[numbered.start():start + len(text)], offset + numbered.start())
                continue
            doc.add(key, numbered[1].strip()+"\n"+english[0].strip(), offset + numbered.start(),
                    dotted(key, verse), "sutra")
            doc.prose(key, text[english.end():], offset + start + english.end(), "commentary")

def parse_brahma(doc):
    doc.work = "brahma-sutras"
    if "shankara" in doc.key:
        for match, body, offset in sections(doc.text, r"^=== ([IVX]+), (\d+), (\d+) ===$"):
            chapter = dotted(numeral(match[1]), match[2])
            ref = dotted(chapter, match[3])
            parsed = re.search(fr"(?m)^{match[3]}\.[ \t]+(.+)$", body)
            if not parsed:
                doc.prose(ref, body, offset, "commentary")
                continue
            doc.prose(ref, body[:parsed.start()], offset, "commentary")
            doc.add(chapter, parsed[1], offset+parsed.start(), ref, "sutra")
            doc.prose(ref, body[parsed.end():], offset+parsed.end(), "commentary")
        return
    chapter = pada = 0
    for match, body, offset in sections(doc.text, r"^(FIRST|SECOND|THIRD|FOURTH) (ADHYÂYA|PÂDA)\.?[ \t]*$"):
        if match[2].upper() == "ADHYÂYA":
            chapter = ORDINAL[match[1].lower()]
            continue
        pada = ORDINAL[match[1].lower()]
        key = dotted(chapter,pada)
        boundaries = list(sections(body, r"^(\d{1,3})\.[ \t]+"))
        if boundaries:
            doc.prose(key, body[:boundaries[0][0].start()], offset, "commentary")
        for verse, text, start in boundaries:
            translation, _, notes = text.partition("\n\n")
            doc.add(key, translation, offset+verse.start(), dotted(key, verse[1]), "sutra")
            doc.prose(dotted(key,verse[1]), notes, offset+start+len(translation)+2, "commentary")

def parse_structured_prose(doc, pattern, label, kind="passage"):
    for heading, content, offset in sections(doc.text, pattern):
        section, current_kind = label(heading)
        doc.prose(section, content, offset, current_kind or kind)

def parse(doc):
    key = doc.key
    if "gita-besant" in key:
        parse_besant(doc)
    elif key in {"rigveda-griffith","atharvaveda-griffith"}:
        parse_vedic_hymns(doc)
    elif key == "samaveda-griffith":
        parse_samaveda(doc)
    elif key.startswith("bhagavata-purana"):
        parse_bhagavata(doc)
    elif key.startswith("upanishads-muller"):
        parse_muller(doc)
    elif key.startswith("brahma-sutras"):
        parse_brahma(doc)
    elif key == "yoga-sutras-vivekananda":
        parse_yoga(doc)
    elif key == "mandukya-upanishad-hume":
        doc.work, doc.priority = "mandukya-upanishad", 1
        numbered_section(doc, "", doc.text, 0, r"^(\d+)\.[ \t]+")
    elif key == "brihadaranyaka-upanishad-6-4-hume":
        doc.work = "upanishads"
        numbered_section(doc, "brihadaranyaka-upanishad.6.4", doc.text, 0, r"^(\d+)\.[ \t]+")
    elif key == "white-yajurveda-griffith":
        doc.work = "white-yajurveda"
        for match, body, offset in sections(doc.text, r"^=== Book (\d+) ===$"):
            numbered_section(doc, match[1], body, offset, r"^(\d+)\.?[ \t]+")
    elif key == "black-yajurveda-keith":
        doc.work = "black-yajurveda"
        for match, body, offset in sections(doc.text, r"^([IVX]+)\.[ \t]*(\d+)\.[ \t]*(\d+)\.?[ \t]*$"):
            doc.add(dotted(numeral(match[1]),match[2]), body, offset, dotted(numeral(match[1]),match[2],match[3]), "section")
    elif key.startswith("shatapatha-brahmana"):
        doc.work = "shatapatha-brahmana"
        for match, body, offset in sections(doc.text, r"^=== ([IVX]+),[ \t]*(\d+),[ \t]*(\d+)[^\n]*===$"):
            key = dotted(numeral(match[1]),match[2],match[3])
            def marker(m):
                raw = m[1]
                # The archive concatenates the anchor's number with the visible number.
                middle = len(raw)//2
                return raw[:middle] if len(raw)%2 == 0 and raw[:middle]==raw[middle:] else raw
            body_text, notes = strip_notes(body,offset)
            verse_pattern = fr"^{key.replace('.',':')}:([0-9]+)\.[ \t]+"
            found = list(sections(body_text, verse_pattern))
            if found:
                doc.prose(key, body_text[:found[0][0].start()], offset)
            else:
                doc.prose(key,body_text,offset)
            for verse, text, start in found:
                doc.add(key,text,offset+verse.start(),dotted(key,marker(verse)),"paragraph")
            if notes:
                doc.prose(key,*notes,kind="commentary")
    elif doc.path.startswith("mahabharata/"):
        doc.work = "mahabharata"
        book = int(key.split("-")[1])
        doc.edition = f"Kisari Mohan Ganguli (1883–96) · Book {book}"
        expr = r"^(?:SECTION ([IVXLCM]+)\.?|(\d+))[ \t]*$"
        parse_structured_prose(doc,expr,lambda m: (dotted(book,numeral(m[1] or m[2])),None))
    elif key == "valmiki-ramayana-griffith":
        doc.work = "valmiki-ramayana"
        book = 1
        for match, body, offset in sections(doc.text, r"^(?:BOOK ([IVX]+)\.[^\n]*|Canto ([IVX]+)\.[^\n]*|Uttarakánda\.[^\n]*|ADDITIONAL NOTES|INDEX OF PRINCIPAL NAMES|FOOTNOTES)[ \t]*$"):
            if match[1]:
                book = numeral(match[1])
            elif match[2]:
                doc.prose(dotted(book,numeral(match[2])),body,offset)
            else:
                doc.prose("7" if "uttarak" in match[0].lower() else "notes",body,offset,"commentary")
    elif key == "valmiki-ramayana-uttara-kanda-dutt":
        doc.work = "valmiki-ramayana"
        parse_structured_prose(doc,r"^SECTION ([IVXLC]+)\.[ \t]*$",lambda m:(dotted(7,numeral(m[1])),None))
        doc.reference_note = "Dutt's print section labels contain irregularities; use as printed"
    elif key.startswith("bhagavad-gita"):
        doc.work = "bhagavad-gita"
        pattern = r"^=== Chapter (\d+) ===$" if "telang" in key else r"^[ \t]*CHAPTER ([IVX]+)[ \t]*$"
        for match, body, offset in sections(doc.text,pattern):
            ref = str(numeral(match[1]))
            body, notes = strip_notes(body,offset)
            doc.prose(ref,body,offset)
            if notes:
                doc.prose(ref,*notes,kind="commentary")
        doc.reference_note = "Chapter-level edition"
    elif key.startswith("devi-mahatmya"):
        doc.work = "devi-mahatmya"
        parse_structured_prose(doc,r"^=== Markandeya Purana (\d+) [^\n]+===$",lambda m:(m[1],None))
    elif key.startswith("mandukya-karika"):
        doc.work = "mandukya-karika"
        parse_structured_prose(doc,r"^(?:=== Chapter (I) ===|CHAPTER ([IVX]+)\.)[ \t]*$",
                               lambda m:(str(numeral(m[1] or m[2])),"commentary"))
        doc.reference_note = "OCR transcription with interleaved commentary; chapter-level references"
    else:
        raise ValueError(f"Unsupported corpus source: {doc.path}")
    if not doc.passages:
        raise ValueError(f"No passages: {doc.path}")

def prepare(corpus: Path, out: Path):
    out.mkdir(parents=True,exist_ok=True)
    documents = []
    counts = {}
    with (out/"passages.jsonl").open("w",encoding="utf-8",newline="\n") as target:
        for path in sorted(corpus.rglob("*.txt")):
            doc = Document(path,corpus)
            parse(doc)
            ids = set()
            for position, passage in enumerate(doc.passages,1):
                key = passage.verse_ref
                # Duplicate labels in a legacy transcription cannot identify a unique verse.
                if key and key in ids:
                    passage.kind = "passage"
                    passage.verse_ref = passage.verse_through = None
                elif key:
                    ids.add(key)
                item = {"edition":doc.key,"position":position,**asdict(passage)}
                target.write(json.dumps(item,ensure_ascii=False)+"\n")
            documents.append({"id":doc.key,"work":doc.work,"title":doc.title,"edition_label":doc.edition,
                              "source_path":doc.path,"reference_note":doc.reference_note,"priority":doc.priority})
            counts[doc.key] = {"passages":len(doc.passages),"numbered":len(ids)}
    (out/"editions.json").write_text(json.dumps(documents,ensure_ascii=False,indent=2),encoding="utf-8")
    (out/"coverage.json").write_text(json.dumps(counts,indent=2),encoding="utf-8")
    print(f"{len(documents)} editions or volumes; {sum(c['passages'] for c in counts.values()):,} passages; "
          f"{sum(c['numbered'] for c in counts.values()):,} numbered passages")
    return counts

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Extract citation-sized passages from the fixed scripture corpus.")
    parser.add_argument("--corpus",type=Path,default=ROOT/"corpus")
    parser.add_argument("--out",type=Path,default=ROOT/"work"/"scripture-index")
    args=parser.parse_args()
    prepare(args.corpus,args.out)

