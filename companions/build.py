"""Build static companion records and passage pages from the prepared corpus."""
from __future__ import annotations

import argparse
from collections import defaultdict
from hashlib import md5
from html import escape
import json
from pathlib import Path
import re
from urllib.parse import urlencode, urlsplit

from entries import CHARACTERS, EDITIONS, GLOSSARY, PLACES

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT / "work" / "scripture-index"
DEFAULT_OUTPUT = ROOT / "public" / "companions"
LICENSE = "https://creativecommons.org/licenses/by-nc-sa/3.0/"

STYLES = """
:root { color-scheme: light; font: 100%/1.6 system-ui,sans-serif; color: #292c27; background: #f9f8f2; }
* { box-sizing: border-box; }
body { max-width: 70rem; padding: 1.75rem clamp(1rem,4vw,4rem) 3rem; margin: auto; }
main { min-width: 0; }
h1,h2,h3 { font-family: Georgia,serif; line-height: 1.13; color: #243c33; }
h1 { font-size: clamp(2rem,5vw,3.5rem); margin: .4rem 0 .7rem; }
h2 { font-size: 1.9rem; margin-top: 2rem; }
h3 { margin: 0 0 .5rem; font-size: 1.28rem; }
p { margin: .45rem 0 .75rem; }
a { color: #235547; text-underline-offset: .2em; }
a:focus-visible { outline: 2px solid #235547; outline-offset: 3px; }
nav { display: flex; gap: .75rem 1.3rem; flex-wrap: wrap; margin: 1rem 0 1.6rem; }
.grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(19rem,100%),1fr)); gap: .9rem; }
article { background: #fffefa; border: 1px solid #dadbd2; border-radius: .5rem; padding: 1.05rem; }
article:target { outline: 3px solid #8bad9d; outline-offset: 2px; }
.meta { color: #575e54; font-size: .9rem; }
.refs { padding-left: 1.2rem; margin: .45rem 0 0; }
.passage { margin: 0 0 1rem; }
blockquote { margin: .8rem 0; border-left: 2px solid #8bad9d; padding-left: 1rem; white-space: pre-wrap; overflow-wrap: anywhere; }
"""

def localized_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8", newline="\n")

def known_locators():
    locators = set()
    for rows, position in ((GLOSSARY, 4), (CHARACTERS, 4), (PLACES, 6)):
        for row in rows:
            locators.update(row[position].split())
    return sorted(locators)

def read_passages(source, locators):
    aliases = {}
    for locator in locators:
        alias, ref = locator.split(":", 1)
        aliases[(EDITIONS[alias], ref)] = locator
    requested_editions = {key[0] for key in aliases}
    found = {}
    with (source / "passages.jsonl").open(encoding="utf-8") as file:
        for line in file:
            passage = json.loads(line)
            edition = passage["edition"]
            if edition not in requested_editions:
                continue
            matches = (f"@{passage['position']}", passage["verse_ref"])
            for ref in matches:
                locator = aliases.get((edition, ref))
                if locator:
                    if locator in found:
                        raise ValueError(f"Duplicate source locator {locator}")
                    if ref.startswith("@") and passage["verse_ref"] is not None:
                        raise ValueError(f"Use the source verse number for {locator}")
                    if passage["kind"] == "commentary":
                        raise ValueError(f"Commentary selected for scripture link {locator}")
                    found[locator] = passage
    missing = set(locators) - found.keys()
    if missing:
        raise ValueError(f"Unresolved passage links: {sorted(missing)}")
    return found

def citation(locator, passage):
    alias = locator.split(":", 1)[0]
    ref = passage["verse_ref"]
    section = passage["section_ref"]
    if alias == "gita":
        return "Bhagavad Gita " + ref
    if alias == "rig":
        return "Rigveda " + ref
    if alias == "yoga":
        return "Yoga Sutras " + ref
    if alias == "mand":
        return "Mandukya Upanishad " + ref
    if alias in {"mu1", "mu2"}:
        name, number = ref.split(".", 1)
        return name.replace("-", " ").title() + " " + number
    if alias in {"maha1", "maha2"}:
        book, number = section.split(".", 1)
        return f"Mahabharata {book}.{number}"
    if alias in {"rama", "uttara"}:
        book, number = section.split(".", 1)
        unit = "section" if alias == "uttara" else "canto"
        return f"Ramayana, book {book}, {unit} {number}"
    if alias == "devi":
        return f"Devi Mahatmya, Markandeya Purana canto {section}"
    if alias == "bhag":
        return "Bhagavata Purana " + ref
    raise ValueError(locator)

