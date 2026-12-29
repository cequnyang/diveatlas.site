"""The version in each reference to the rating scripts is the hash of the script it names.

js/dive-site-rating-card.js and js/site-season.js have the shards' content hash (and the stamp of what
the scores were computed by) written into them at build time, and js/dive-site-detail.js names the card
and its helper. With hand-kept ?v= numbers one URL could then hold two different scripts in two deployments,
and a browser would run the old one against new scores. Here every reference to these four scripts is
rewritten to the hash of the text that is deployed, in the order that makes each hash final: the scripts
that are named by others first.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARD = Path("js/dive-site-rating-card.js")
SEASON = Path("js/site-season.js")
HELPER = Path("js/site-score-precomputed.js")
DETAIL = Path("js/dive-site-detail.js")
VERSIONED = (HELPER, CARD, SEASON, DETAIL)
REFERENCE = re.compile(r"(/js/(?:site-score-precomputed|dive-site-rating-card|site-season|dive-site-detail)\.js)\?v=[0-9A-Za-z._-]+")
MONTHS_LINE = re.compile(r"const MONTHS_SCRIPT = '/js/site-months\.js\?v=[0-9a-f]{16}';")
INPUTS_LINE = re.compile(r"const INPUTS_VERSION = '[0-9a-f]{16}';")


def content_hash(text: str) -> str:
    return hashlib.sha256(text.replace("\r\n", "\n").encode("utf-8")).hexdigest()[:12]


def _replace_once(pattern: re.Pattern, replacement: str, text: str, name: str) -> str:
    if len(pattern.findall(text)) != 1:
        raise SystemExit(f"Expected exactly one {pattern.pattern} line in {name}")
    return pattern.sub(lambda _: replacement, text)


class ScriptVersions:
    def __init__(self, root: Path = ROOT, *, shard_version: str | None, inputs_version: str) -> None:
        if not re.fullmatch(r"[0-9a-f]{16}", inputs_version):
            raise SystemExit(f"Unexpected scoring inputs version: {inputs_version!r}")
        read = lambda relative: (root / relative).read_text(encoding="utf-8")
        card = _replace_once(INPUTS_LINE, f"const INPUTS_VERSION = '{inputs_version}';", read(CARD), CARD.as_posix())
        season = read(SEASON)
        if shard_version is not None:
            if not re.fullmatch(r"[0-9a-f]{16}", shard_version):
                raise SystemExit(f"Unexpected score shard version: {shard_version!r}")
            line = f"const MONTHS_SCRIPT = '/js/site-months.js?v={shard_version}';"
            card = _replace_once(MONTHS_LINE, line, card, CARD.as_posix())
            season = _replace_once(MONTHS_LINE, line, season, SEASON.as_posix())
        self.texts = {CARD: card, SEASON: season, HELPER: read(HELPER)}
        self.hashes = {path: content_hash(text) for path, text in self.texts.items()}
        # The detail script names the card and its helper, so its text (and hash) comes after theirs.
        self.texts[DETAIL] = self.rewrite(read(DETAIL))
        self.hashes[DETAIL] = content_hash(self.texts[DETAIL])
        self.inputs_version = inputs_version

    def rewrite(self, text: str) -> str:
        """Point each reference to one of the scripts at the hash of its deployed text."""
        by_name = {path.as_posix(): digest for path, digest in self.hashes.items()}
        return REFERENCE.sub(lambda match: f"{match[1]}?v={by_name[match[1].lstrip('/')]}"
                             if match[1].lstrip("/") in by_name else match[0], text)

    def install(self, output: Path) -> None:
        for path in (CARD, SEASON, DETAIL):
            (output / path).write_text(self.texts[path], encoding="utf-8")
