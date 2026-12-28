"""Install the shared header on every published HTML entry point."""

import json
import re
from html import escape
from pathlib import Path

if __package__:
    from .attribution_markup import install_attribution_pills
else:
    from attribution_markup import install_attribution_pills


ICON_SPRITE = '/assets/icons.svg?v=5a48745e7d'
# Exact markup of the UI icons pasted into pages generated before the sprite,
# with its replacement. tools/serve_test_site.js reads the same file.
ICON_SWAPS = json.loads(Path(__file__).with_name('static_icon_swaps.json').read_text(encoding='utf-8'))


def ui_icon(name: str, size: int, class_name: str = '') -> str:
    """The markup js/icons.js draws, for page generators."""
    classes = f'icon icon--{size} {class_name}'.rstrip()
    return f'<svg class="{classes}" aria-hidden="true"><use href="{ICON_SPRITE}#{name}"/></svg>'


def install_static_icons(markup: str) -> str:
    """Swap the old pasted icons on already generated pages; idempotent."""
    if '<svg' in markup:
        for old, new in ICON_SWAPS:
            markup = markup.replace(old, new)
    return markup


# A <use> of the sprite file is requested late on a slow connection, so a page
# carries copies of the symbols it shows before scripts run, as index.html does.
# tools/static_icons.js does the same for the 8765 test server.
_ROOT = Path(__file__).resolve().parents[1]
_SPRITE_USE = r'use href="/assets/icons\.svg\?v=[0-9a-f]+#([a-z0-9-]+)"'
# Matched after a leading "<", which lets the search skip from tag to tag.
_NOT_MARKUP = r'((?:script|template)\b.*?</(?:script|template)\s*>|!--.*?-->)'
_HEADER_SCRIPT = re.compile(r'<script\b[^>]*src="/js/(?:site-header|seo-page-controls|seo-browse-header)\.js')
_SYMBOLS = {match[1]: ''.join(line.strip() for line in match[0].splitlines()) for match in re.finditer(
    r'<symbol id="([a-z0-9-]+)".*?</symbol>', (_ROOT / 'assets/icons.svg').read_text(encoding='utf-8'), re.S)}
# What js/site-header.js draws when it replaces a page's header.
HEADER_ICONS = frozenset(re.findall('<' + _SPRITE_USE, (_ROOT / 'js/site-header.js').read_text(encoding='utf-8')))


def install_inline_icons(markup: str) -> str:
    """Inline the symbols of a page's static and header icons; idempotent."""
    if 'class="icon-inline-symbols"' in markup:
        return markup
    body = next((match for match in re.finditer(r'<(?:' + _NOT_MARKUP + r'|body\b[^>]*>)', markup, re.S | re.I)
                 if not match[1]), None)
    if not body:
        return markup
    names = set(HEADER_ICONS) if _HEADER_SCRIPT.search(markup) else set()

    def local(match):
        if match[1]:
            return match[0]
        names.add(match[2])
        return f'<use href="#icon-{match[2]}"'
    markup = re.sub('<(?:' + _NOT_MARKUP + '|' + _SPRITE_USE + ')', local, markup, flags=re.S | re.I)
    if not names:
        return markup
    holder = ('\n<svg class="icon-inline-symbols" width="0" height="0" style="position:absolute;overflow:hidden" aria-hidden="true">'
              + ''.join(_SYMBOLS[name].replace(f'id="{name}"', f'id="icon-{name}"', 1) for name in sorted(names))
              + '</svg>')
    return markup[:body.end()] + holder + markup[body.end():]


def site_header_fallback() -> str:
    """Useful without JavaScript; the runtime expands it into the full header."""
    return ('<header class="site-header"><a class="brand" href="/" aria-label="DiveAtlas home">'
            '<img src="/assets/diveatlas-logo.svg?v=3" alt="DiveAtlas"></a>'
            '<div class="top-menu-version" data-version="0.0.1" aria-label="DiveAtlas version 0.0.1" hidden>v0.0.1</div></header>')


