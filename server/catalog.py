from collections import defaultdict
import json
from pathlib import Path
stage = Path("work/scripture-index")
grouped = defaultdict(list)
for item in json.loads((stage/"editions.json").read_text(encoding="utf-8")):
    grouped[item["work"]].append(item)
examples = {}
specific = {}
for line in (stage/"passages.jsonl").open(encoding="utf-8"):
    p = json.loads(line)
    key = p["edition"]
    if p["kind"] != "commentary":
        ref = p["verse_ref"] or p["section_ref"]
        if ref:
            examples.setdefault(key, ref)
        if p["verse_ref"] and "-upanishad." in p["verse_ref"] and any(e["id"] == key for e in grouped["upanishads"]):
            name, ref = p["verse_ref"].split(".", 1)
            specific.setdefault(name, {})
            specific[name].setdefault(key, ref)
titles = {
    "bhagavad-gita":"Bhagavad Gītā", "rigveda":"Rigveda", "samaveda":"Sāmaveda", "yajurveda":"Yajurveda",
    "atharvaveda":"Atharvaveda", "brahma-sutras":"Brahma Sūtras", "mandukya-upanishad":"Māṇḍūkya Upaniṣad",
    "valmiki-ramayana":"Vālmīki Rāmāyaṇa", "mahabharata":"Mahābhārata", "yoga-sutras":"Yoga Sūtras",
}
preferred = ["bhagavad-gita", "rigveda", "samaveda", "yajurveda", "atharvaveda"]
result = []
for work in sorted(grouped, key=lambda k: (preferred.index(k) if k in preferred else len(preferred), k)):
    items = sorted(grouped[work], key=lambda e: (e["priority"],e["id"]))
    title = titles.get(work, items[0]["title"])
    if work == "upanishads":
        for upanishad, editions in sorted(specific.items()):
            opts = [{"id":e["id"],"label":e["edition_label"]} for e in items if e["id"] in editions]
            result.append({"work":upanishad,"title":upanishad.replace("-", " ").title(),
                           "example":editions[opts[0]["id"]], "editions":opts})
    else:
        opts = [{"id":e["id"],"label":e["edition_label"]} for e in items]
        sample = {"bhagavad-gita":"2.47","rigveda":"10.129.1","yoga-sutras":"1.2"}.get(work,examples.get(items[0]["id"],"1"))
        result.append({"work":work,"title":title,"example":sample,"editions":opts})
Path("public/catalog.json").write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
print("Catalog works:", ", ".join(e["work"] for e in result))
