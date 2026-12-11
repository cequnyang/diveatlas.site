"""One attribution presentation for every map and image.

Credits sit in MapLibre's compact pill: a white pill whose round (i) button
shows or hides them (styles in assets/attribution.css, browser helper in
js/attribution.js). Native details and summary elements do the toggling, so
generated pages work without scripts. ``install_attribution_pills`` upgrades
older generated pages at publication, without rewriting the source trees.
"""

import re

PILL_CLASS = "attribution-pill"
HOST_CLASS = "attribution-pill-host"
TOGGLE_LABEL = "Toggle attribution"
STYLESHEET = '<link rel="stylesheet" href="/assets/attribution.css?v=1">'
SCRIPT = '<script src="/js/attribution.js?v=1" defer></script>'

_PILL = re.compile(r'<details\b[^>]*class="attribution-pill[^"]*"[^>]*>.*?</details>', re.S)
_INNER = re.compile(r'<span class="attribution-pill__inner">(.*)</span></details>\s*$', re.S)


def attribution_pill(inner_html: str, *, open: bool = True, extra_class: str = "") -> str:
    """Wrap credits (already-escaped markup) in the shared pill."""
    classes = f"{PILL_CLASS} {extra_class}".strip()
    return (f'<details class="{classes}"{" open" if open else ""}>'
            f'<summary class="attribution-pill__toggle" title="{TOGGLE_LABEL}" aria-label="{TOGGLE_LABEL}"></summary>'
            f'<span class="attribution-pill__inner">{inner_html}</span></details>')


def attribution_content(markup: str) -> str:
    """The credits inside a pill, or the markup itself when it holds none."""
    pill = _PILL.search(markup)
    if not pill:
        return markup
    inner = _INNER.search(pill[0])
    return inner[1] if inner else markup


def _with_class(open_tag: str, class_name: str) -> str:
    match = re.search(r'\sclass="([^"]*)"', open_tag)
    if match:
        if class_name in match[1].split():
            return open_tag
        return open_tag[:match.start(1)] + f"{match[1]} {class_name}" + open_tag[match.end(1):]
    return open_tag[:-1] + f' class="{class_name}">'


def _host(open_tag: str, content: str, close_tag: str, *, open: bool = True) -> str:
    if PILL_CLASS in content:
        return open_tag + content + close_tag
    return _with_class(open_tag, HOST_CLASS) + attribution_pill(content.strip(), open=open) + close_tag


def install_attribution_pills(markup: str) -> str:
    """Give generated photo and map credits the shared pill; idempotent."""
    # Photo credits in the detail and destination heroes.
    def figure(match: re.Match) -> str:
        return re.sub(r'(<figcaption\b[^>]*>)(.*?)(</figcaption>)',
                      lambda m: _host(m[1], m[2], m[3]), match[0], count=1, flags=re.S)
    markup = re.sub(r'<figure\b[^>]*class="site-photo\b[^"]*"[^>]*>.*?</figure>', figure, markup, flags=re.S)
    # Region and destination photo frames, including the empty host the region
    # browser fills in the browser. Their credits hold no nested div.
    markup = re.sub(r'(<div\b[^>]*class="destination-photo-credit-overlay\b[^"]*"[^>]*>)(.*?)(</div>)',
                    lambda m: _host(m[1], m[2], m[3]), markup, flags=re.S)
    # The destination location map is small, so its credits start folded.
    markup = re.sub(r'(<div\b[^>]*class="destination-map-inset__credits\b[^"]*"[^>]*>)(.*?)(</div>)',
                    lambda m: _host(m[1], m[2], m[3], open=False), markup, flags=re.S)
    if PILL_CLASS in markup:
        markup = install_attribution_assets(markup)
    return markup


def install_attribution_assets(markup: str) -> str:
    """Add the shared styles and script to a page that shows credits."""
    assets = []
    if "/assets/attribution.css" not in markup:
        assets.append(STYLESHEET)
    if "/js/attribution.js" not in markup:
        assets.append(SCRIPT)
    if not assets or not re.search(r"</head\s*>", markup, flags=re.I):
        return markup
    return re.sub(r"</head\s*>", lambda match: "\n".join(assets) + "\n" + match.group(), markup, count=1, flags=re.I)