def shared_header_assets(version: str | None = None) -> str:
    release = f' data-app-version="{escape(version, quote=True)}"' if version else ''
    # Same version site-header.js asks for, so the runtime does not refetch it.
    return ('<link rel="preload" href="/assets/icons.svg?v=5a48745e7d" as="image" type="image/svg+xml">\n'
            '<link rel="stylesheet" href="/assets/site-header.css?v=18">\n'
            '<link rel="stylesheet" href="/assets/search-results-menu.css?v=37">\n'
            f'<script src="/js/site-header.js?v=31"{release} defer></script>\n')


# Every page picks its first-paint theme the same way: the visitor's own toggle
# choice when saved, otherwise the system light/dark setting. Keep in step with
# the boot script at the top of index.html.
THEME_BOOT_SCRIPT = (
    "<script>(() => { let theme = null; try { theme = localStorage.getItem('global-coral-map-theme'); } catch (_) {} if (theme !== 'dark' && theme !== 'light') { try { theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (_) { theme = 'light'; } } document.documentElement.dataset.theme = theme; })();</script>"
)
# Earlier generated pages applied only a saved "dark" (or defaulted to light).
LEGACY_THEME_BOOT = re.compile(r"<script>try \{[^<]*global-coral-map-theme[^<]*\}</script>")


def install_theme_boot(markup: str) -> str:
    return LEGACY_THEME_BOOT.sub(lambda _: THEME_BOOT_SCRIPT, markup)


def install_initial_detail_appearance(markup: str) -> str:
    """Give recorded permalinks their final geometry before any script runs.

    Preserve record content and existing action nodes. The runtime still owns
    photo preview, rating, translation and the recommendation explorer.
    """
    if not re.search(r'<main\b[^>]*data-site-id=', markup):
        return markup
    markup = re.sub(r'(<body\b[^>]*class=")([^"]*)(")',
                    lambda m: m[1] + (m[2] if 'cinematic-pilot' in m[2].split() else m[2] + ' cinematic-pilot') + m[3], markup, count=1)
    markup = re.sub(r'<main\b[^>]*data-site-id=[^>]*>',
                    lambda m: m[0] if re.search(r'\sid=', m[0]) else m[0].replace('<main', '<main id="detailPage"', 1), markup, count=1)
    if '/assets/dive-site-cinematic-pilot.css' not in markup:
        markup = markup.replace('</head>', '<link rel="stylesheet" href="/assets/dive-site-cinematic-pilot.css?v=130">\n</head>', 1)
    else:
        markup = re.sub(r'(/assets/dive-site-cinematic-pilot\.css)\?v=\d+', r'\1?v=130', markup)
    rail = re.search(r'<aside\b[^>]*class="site-photo-gallery-rail[^\"]*"[^>]*>.*?</aside>', markup, re.S)
    hero = re.search(r'<section\b[^>]*class="site-hero"[^>]*>.*?</section>', markup, re.S)
    if rail and hero and rail.start() < hero.end():
        rail_markup = rail[0].replace('class="site-photo-gallery-rail"', 'class="site-photo-gallery-rail cinematic-pilot__rail"')
        markup = markup[:rail.start()] + markup[rail.end():]
        markup = re.sub(r'(<section\b[^>]*class="site-hero"[^>]*>.*?</section>)',
                        lambda m: m[0] + '\n' + rail_markup, markup, count=1, flags=re.S)
    def eager_hero(match):
        image = re.sub(r'\sloading="lazy"', ' loading="eager"', match[2])
        if 'fetchpriority=' not in image:
            image = image[:-1] + ' fetchpriority="high">'
        return match[1] + image
    # Only the hero image gets priority; recommendation thumbnails stay lazy.
    markup = re.sub(r'(<button\b[^>]*class="site-photo-preview-trigger"[^>]*>)(<img\b[^>]*>)',
                    eager_hero, markup, count=1)
    if 'class="site-photo-preview-trigger"' not in markup:
        markup = markup.replace('class="site-hero"', 'class="site-hero cinematic-pilot--no-photo"', 1)
    return markup


