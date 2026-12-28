"""The sentences of a dive-site summary that the page's fact block already says.

Summaries start with a sentence built from the site's reviewed categories
("<name> in <place> is a marine dive site with a reef and a wall.") and, for some
sites, one built from its access ("It is reached by boat." / "It is a shore-entry
dive."). The facts below the intro give the same information, so the visible intro
leaves those two sentences out. Only a sentence that is, whole, one of these
templates is removed; a written sentence is never touched. js/site-intro-summary.js
does the same in the browser (tests/unit/site-intro-summary.test.js compares them).
The summary itself stays whole in the dataset: map popups, translations and the
page-language build still use it.
"""

from __future__ import annotations

import re

# The words reviewed categories can produce (tools/generate_seo_pages.py facts, the summary build).
FEATURES = ("a reef|a wall|a wreck|drift diving|a sandy bottom|a cave|a pinnacle|a cavern|muck diving|"
            "an artificial reef|kelp|a manta cleaning station")
_TYPE = (r" is an? (?:marine |lake |pool |quarry |river )?dive site"
         rf"(?: with (?:{FEATURES})(?:, (?:{FEATURES}))*(?: and (?:{FEATURES}))?)?\.")
_ENTRY = re.compile(r"(^|[.!?] )It is (?:reached by boat|a shore-entry dive)\.(?: |$)", re.I)


def _name_forms(name: str) -> list[str]:
    forms = [name.strip()]
    head = name.split(" - ")[0].strip()
    if head and head not in forms:
        forms.append(head)
    return [form for form in forms if form]


def visible_summary(description: str, name: str, place: str = "") -> str:
    """The summary without its category and access template sentences ("" when nothing else is left)."""
    text = description or ""
    # The type sentence starts a sentence and names the site (in any letter case), then its place.
    for form in _name_forms(name or ""):
        location = (rf"(?: in (?:{re.escape(place)}|[^.!?]*?))?" if place else r"(?: in [^.!?]*?)?")
        pattern = re.compile(rf"(^|[.!?] ){re.escape(form)}{location}{_TYPE}(?: |$)", re.I)
        match = pattern.search(text)
        if match:
            text = text[:match.start()] + match.group(1) + text[match.end():]
            break
    match = _ENTRY.search(text)
    if match:
        text = text[:match.start()] + match.group(1) + text[match.end():]
    return text.strip()
