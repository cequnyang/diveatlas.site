"""Browser code repeats the versioned R2 paths; keep it in step with the shared file."""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PATHS = json.loads((ROOT / "tools/r2_release_paths.json").read_text(encoding="utf-8"))


def text(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def map_page() -> str:
    """The map page and the app script it loads (js/map-app.js)."""
    return text("index.html") + "\n" + text("js/map-app.js")


class R2ReleasePathsTest(unittest.TestCase):
    def test_map_page_loads_the_configured_catalog_versions(self):
        page = map_page()
        for source, release in PATHS["datasets"].items():
            # The full catalog stays on R2 as the source's exact copy; the map
            # loads its slim build (see the slim catalog test below).
            if source == "dive-sites.js":
                continue
            self.assertIn(f"'{release}?v=", page, release)

    def test_detail_pages_remap_to_the_configured_release_directories(self):
        runtime = text("js/data-assets.js")
        for key in ("detailRecords", "detailRecommendations"):
            entry = PATHS[key]
            self.assertIn(entry["local"].replace("/", r"\/"), runtime, key)
            self.assertIn(f"'{entry['release']}/$1'", runtime, key)

    def test_search_loader_uses_the_configured_recommendation_release(self):
        entry = PATHS["searchRecommendations"]
        loader = text("js/seo-search-catalog-loader.js")
        self.assertIn(f"'{entry['release']}' : '{entry['local']}'", loader)

    def test_release_verifier_checks_the_configured_objects(self):
        verifier = text("tools/verify_r2_data_release.py")
        self.assertIn(f'"{PATHS["datasets"]["dive-sites.js"]}"', verifier)
        self.assertIn(f'"{PATHS["detailRecommendations"]["release"]}/recommendations.json"', verifier)
        self.assertIn(f'"{PATHS["searchRecommendations"]["release"]}/recommendations.json"', verifier)
        self.assertIn(f'r"{PATHS["detailRecords"]["release"]}/', verifier)

    def test_map_loads_the_slim_catalog_the_verifier_checks(self):
        import sys
        sys.path.insert(0, str(ROOT / "tools"))
        from dive_site_slim_catalog import AREAS_DIR, CATALOG, EVIDENCE_DIR
        # The map loads the slim rows by area; the single-file v8 stays published.
        self.assertIn(f"'{AREAS_DIR.as_posix()}/'", text("js/dive-site-catalog-areas.js"))
        self.assertIn("import('./dive-site-catalog-areas.js", map_page())
        self.assertIn(f"`{EVIDENCE_DIR.as_posix()}/${{key}}.json`", map_page())
        verifier = text("tools/verify_r2_data_release.py")
        self.assertIn(f'MAP_CATALOG_PATH = "{CATALOG.as_posix()}"', verifier)
        self.assertIn(f'MAP_CATALOG_AREAS_INDEX_PATH = "{AREAS_DIR.as_posix()}/index.json"', verifier)
        self.assertIn(f'MAP_CATALOG_OVERVIEW_PATH = "{AREAS_DIR.as_posix()}/overview.json"', verifier)
        script = text("tools/upload_r2_data_release.ps1")
        self.assertIn(f"'{CATALOG.as_posix()}'", script)
        self.assertIn(f"'{EVIDENCE_DIR.as_posix()}/*.json'", script)
        self.assertIn(f"'{AREAS_DIR.as_posix()}/*.json'", script)


if __name__ == "__main__":
    unittest.main()
