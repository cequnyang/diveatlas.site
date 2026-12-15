"""Give dive-site cards their site's own photo in the HTML itself.

Generated list, region and nearby-site cards were written while most sites
only had an illustrative feature photo (share-preview/v1/features/...). Most
of those sites now have an attributed photo in assets/dive-sites/assignments.json,
but the cards only switched to it in the browser, after
js/dive-site-reviewed-thumbnails.js had fetched the site's record and decoded
the image; on a slow connection visitors kept seeing the stand-in.

install() rewrites such a card's <img> to the site's photo, with the same
URL, credit and data-reviewed-thumbnail marker the browser script would set,
so the script finds the card already done. Cards for sites without a photo
keep their illustrative image.

Run as a script to update the tracked pages:
    python -m tools.card_photos
"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools.reviewed_photo_browser_data import ASSIGNMENTS, catalog_record  # noqa: E402

CARD_IMAGE = re.compile(
    r'(<a\b[^>]*\bhref="/dive-sites/(?P<slug>[^"/?#]+)/"[^>]*>\s*)'
    r'<img class="site-recommendations__image" src="https://assets\.diveatlas\.site/share-preview/v1/features/[^"]*"'
    r'(?P<rest>[^>]*)>'
)
TITLE = re.compile(r'\s+title="[^"]*"')


class CardPhotos:
    def __init__(self, root: Path = ROOT):
        assignments = json.loads((root / ASSIGNMENTS).read_text(encoding='utf-8'))
        self.by_slug: dict[str, dict] = {}
        for entry in assignments:
            if entry.get('role') == 'main' and entry.get('slug'):
                self.by_slug[entry['slug']] = catalog_record(root, entry)

    def install(self, markup: str) -> str:
        if 'share-preview/v1/features/' not in markup:
            return markup

        def replace(match: re.Match) -> str:
            photo = self.by_slug.get(match['slug'])
            # A relative path would resolve against each page's own folder.
            if not photo or not photo['src'].startswith(('https://', '/')):
                return match[0]
            rest = TITLE.sub('', match['rest'])
            # credit already starts with the label, as on the detail page.
            title = photo['credit']
            return (f'{match[1]}<img class="site-recommendations__image" src="{html.escape(photo["src"])}"'
                    f' data-reviewed-thumbnail="{html.escape(photo["siteId"])}"{rest}'
                    f' title="{html.escape(title)}">')

        return CARD_IMAGE.sub(replace, markup)


def main() -> None:
    cards = CardPhotos(ROOT)
    changed = 0
    for path in ROOT.glob('**/*.html'):
        relative = path.relative_to(ROOT).parts
        if relative[0] in {'node_modules', '_site', 'data', '.cache', '.claude'} or relative[0].startswith('.'):
            continue
        # Bytes in and out keep each page's line endings untouched.
        source = path.read_bytes().decode('utf-8')
        updated = cards.install(source)
        if updated != source:
            path.write_bytes(updated.encode('utf-8'))
            changed += 1
    print(f'Updated card photos in {changed} pages')


if __name__ == '__main__':
    main()