def install_initial_header_appearance(markup: str) -> str:
    """Style a server-rendered full header as the shared one from first paint.

    site-header.css keys its rules on these two classes, which site-header.js
    otherwise adds only once it runs; until then the controls wrapped and the
    theme and language buttons showed unstyled. The runtime still replaces the
    header, since only its own copy carries data-shared-header-ready.
    """
    header = re.search(r'<header\b[^>]*\bclass="site-header"[^>]*>', markup)
    if not header:
        return markup
    end = markup.find('</header>', header.end())
    if end < 0 or 'seo-top-menu-controls' not in markup[header.end():end]:
        return markup
    markup = (markup[:header.start()]
              + header[0].replace('class="site-header"', 'class="site-header shared-site-header"', 1)
              + markup[header.end():])

    def add_body_class(match):
        classes = (match[2] or '').split()
        if 'has-shared-header' not in classes:
            classes.append('has-shared-header')
        return f'{match[1]} class="{" ".join(classes)}"'
    body = re.search(r'<body\b[^>]*>', markup)
    if body:
        tag = body[0]
        if re.search(r'\sclass="', tag):
            tag = re.sub(r'(<body\b[^>]*?)\sclass="([^"]*)"', add_body_class, tag, count=1)
        else:
            tag = tag.replace('<body', '<body class="has-shared-header"', 1)
        markup = markup[:body.start()] + tag + markup[body.end():]
    return markup


SITE_AIRPORTS_SCRIPT = '<script src="/js/site-airports.js?v=5" defer></script>'


def install_site_airports(markup: str) -> str:
    """Give dive site pages the "Nearest airports" section, generated pages included."""
    markup = re.sub(r'(/js/site-airports\.js)\?v=\d+', r'\1?v=5', markup)
    if 'class="detail-section facts-section"' not in markup or '/js/site-airports.js' in markup:
        return markup
    if re.search(r'</body\s*>', markup, flags=re.I):
        return re.sub(r'</body\s*>', lambda match: SITE_AIRPORTS_SCRIPT + '\n' + match.group(), markup, count=1, flags=re.I)
    return markup + SITE_AIRPORTS_SCRIPT


SITE_SPECIES_SCRIPT = '<script src="/js/site-species.js?v=7" defer></script>'


def install_site_species(markup: str) -> str:
    """Give dive site pages the "Marine life recorded nearby" script, generated pages included."""
    markup = re.sub(r'(/js/site-species\.js)\?v=\d+', r'\1?v=7', markup)
    if 'class="detail-section facts-section"' not in markup or '/js/site-species.js' in markup:
        return markup
    if re.search(r'</body\s*>', markup, flags=re.I):
        return re.sub(r'</body\s*>', lambda match: SITE_SPECIES_SCRIPT + '\n' + match.group(), markup, count=1, flags=re.I)
    return markup + SITE_SPECIES_SCRIPT


SITE_TIDES_SCRIPT = '<script src="/js/site-tides.js?v=7" defer></script>'


def install_site_tides(markup: str) -> str:
    """Give dive site pages the "Tides" section, generated pages included."""
    markup = re.sub(r'(/js/site-tides\.js)\?v=\d+', r'\1?v=7', markup)
    if 'class="detail-section facts-section"' not in markup or '/js/site-tides.js' in markup:
        return markup
    if re.search(r'</body\s*>', markup, flags=re.I):
        return re.sub(r'</body\s*>', lambda match: SITE_TIDES_SCRIPT + '\n' + match.group(), markup, count=1, flags=re.I)
    return markup + SITE_TIDES_SCRIPT