def edition_url(alias, passage):
    verse = passage["verse_ref"]
    section = passage["section_ref"]
    if alias == "gita":
        return "https://en.wikisource.org/wiki/Bhagavad-Gita_(Besant_4th)/Discourse_" + section
    if alias == "rig":
        book, hymn, _ = verse.split(".")
        return f"https://en.wikisource.org/wiki/The_Hymns_of_the_Rigveda/Book_{book}/Hymn_{hymn}"
    if alias == "bhag":
        canto, chapter = section.split(".")
        return f"https://bhagavata.org/canto{canto}/chapter{int(chapter):02}.html"
    if alias in {"maha1","maha2"}:
        book = section.split(".", 1)[0]
        return f"https://www.ibiblio.org/sripedia/ebooks/mb/m{int(book):02}/index.htm"
    urls = {
        "yoga": "https://www.swamivivekananda.guru/teachings/raja-yoga/patanjalis-yoga-aphorisms",
        "mand": "https://theosislibrary.com/library/verified-upanishads-mandukya",
        "mu1": "https://original.sacred-texts.com/hin/sbe01/index.htm",
        "mu2": "https://original.sacred-texts.com/hin/sbe15/index.htm",
        "rama": "https://www.gutenberg.org/ebooks/24869",
        "uttara": "https://www.gutenberg.org/ebooks/62496",
        "devi": "https://www.wisdomlib.org/hinduism/book/the-markandeya-purana",
    }
    return urls[alias]

def make_link(locator, row, edition):
    alias = locator.split(":", 1)[0]
    selector = row["verse_ref"] or f"passage-{row['position']}"
    identifier = f"{row['edition']}--{re.sub(r'[^a-z0-9-]+', '-', selector.lower()).strip('-')}"
    result = {
        "id": identifier,
        "href": f"passages.html#{identifier}",
        "citation": citation(locator, row),
        "work": edition["work"],
        "edition": row["edition"],
        "edition_label": edition["edition_label"],
        "reference": row["verse_ref"] or row["section_ref"],
        "verse_ref": row["verse_ref"],
        "verse_through": row["verse_through"],
        "position": row["position"],
        "source_path": edition["source_path"],
        "source_line": row["source_line"],
        "source_url": edition_url(alias, row),
        "display": "external" if alias == "bhag" else ("complete_verse" if row["verse_ref"] else "section_excerpt"),
    }
    if alias == "bhag":
        result["attribution"] = "English translation by Anand Aadhar, bhagavata.org"
        result["license_url"] = LICENSE
    else:
        result["text"] = row["content"]
    return result

def all_distinct(rows, label):
    ids = {row[0] for row in rows}
    if len(ids) != len(rows) or not all(re.fullmatch(r"[a-z0-9-]+", k) for k in ids):
        raise ValueError(f"Invalid or duplicate {label} IDs")
    return ids

def records(links):
    all_distinct(GLOSSARY, "glossary")
    character_ids = all_distinct(CHARACTERS, "character")
    all_distinct(PLACES, "place")
    def cited(keys):
        return [links[locator]["id"] for locator in keys.split()]
    glossary = [
        {"id": key, "name": name, "aliases": list(dict.fromkeys(aliases)),
         "description": text, "passage_ids": cited(keys)}
        for key, name, aliases, text, keys in GLOSSARY
    ]
    characters = []
    for key, name, aliases, text, keys, relations in CHARACTERS:
        if unexplained := set(relations) - character_ids:
            raise ValueError(f"Unknown character link for {key}: {sorted(unexplained)}")
        characters.append({
            "id": key, "name": name, "aliases": list(dict.fromkeys(aliases)),
            "description": text, "passage_ids": cited(keys),
            "relationships": [{"character_id": target, "relation": relation}
                              for target, relation in relations.items()],
        })
    features = []
    for key, name, aliases, kind, text, coords, keys, source_url in PLACES:
        geometry = None
        if coords is not None:
            longitude, latitude = coords
            if not (-180 <= longitude <= 180 and -90 <= latitude <= 90 and source_url):
                raise ValueError(f"Invalid coordinates or absent location source: {key}")
            geometry = {"type":"Point", "coordinates":[longitude, latitude]}
        features.append({
            "type": "Feature", "id": key, "geometry": geometry,
            "properties": {"id": key, "name": name, "aliases": aliases, "association": kind,
                           "description": text, "passage_ids": cited(keys), "location_source": source_url},
        })
    return glossary, characters, {"type": "FeatureCollection", "features": features}

def page(title, intro, content, nav):
    return (
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>{escape(title)}</title><style>{STYLES}</style></head>"
        f"<body><header><h1>{escape(title)}</h1><p>{escape(intro)}</p>{nav}</header>"
        f"<main>{content}</main></body></html>\n"
    )

def refs(item, passage_by_id):
    items = []
    for pid in item["passage_ids"]:
        link = passage_by_id[pid]
        items.append(f'<li><a href="{escape(link["href"])}">{escape(link["citation"])}</a></li>')
    return '<ul class="refs">' + "".join(items) + "</ul>"

def render_card(item, namespace, passage_by_id, extra=""):
    variants = ", ".join(n for n in item["aliases"] if n.casefold() != item["name"].casefold())
    alternative = f'<p class="meta">{escape(variants)}</p>' if variants else ""
    return (
        f'<article id="{namespace}-{item["id"]}"><h3>{escape(item["name"])}</h3>{alternative}'
        f'<p>{escape(item["description"])}</p>{extra}{refs(item, passage_by_id)}</article>'
    )

