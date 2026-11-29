#!/usr/bin/env python3
"""Extract the 46 official ATR V2 illustrations from the source PDF."""
from pathlib import Path
import json
import re
import fitz
from PIL import Image
from io import BytesIO

ROOT = Path(__file__).resolve().parents[1]
PDF = ROOT / "ATR_x5f_Tout_x5f_Aujourd_x5f_hui.pdf"
OUT = ROOT / "assets" / "atr_v2"

# The PDF captions are misaligned with several illustrations. These slugs
# were checked against the rendered artwork itself, not the printed captions.
WORLD_BY_PAGE = {
    2: ["old-npc-portraits", "ecole-ombres"],
    3: ["creatures-aetheris", "aetheris-cover"],
    4: ["dominion-noir", "valkyrr"],
    5: ["empire-elion", "lycee-ether"],
    6: ["iles-flottantes", "forets-mystiques"],
    7: ["temples-divins", "champs-ruines"],
    8: ["donjons-cristal", "marche-noir"],
    9: ["villes-neon", "ports-mers"],
}
NPCS = [
    "kael", "lyra", "nyx", "zane", "brynhild", "noctis", "ryo", "mama-elda",
    "dorin", "vera", "elia", "captain-drake", "mira", "kai", "yuki", "kenji",
    "nova", "alex", "mia", "orin"
]
BOSSES = [
    "azrael-roi-demon", "morga-sorciere-noire", "korvus-roi-squelette",
    "drakor-dragon-ombre", "seraphiel-ange-corrompu", "dr-vex-savant-fou",
    "vlad-seigneur-vampire", "glacia-reine-demon-glace",
    "terrax-golem-boss", "kage-assassin-masque"
]

def images_on_page(page):
    found = []
    for item in page.get_images(full=True):
        xref = item[0]
        rects = page.get_image_rects(xref)
        if rects:
            found.append((min(rects, key=lambda r: r.y0), xref))
    return [xref for _, xref in sorted(found, key=lambda pair: pair[0].y0)]

def save_image(doc, page_number, xref, category, slug):
    raw = doc.extract_image(xref)["image"]
    image = Image.open(BytesIO(raw))
    if image.mode not in ("RGB", "RGBA"):
        image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
    target = OUT / f"atr_v2_{category}_{slug}.webp"
    image.save(target, "WEBP", quality=88, method=6)
    return {
        "category": category, "name": slug, "file": str(target.relative_to(ROOT)),
        "source_page": page_number, "width": image.width, "height": image.height,
        "bytes": target.stat().st_size
    }

def main():
    if not PDF.exists():
        raise SystemExit(f"Source PDF missing: {PDF}")
    OUT.mkdir(parents=True, exist_ok=True)
    doc = fitz.open(PDF)
    manifest = []
    # World art is mapped page-by-page and top-to-bottom after visually
    # checking the rendered PDF. Do not trust the PDF captions: several are wrong.
    for page_number, slugs in WORLD_BY_PAGE.items():
        page = doc[page_number - 1]
        xrefs = images_on_page(page)
        if len(xrefs) != len(slugs):
            raise RuntimeError(f"Page {page_number}: expected {len(slugs)} world images, found {len(xrefs)}")
        for xref, slug in zip(xrefs, slugs):
            manifest.append(save_image(doc, page_number, xref, "world", slug))

    for category, pages, names in [
        ("npcs", range(17, 27), NPCS),
        ("bosses", range(27, 32), BOSSES)
    ]:
        slugs = iter(names)
        for page_number in pages:
            page = doc[page_number - 1]
            xrefs = images_on_page(page)
            for xref in xrefs:
                try:
                    slug = next(slugs)
                except StopIteration:
                    raise RuntimeError(f"More images than names in {category}")
                manifest.append(save_image(doc, page_number, xref, category, slug))
        try:
            next(slugs)
            raise RuntimeError(f"Not all names received an image in {category}")
        except StopIteration:
            pass
    if len(manifest) != 46:
        raise RuntimeError(f"Expected 46 images, extracted {len(manifest)}")
    output = {
        "title": "ATR — After The Rebirth / Aetheris Visual Pack V2",
        "source": PDF.name, "version": 2, "preserve_existing_assets": True,
        "counts": {"world": 16, "npcs": 20, "bosses": 10},
        "assets": manifest
    }
    (OUT / "manifest.json").write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[ATR V2] Extracted {len(manifest)} WEBP images ({sum(x['bytes'] for x in manifest):,} bytes).")

if __name__ == "__main__":
    main()
