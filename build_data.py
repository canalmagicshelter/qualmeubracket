#!/usr/bin/env python3
"""Gera combos.json e mld.json.

Uso: python3 -I build_data.py [variants.json já baixado]
"""
import codecs
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
VARIANTS_URL = "https://json.commanderspellbook.com/variants.json"
UA = {"User-Agent": "bracket-check/0.1", "Accept": "application/json"}

# Só conta combo que trava, faz loop ou vence (texto da tabela oficial).
RELEVANT = ("infinite", "win the game", "lose the game", "lock", "each opponent loses")

# Candidatas a destruição de terrenos em massa; o Commander Spellbook confirma cada uma.
MLD_QUERY = '(o:"destroy all lands" or o:"destroy all nonbasic lands" or o:"sacrifice all lands" or o:"destroy all permanents" or o:"lands don\'t untap")'
MLD_EXTRA = [
    "Armageddon", "Ravages of War", "Jokulhaups", "Obliterate", "Decree of Annihilation", "Ruination",
    "Blood Moon", "Magus of the Moon", "Winter Orb", "Static Orb", "Back to Basics", "Wildfire",
    "Destructive Force", "Burning of Xinye", "Cataclysm", "Catastrophe", "Impending Disaster",
    "Keldon Firebombers", "Boom // Bust", "Death Cloud", "Epicenter", "Fall of the Thran",
    "Global Ruin", "Hokori, Dust Drinker", "Limited Resources", "Mana Vortex", "Sunder", "Stasis",
    "Rising Waters", "Tsunami", "Acid Rain", "Boil", "Boiling Seas", "Flashfires", "Smokestack",
]


def request(url, body=None):
    headers = dict(UA)
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=headers)
    return urllib.request.urlopen(req, timeout=600)


def iter_variants(stream):
    """Lê o array "variants" um item por vez (o arquivo tem centenas de MB)."""
    decoder = json.JSONDecoder()
    utf8 = codecs.getincrementaldecoder("utf-8")()
    buf = ""
    started = False
    while True:
        chunk = stream.read(1 << 20)
        buf += utf8.decode(chunk, final=not chunk)
        if not started:
            i = buf.find('"variants"')
            j = buf.find("[", i) if i >= 0 else -1
            if j < 0:
                if not chunk:
                    raise ValueError("array de variantes não encontrado")
                continue
            buf = buf[j + 1:]
            started = True
        pos = 0
        while True:
            while pos < len(buf) and buf[pos] in " \r\n\t,":
                pos += 1
            if pos < len(buf) and buf[pos] == "]":
                return
            try:
                item, pos = decoder.raw_decode(buf, pos)
            except json.JSONDecodeError:
                break
            yield item
        buf = buf[pos:]
        if not chunk:
            raise ValueError("arquivo incompleto")


def build_combos(stream):
    combos = {}
    total = 0
    for v in iter_variants(stream):
        total += 1
        uses = v.get("uses", [])
        if len(uses) != 2 or v.get("requires"):
            continue
        if not v.get("legalities", {}).get("commander", True):
            continue
        results = [p["feature"]["name"] for p in v.get("produces", [])]
        relevant = [r for r in results if any(k in r.lower() for k in RELEVANT)]
        if not relevant:
            continue
        names = sorted(u["card"]["name"] for u in uses)
        commander = [u["card"]["name"] for u in uses if u.get("mustBeCommander")]
        combos[tuple(names)] = [names[0], names[1], relevant[:3], v["id"], commander]
    return total, sorted(combos.values())


def build_mld():
    names = set(MLD_EXTRA)
    url = "https://api.scryfall.com/cards/search?q=" + urllib.parse.quote(MLD_QUERY + " legal:commander")
    while url:
        page = json.load(request(url))
        names.update(c["name"] for c in page["data"])
        url = page.get("next_page")
    names = sorted(names)
    confirmed = []
    for i in range(0, len(names), 80):
        body = {"main": [{"card": n} for n in names[i:i + 80]], "commanders": []}
        result = json.load(request("https://backend.commanderspellbook.com/estimate-bracket", body))
        confirmed += [c["card"]["name"] for c in result["cards"] if c.get("massLandDenial")]
    return sorted(set(confirmed))


def save(name, data):
    with open(os.path.join(ROOT, name), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def main():
    source = open(sys.argv[1], "rb") if len(sys.argv) > 1 else request(VARIANTS_URL)
    with source:
        total, combos = build_combos(source)
    if len(combos) < 100:
        sys.exit(f"só {len(combos)} combos em {total} variantes; não vou sobrescrever a base")
    save("combos.json", combos)
    mld = build_mld()
    save("mld.json", mld)
    print(f"{total} variantes, {len(combos)} combos de duas cartas, {len(mld)} cartas de destruição de terrenos")


if __name__ == "__main__":
    main()