def render_index(glossary, characters, places, passage_by_id):
    nav = ('<nav aria-label="Sections"><a href="#glossary">Glossary</a>'
           '<a href="#characters">Characters</a><a href="#places">Places</a>'
           '<a href="passages.html">Passages</a></nav>')
    sections = []
    terms = [render_card(t, "term", passage_by_id) for t in glossary]
    sections.append('<section id="glossary"><h2>Glossary</h2><div class="grid">' + "".join(terms) + "</div></section>")
    character_name = {item["id"]:item["name"] for item in characters}
    cards = []
    for item in characters:
        rels = [
            f'{escape(r["relation"])} <a href="#character-{r["character_id"]}">'
            f'{escape(character_name[r["character_id"]])}</a>'
            for r in item["relationships"]
        ]
        extra = f'<p class="meta">{" · ".join(rels)}</p>' if rels else ""
        cards.append(render_card(item, "character", passage_by_id, extra))
    sections.append('<section id="characters"><h2>Characters</h2><div class="grid">' + "".join(cards) + "</div></section>")
    cards = []
    labels = {"traditional_association":"Traditional association", "narrative_setting":"Narrative setting",
              "textual_place":"Textual place", "river":"River"}
    for feature in places["features"]:
        item = feature["properties"]
        extras = [labels[item["association"]]]
        if feature["geometry"]:
            longitude, latitude = feature["geometry"]["coordinates"]
            params = urlencode({"mlat":latitude,"mlon":longitude})
            map_url = f"https://www.openstreetmap.org/?{params}#map=11/{latitude}/{longitude}"
            extras.append(f'<a href="{escape(map_url)}">Open modern reference point on map</a>')
        if item["location_source"]:
            extras.append(f'<a href="{escape(item["location_source"])}">Location source</a>')
        cards.append(render_card(item, "place", passage_by_id, '<p class="meta">'+ " · ".join(extras) +"</p>"))
    sections.append('<section id="places"><h2>Places</h2><div class="grid">' + "".join(cards) + "</div></section>")
    return page("Scripture companions", "Explore terms, people, and places through linked passages.", "".join(sections), nav)

def render_passages(links):
    nav = '<nav aria-label="Companions"><a href="index.html">Browse companions</a></nav>'
    cards = []
    for link in links:
        display = {"complete_verse":"Complete verse or sūtra", "section_excerpt":"Section excerpt",
                   "external":"Read at the translator’s site"}[link["display"]]
        if link["display"] == "external":
            edition_text = escape(link["attribution"])
            license_link = f' · <a href="{escape(link["license_url"])}">License</a>'
            text_html = ""
        else:
            edition_text = escape(link["edition_label"])
            license_link = ""
            text_html = f'<blockquote>{escape(link["text"])}</blockquote>'
        cards.append(
            f'<article id="{link["id"]}" class="passage"><h2>{escape(link["citation"])}</h2>'
            f'<p class="meta">{edition_text} · {display}{license_link}</p>{text_html}'
            f'<p><a href="{escape(link["source_url"])}">Open source edition</a></p></article>'
        )
    return page("Companion passages", "Numbering follows the cited edition. Epic excerpts link to the labeled book and section.", "".join(cards), nav)

def build(source, output, audit_path=None):
    locators = known_locators()
    local_rows = read_passages(source, locators)
    editions = {row["id"]: row for row in json.loads((source / "editions.json").read_text(encoding="utf-8"))}
    links = {k: make_link(k, local_rows[k], editions[local_rows[k]["edition"]]) for k in locators}
    all_links = sorted(links.values(), key=lambda p: (p["work"],p["edition"],p["position"]))
    passage_by_id = {link["id"]: link for link in all_links}
    assert len(passage_by_id) == len(all_links)
    for link in all_links:
        assert link["source_line"] > 0 and urlsplit(link["source_url"]).scheme == "https", link["id"]
    glossary, characters, places = records(links)
    output.mkdir(parents=True, exist_ok=True)
    localized_json(output/"glossary.json", glossary)
    localized_json(output/"characters.json", characters)
    localized_json(output/"places.geojson", places)
    localized_json(output/"passages.json", all_links)
    (output/"index.html").write_text(render_index(glossary,characters,places,passage_by_id),encoding="utf-8",newline="\n")
    (output/"passages.html").write_text(render_passages(all_links),encoding="utf-8",newline="\n")
    if audit_path:
        audit_path.parent.mkdir(parents=True,exist_ok=True)
        rows = [{"edition":p["edition"],"position":p["position"],"section_ref":p["section_ref"],
                 "verse_ref":p["verse_ref"],"content_md5":md5(p["content"].encode("utf-8")).hexdigest()}
                for p in local_rows.values()]
        localized_json(audit_path, rows)
    print(f"{len(glossary)} glossary entries, {len(characters)} characters, {len(places['features'])} places, "
          f"{len(all_links)} distinct passages")

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    p.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    p.add_argument("--audit", type=Path)
    args = p.parse_args()
    build(args.source, args.output, args.audit)