# Scripts the rating needs, in the order they depend on each other. Deferred
# scripts run in document order, so these come before every other page script.
RATING_FIRST_SCRIPTS = ('<script src="/js/data-assets-config.js" defer></script>\n'
                        '<script src="/js/data-assets.js" defer></script>\n'
                        '<script src="/js/dive-site-rating-first.js?v=2" defer></script>\n'
                        '<script src="/js/site-score-precomputed.js?v=1" defer></script>\n'
                        '<script src="/js/dive-site-rating-card.js?v=33" defer></script>\n')
RATING_MODULE_PRELOAD = '<link rel="modulepreload" href="/js/dive-experience-outlook-map.js?v=7">\n'
# Recommendation photos are below the first screen, but a slow connection makes
# browsers fetch lazy images far ahead. Hold them until the score is shown; this
# runs while the page is still being read, so none has been requested yet.
# Without JavaScript the photos load as written.
RECOMMENDATION_PHOTO_HOLD = (
    "<script data-photo-hold>(() => { const images = document.querySelectorAll('img.site-recommendations__image[loading=\"lazy\"]'); "
    "for (const image of images) { image.dataset.heldSrc = image.getAttribute('src'); image.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='; } "
    "window.DiveAtlasReleaseImages = () => { for (const image of document.querySelectorAll('img[data-held-src]')) { "
    "image.src = image.dataset.heldSrc; delete image.dataset.heldSrc; "
    "image.dispatchEvent(new CustomEvent('diveatlas:reviewed-thumbnail-updated', { bubbles:true })); } }; "
    "window.DiveAtlasImageFallback = setTimeout(window.DiveAtlasReleaseImages, 25000); })();</script>\n"
)


def install_rating_first(markup: str) -> str:
    """Let a dive-site page's rating load ahead of everything that can wait."""
    if not re.search(r'<main\b[^>]*data-site-id=', markup) or 'site-photo-gallery-rating' not in markup \
            or '/js/dive-site-rating-card.js' not in markup:
        return markup
    # Rebuild our own tags, so that repeating the build changes nothing.
    markup = re.sub(r'<script\b[^>]*src="/(?:js/(?:data-assets-config|data-assets|dive-site-rating-first|site-score-precomputed|dive-site-rating-card)'
                    r'|datasets/dive-site-name-translations)\.js[^"]*"[^>]*>\s*</script>\n?', '', markup)
    markup = re.sub(r'<link rel="modulepreload" href="/js/dive-experience-outlook-map\.js[^"]*">\n?', '', markup)
    markup = re.sub(r'<script data-photo-hold>.*?</script>\n?', '', markup, flags=re.S)
    markup = markup.replace('</head>', RATING_MODULE_PRELOAD + '</head>', 1)
    scripts = re.search(r'<script\b[^>]*\bsrc="/(?:js|datasets)/[^"]*"[^>]*\bdefer\b',
                        markup[markup.index('</head>'):])
    at = markup.index('</head>') + scripts.start() if scripts else markup.rindex('</body>')
    markup = markup[:at] + RATING_FIRST_SCRIPTS + markup[at:]
    footer = markup.find('<footer')
    if footer >= 0 and 'site-recommendations__image' in markup:
        markup = markup[:footer] + RECOMMENDATION_PHOTO_HOLD + markup[footer:]
    return markup


