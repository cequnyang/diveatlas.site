"""Apply the shown destination names (tools/destination_index.display_name) to generated pages in place.

The full generator (tools/generate_seo_pages.py) writes these names itself; this script gives
the already-generated static pages the same text without rebuilding them: it replaces the
recorded region name ("Philippines Puerto Galera") with the name shown ("Puerto Galera") as
text in the pages under regions/, dive-sites/, species/, best-diving/, destinations/ and
compare/. URLs, area keys and image links are lowercase slugs and are left alone.

    python tools/apply_destination_display_names.py            # write the changes
    python tools/apply_destination_display_names.py --dry-run  # only list them
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

try:
    from .destination_index import display_name, strip_country_prefix
except ImportError:
    from destination_index import display_name, strip_country_prefix

ROOT = Path(__file__).resolve().parents[1]
FOLDERS = ("regions", "dive-sites", "species", "best-diving", "destinations", "compare")
# Region names are rendered as text; never inside a URL, an attribute value that is a link,
# or a lowercase key. Words and hyphens around a name mean it is part of something longer.
BOUNDARY_BEFORE = r"(?<![\w%/=.-])"
BOUNDARY_AFTER = r"(?![\w-])"


def recorded_pairs(root: Path = ROOT) -> dict[str, str]:
    """Recorded region name -> name shown, for regions whose name repeats their country."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import generate_seo_pages as seo
    renames: dict[str, str] = {}
    for row in seo.load_rows():
        country, region = str(seo.row_value(row, 9)), str(seo.row_value(row, 10))
        if region and strip_country_prefix(country, region) != region:
            renames[region] = display_name(country, region)
    return renames


def patterns(renames: dict[str, str]) -> list[tuple[re.Pattern[str], str]]:
    # Longest first: "Jordan Aqaba | Red Sea" before "Jordan Aqaba".
    return [(re.compile(BOUNDARY_BEFORE + re.escape(old) + BOUNDARY_AFTER), new)
            for old, new in sorted(renames.items(), key=lambda item: -len(item[0]))]


def apply(renames: dict[str, str], root: Path = ROOT, dry_run: bool = False) -> dict[str, int]:
    rules = patterns(renames)
    changed: dict[str, int] = {}
    for folder in FOLDERS:
        for path in sorted((root / folder).rglob("*")):
            # Pages only: the .json files hold records (a region is a key there), and the
            # recommendation-candidate file's name is a hash of its content.
            if path.suffix != ".html" or not path.is_file():
                continue
            text = path.read_bytes().decode("utf-8")
            count = 0
            for pattern, new in rules:
                text, n = pattern.subn(new, text)
                count += n
            if count:
                changed[path.relative_to(root).as_posix()] = count
                if not dry_run:
                    path.write_bytes(text.encode("utf-8"))
    return changed


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    renames = recorded_pairs()
    print(json.dumps(renames, ensure_ascii=False, indent=1))
    changed = apply(renames, dry_run=args.dry_run)
    print(f"{len(changed)} files, {sum(changed.values())} replacements" + (" (dry run)" if args.dry_run else ""))


if __name__ == "__main__":
    main()