def install_shared_header_assets(markup: str, version: str) -> str:
    """Cover legacy and future pages without rewriting generated source trees."""
    markup = install_initial_detail_appearance(markup)
    markup = install_initial_header_appearance(markup)
    # Older generated photo and map credits take the shared attribution pill.
    markup = install_attribution_pills(markup)
    # Replace only our tags so repeated assembly is idempotent and carries the
    # current release into pages that never had a version label in their HTML.
    markup = re.sub(r'<link\b[^>]*href=["\']/assets/site-header\.css[^"\']*["\'][^>]*>\s*', '', markup)
    markup = re.sub(r'<link\b[^>]*href=["\']/?assets/search-results-menu\.css[^"\']*["\'][^>]*>\s*', '', markup)
    markup = re.sub(r'<link\b[^>]*href=["\']/assets/icons\.svg[^"\']*["\'][^>]*>\s*', '', markup)
    markup = re.sub(r'<script\b[^>]*src=["\']/js/site-header\.js[^"\']*["\'][^>]*>\s*</script>\s*', '', markup)
    # Cached generated trees must use the current renderer/controller contract
    # too; retaining the old renderer could replace newly bound header nodes.
    markup = re.sub(r'<script\b[^>]*src=["\']/js/seo-browse-header\.js[^"\']*["\'][^>]*>\s*</script>\s*', '', markup)
    markup = install_static_icons(markup)
    markup = install_theme_boot(markup)
    markup = install_rating_first(markup)
    markup = re.sub(r'(/js/seo-page-controls\.js)\?v=\d+', r'\1?v=65', markup)
    markup = re.sub(r'(/assets/seo\.css)\?v=\d+', r'\1?v=229', markup)
    # The rating score is Google Sans Flex at weight 780, optical size following its 24-48px text.
    markup = markup.replace('Google+Sans+Flex:opsz,wght@17..18,400..700', 'Google+Sans+Flex:opsz,wght@17..48,400..800')
    markup = re.sub(r'(/assets/region-browse\.css)\?v=\d+', r'\1?v=36', markup)
    # Destination pages: monthly DiveAtlas Rating strip and its copy.
    markup = re.sub(r'(/js/seo-list-card-ratings\.js)\?v=\d+', r'\1?v=2', markup)
    markup = re.sub(r'(/js/destination-overview-i18n\.js)\?v=\d+', r'\1?v=7', markup)
    markup = re.sub(r'(/assets/destination-overview\.css)\?v=\d+', r'\1?v=92', markup)
    markup = re.sub(r'(/js/region-browse\.js)\?v=\d+', r'\1?v=38', markup)
    markup = re.sub(r'(/js/dive-conditions-chart\.js)\?v=\d+', r'\1?v=68', markup)
    markup = re.sub(r'(/js/seo-site-search\.js)\?v=\d+', r'\1?v=57', markup)
    markup = re.sub(r'(/js/seo-search-catalog-loader\.js)\?v=\d+', r'\1?v=6', markup)
    markup = re.sub(r'(/assets/seo-site-search\.css)\?v=\d+', r'\1?v=13', markup)
    markup = re.sub(r'(/datasets/dive-site-name-translations\.js)\?v=\d+', r'\1?v=4', markup)
    markup = re.sub(r'(/js/dive-site-name-localization\.js)\?v=\d+', r'\1?v=2', markup)
    markup = re.sub(r'(/js/dive-site-summary-translations\.js)\?v=\d+', r'\1?v=2', markup)
    markup = re.sub(r'(/js/dive-site-detail-i18n\.js)\?v=\d+', r'\1?v=22', markup)
    markup = re.sub(r'(/js/dive-site-rating-card\.js)\?v=\d+', r'\1?v=33', markup)
    markup = re.sub(r'(/js/site-recommendations\.js)\?v=\d+', r'\1?v=22', markup)
    markup = re.sub(r'(/js/dive-photo-preview\.js)\?v=\d+', r'\1?v=6', markup)
    markup = re.sub(r'(/js/life-list\.js)\?v=\d+', r'\1?v=2', markup)
    markup = install_site_airports(markup)
    markup = install_site_tides(markup)
    markup = install_site_species(markup)
    assets = shared_header_assets(version)
    if re.search(r'</head\s*>', markup, flags=re.I):
        return install_inline_icons(re.sub(r'</head\s*>', lambda match: assets + match.group(), markup, count=1, flags=re.I))
    # Some small legacy documents omit head/body tags; browsers still create
    # them. Insert after html so the shared bootstrap remains a head asset.
    return install_inline_icons(re.sub(r'(<html\b[^>]*>)\s*', lambda match: match.group(1) + '\n' + assets, markup, count=1, flags=re.I) if re.search(r'<html\b', markup, re.I) else assets + markup)
