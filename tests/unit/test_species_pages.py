import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import build_species_profiles as profiles
from tools import build_species_sightings as sightings
from tools import species_pages as sp
from tools.attribution_markup import HOST_CLASS, PILL_CLASS


def group(path, region, lat, lon, site_count=3):
    sites = [{"site_id": f"{path}-{i}", "name": f"{region} Site {i}", "slug": f"{region.lower()}-site-{i}",
              "lat": lat + i * 0.001, "lon": lon} for i in range(site_count)]
    return {"path": path, "region": region, "country": "Testland", "sites": sites}


def record(lat, lon, year=2020, month=1, day=1, basis="HUMAN_OBSERVATION", dataset="inat", uncertainty=None):
    rec = {"decimalLatitude": lat, "decimalLongitude": lon, "year": year, "month": month, "day": day,
           "basisOfRecord": basis, "datasetKey": dataset}
    if uncertainty is not None:
        rec["coordinateUncertaintyInMeters"] = uncertainty
    return rec


class SightingSummaryTests(unittest.TestCase):
    def setUp(self):
        self.groups = [group("/regions/a/", "Alpha", 0, 0), group("/regions/b/", "Bravo", 10, 10)]
        self.index = sightings.SiteIndex(self.groups)

    def test_counts_days_with_a_sighting_not_rows(self):
        records = [record(0.05, 0), record(0.05, 0), record(0.05, 0, dataset="survey"), record(0.05, 0, day=2)]
        summary = sightings.summarize_species(records, self.index, set())
        self.assertEqual(len(summary["/regions/a/"]["days"]), 2)
        self.assertEqual(summary["/regions/a/"]["datasets"], {"inat": 3, "survey": 1})

    def test_skips_telemetry_far_and_blurred_beyond_limit_records(self):
        records = [
            record(0.05, 0, basis="MACHINE_OBSERVATION"),
            record(0.05, 0, dataset="tracked"),
            record(0.05, 0, basis="MATERIAL_SAMPLE"),
            record(0.05, 0, uncertainty=50_000),
            record(1.0, 1.0),  # ~150 km from Alpha
        ]
        summary = sightings.summarize_species(records, self.index, {"tracked"})
        self.assertNotIn("/regions/a/", summary)

    def test_keeps_records_blurred_to_protect_species(self):
        summary = sightings.summarize_species([record(0.1, 0.1, uncertainty=31_000)], self.index, set())
        self.assertIn("/regions/a/", summary)

    def test_tracking_datasets_are_found_by_title(self):
        meta = {"t1": {"title": "Satellite telemetry of green turtles"}, "t2": {"title": "Whale Shark Tracking"},
                "t3": {"title": "Suivi des tortues marines par télémétrie"},
                "ok": {"title": "iNaturalist Research-grade Observations"}}
        self.assertEqual(sightings.tracking_datasets(meta), {"t1", "t2", "t3"})

    def test_lists_destinations_with_enough_days_and_drops_near_duplicates(self):
        groups = self.groups + [group("/regions/a-2/", "Alpha Two", 0.1, 0.1, site_count=1)]
        index = sightings.SiteIndex(groups)
        records = [record(0.05, 0.05, month=1 + d % 12, day=1 + d // 12) for d in range(40)]
        records += [record(10.05, 10, day=d) for d in range(1, 6)]  # Bravo: too few days
        summary = sightings.summarize_species(records, index, set())
        centres = {g["path"]: (g["sites"][0]["lat"], g["sites"][0]["lon"], len(g["sites"])) for g in groups}
        listed = sightings.listed_destinations(summary, centres)
        self.assertEqual([d["path"] for d in listed], ["/regions/a/"])  # Alpha Two is within 40 km of Alpha
        self.assertEqual(listed[0]["days"], 40)
        self.assertTrue(listed[0]["show_months"])
        self.assertEqual(sum(listed[0]["months"]), 40)

    def test_nested_destinations_sharing_most_sighting_days_are_listed_once(self):
        groups = [group("/regions/state/", "State", 0, 0), group("/regions/island/", "Island", 0, 0.4, site_count=1)]
        index = sightings.SiteIndex(groups)
        # Every sighting lies within 25 km of both destinations' sites.
        records = [record(0.0, 0.2, month=1 + d % 12, day=1 + d // 12) for d in range(20)]
        records += [record(0.0, -0.1, year=2021, day=d) for d in range(1, 4)]  # the State also has its own sightings
        summary = sightings.summarize_species(records, index, set())
        self.assertEqual(len(summary), 2)
        centres = {g["path"]: (g["sites"][0]["lat"], g["sites"][0]["lon"], len(g["sites"])) for g in groups}
        self.assertEqual([d["path"] for d in sightings.listed_destinations(summary, centres)], ["/regions/state/"])


class SpeciesPageTests(unittest.TestCase):
    def test_license_labels(self):
        self.assertEqual(sp.license_label("http://creativecommons.org/licenses/by-nc/4.0/legalcode"), "CC BY-NC 4.0")
        self.assertEqual(sp.license_label("CC_BY_4_0"), "CC BY 4.0")
        self.assertEqual(sp.license_label("http://creativecommons.org/publicdomain/zero/1.0/legalcode"), "CC0")
        self.assertEqual(sp.license_label(None), "licence unspecified")

    def test_month_chart_scales_bars_to_the_busiest_month(self):
        chart = sp.month_chart([0, 5, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0])
        self.assertEqual(re.findall(r"--level:(\d+)", chart)[:3], ["0", "50", "100"])
        self.assertIn("Feb 5", chart)

    def test_build_pages_writes_index_species_pages_and_attribution(self):
        groups = [group("/regions/a/", "Alpha", 0, 0), group("/regions/b/", "Bravo", 10, 10)]
        payload = {
            "schema": sp.SCHEMA,
            "source": {"fetched": "2026-12-08", "radius_km": 25, "filters": {"year": "2005,2026"}},
            "species": [{
                "slug": "whale-shark", "name": "Whale shark", "plural": "whale sharks", "scientific": "Rhincodon typus",
                "gbif_key": 2417522, "days": 60, "dataset_count": 2,
                "datasets": [{"key": "inat", "title": "iNaturalist <Research>", "license": "CC_BY_NC_4_0", "records": 50}],
                "destinations": [
                    {"path": "/regions/a/", "days": 40, "months": [4] * 10 + [0, 0], "show_months": True},
                    {"path": "/regions/gone/", "days": 15, "months": [1] * 12, "show_months": False},
                    {"path": "/regions/b/", "days": 12, "months": [1] * 12, "show_months": False},
                ],
            }],
        }
        photos = {g["path"]: {"src": f"/img{g['path']}.jpg"} for g in groups}
        with tempfile.TemporaryDirectory() as tmp:
            dataset = Path(tmp) / "species.json"
            dataset.write_text(json.dumps(payload), encoding="utf-8")
            with mock.patch.object(sp, "DATASET", dataset), mock.patch.object(sp, "OUTPUT", Path(tmp) / "species"), \
                    mock.patch.object(sp, "PROFILES", Path(tmp) / "missing.json"):
                urls = sp.build_pages(groups, photos)
                page = (Path(tmp) / "species" / "whale-shark" / "index.html").read_text(encoding="utf-8")
                index = (Path(tmp) / "species" / "index.html").read_text(encoding="utf-8")
        self.assertEqual(urls, [f"{sp.seo.BASE_URL}/species/", f"{sp.seo.BASE_URL}/species/whale-shark/"])
        self.assertIn("<h1>Where to see whale sharks</h1>", page)
        self.assertLess(page.index("Alpha"), page.index("Bravo"))
        self.assertNotIn("/regions/gone/", page)  # unpublished destinations are skipped
        self.assertEqual(page.count('class="species-months"'), 1)
        self.assertIn("iNaturalist &lt;Research&gt;", page)
        self.assertIn("CC BY-NC 4.0", page)
        self.assertIn("and 1 more.", page)
        self.assertIn('href="/species/whale-shark/"', index)
        self.assertNotIn('class="species-profile', page)  # no profiles dataset, no profile block

    def test_profile_block_shows_photo_in_attribution_pill_status_and_description(self):
        species = {"name": "Whale shark", "scientific": "Rhincodon typus"}
        profile = {
            "conservation": {"code": "EN"},
            "description": {"text": "The largest fish <in> the sea.",
                            "source": {"name": "Wikipedia", "title": "Whale shark", "url": "https://en.wikipedia.org/wiki/Whale_shark",
                                       "license": "CC BY-SA 4.0", "license_url": "https://creativecommons.org/licenses/by-sa/4.0/"}},
            "photo": {"src": "https://upload.wikimedia.org/x/960px-Shark.jpg", "width": 960, "height": 640,
                      "source_page": "https://commons.wikimedia.org/wiki/File:Shark.jpg", "title": "Shark",
                      "creator": "Jane Diver", "license": "CC BY 2.0", "license_url": "https://creativecommons.org/licenses/by/2.0/"},
        }
        block = sp.profile_block(species, profile)
        self.assertIn('<figure class="species-photo"><img src="https://upload.wikimedia.org/x/960px-Shark.jpg" alt="Whale shark"', block)
        self.assertIn(f'<figcaption class="{HOST_CLASS}"><details class="{PILL_CLASS}"><summary', block)
        self.assertNotIn(" open>", block)  # folded like every other credit
        self.assertIn("Jane Diver", block)
        self.assertIn('rel="license noopener noreferrer">CC BY 2.0</a>', block)
        self.assertIn('species-status--en', block)
        self.assertIn("<strong>Endangered</strong>", block)
        self.assertIn("The largest fish &lt;in&gt; the sea.", block)
        self.assertIn("Whale_shark", block)
        # Without a photo or source the block keeps only what it has.
        bare = sp.profile_block(species, {"conservation": {"code": "DD"}, "description": {"text": "Small."}})
        self.assertNotIn("species-photo", bare)
        self.assertNotIn("species-description-source", bare)
        self.assertIn("Data Deficient", bare)
        self.assertEqual(sp.profile_block(species, None), "")

    def test_species_pages_include_profiles_and_load_pill_assets(self):
        groups = [group("/regions/a/", "Alpha", 0, 0)]
        payload = {
            "schema": sp.SCHEMA,
            "source": {"fetched": "2026-12-08", "radius_km": 25, "filters": {"year": "2005,2026"}},
            "species": [{
                "slug": "dugong", "name": "Dugong", "plural": "dugongs", "scientific": "Dugong dugon",
                "gbif_key": 1, "days": 20, "dataset_count": 1, "datasets": [],
                "destinations": [{"path": "/regions/a/", "days": 20, "months": [1] * 12, "show_months": False}],
            }],
        }
        profile_payload = {"schema": profiles.SCHEMA, "species": {"Dugong dugon": {
            "conservation": {"code": "VU"}, "description": {"text": "Grazes on seagrass."},
            "photo": {"src": "https://upload.wikimedia.org/d.jpg", "width": 960, "height": 640, "source_page": "https://commons.wikimedia.org/wiki/File:D.jpg",
                      "title": "D", "creator": "A. Person", "license": "CC0 1.0", "license_url": "https://creativecommons.org/publicdomain/zero/1.0/"}}}}
        with tempfile.TemporaryDirectory() as tmp:
            dataset, profile_file = Path(tmp) / "species.json", Path(tmp) / "profiles.json"
            dataset.write_text(json.dumps(payload), encoding="utf-8")
            profile_file.write_text(json.dumps(profile_payload), encoding="utf-8")
            with mock.patch.object(sp, "DATASET", dataset), mock.patch.object(sp, "PROFILES", profile_file), \
                    mock.patch.object(sp, "OUTPUT", Path(tmp) / "species"):
                sp.build_pages(groups, {"/regions/a/": {"src": "/img/a.jpg"}})
                page = (Path(tmp) / "species" / "dugong" / "index.html").read_text(encoding="utf-8")
        self.assertLess(page.index("<h1>"), page.index('class="species-profile'))
        self.assertLess(page.index('class="species-profile'), page.index('class="lead"'))
        self.assertIn("Grazes on seagrass.", page)
        self.assertIn("/assets/attribution.css", page)
        self.assertIn("/js/attribution.js", page)


def fake_fetch(responses):
    """Answer each URL from the first matching (substring, payload) pair; record the calls."""
    calls = []

    def fetch(url):
        calls.append(url)
        for needle, payload in responses:
            if needle in url:
                return payload
        raise AssertionError(f"unexpected request {url}")
    fetch.calls = calls
    return fetch


def imageinfo(mime="image/jpeg", width=4000, licence="CC BY-SA 4.0", url="https://creativecommons.org/licenses/by-sa/4.0", artist='<a href="//commons.wikimedia.org/wiki/User:Jane">Jane &amp; Co</a>'):
    meta = {"LicenseShortName": {"value": licence}, "Artist": {"value": artist}}
    if url:
        meta["LicenseUrl"] = {"value": url}
    return {"query": {"pages": {"1": {"imageinfo": [{
        "url": "https://upload.wikimedia.org/wikipedia/commons/a/ab/Shark.jpg", "width": width, "height": width * 2 // 3,
        "mime": mime, "thumburl": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Shark.jpg/960px-Shark.jpg",
        "thumbwidth": 960, "thumbheight": 640, "descriptionurl": "https://commons.wikimedia.org/wiki/File:Shark.jpg",
        "extmetadata": meta}]}}}}


class SpeciesProfileBuildTests(unittest.TestCase):
    def test_accepts_only_reusable_licences_with_exact_versions(self):
        self.assertEqual(profiles.accepted_license("CC BY-SA 4.0", None), ("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"))
        self.assertEqual(profiles.accepted_license("CC BY 2.0", "https://creativecommons.org/licenses/by/2.0")[0], "CC BY 2.0")
        self.assertEqual(profiles.accepted_license("CC0", None)[0], "CC0 1.0")
        self.assertEqual(profiles.accepted_license("Public domain", None)[0], "Public domain")
        for refused in ("CC BY-NC 2.0", "CC BY-NC-SA 4.0", "CC BY-ND 4.0", "GFDL", "", None, "CC BY-SA"):
            self.assertIsNone(profiles.accepted_license(refused, None), refused)

    def test_update_fills_status_photo_and_missing_descriptions_and_keeps_written_ones(self):
        sightings_payload = {"species": [{"scientific": "Rhincodon typus", "gbif_key": 1},
                                         {"scientific": "Mola mola", "gbif_key": 2},
                                         {"scientific": "Dugong dugon", "gbif_key": 3}]}
        existing = {"schema": profiles.SCHEMA, "species": {"Rhincodon typus": {"description": {"text": "Our own words."}}}}
        sparql = {"results": {"bindings": [
            {"g": {"value": "1"}, "x": {"value": "http://www.wikidata.org/entity/Q1"}, "s": {"value": "http://www.wikidata.org/entity/Q11394"},
             "i": {"value": "http://commons.wikimedia.org/wiki/Special:FilePath/Rhincodon%20typus.jpg"},
             "a": {"value": "https://en.wikipedia.org/wiki/Whale_shark"}},
            {"g": {"value": "2"}, "x": {"value": "http://www.wikidata.org/entity/Q2"}, "s": {"value": "http://www.wikidata.org/entity/Q278113"},
             "i": {"value": "http://commons.wikimedia.org/wiki/Special:FilePath/Mola_mola.jpg"},
             "a": {"value": "https://en.wikipedia.org/wiki/Ocean_sunfish"}},
        ]}}
        fetch = fake_fetch([
            ("query.wikidata.org", sparql),
            ("Rhincodon+typus.jpg", imageinfo()),
            ("Mola+mola.jpg", imageinfo(licence="CC BY-NC 2.0", url="https://creativecommons.org/licenses/by-nc/2.0")),
            ("Mola+mola%22", {"query": {"pages": {}}}),
            ("Dugong+dugon%22", {"query": {"pages": {}}}),
            ("page/summary/Ocean_sunfish", {"extract": "One. Two. Three. Four."}),
        ])
        payload, log = profiles.update_profiles(sightings_payload, existing, fetch, "2026-12-16")
        shark, sunfish, dugong = (payload["species"][k] for k in ("Rhincodon typus", "Mola mola", "Dugong dugon"))
        self.assertEqual(shark["description"], {"text": "Our own words."})
        self.assertEqual(shark["conservation"]["code"], "EN")
        self.assertEqual(shark["photo"]["creator"], "Jane & Co")
        self.assertEqual(shark["photo"]["license"], "CC BY-SA 4.0")
        self.assertEqual(shark["photo"]["src"], "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Shark.jpg/960px-Shark.jpg")
        self.assertEqual(shark["photo"]["source_page"], "https://commons.wikimedia.org/wiki/File:Shark.jpg")
        self.assertEqual(sunfish["conservation"]["code"], "VU")
        self.assertIsNone(sunfish["photo"])  # non-commercial licence refused
        self.assertEqual(sunfish["description"]["text"], "One. Two. Three.")
        self.assertEqual(sunfish["description"]["source"]["license"], "CC BY-SA 4.0")
        self.assertIsNone(dugong["photo"])
        self.assertTrue(any("Mola mola: no photo (no usable image on Wikidata; no usable photo in Category:Mola mola" in line for line in log))
        self.assertTrue(any(line.startswith("Dugong dugon: no conservation status") for line in log))
        self.assertFalse(any("summary/Whale_shark" in url for url in fetch.calls))

    def test_existing_photo_is_kept_unless_refreshed_and_pinned_file_wins(self):
        sightings_payload = {"species": [{"scientific": "Rhincodon typus", "gbif_key": 1}]}
        kept = {"src": "https://upload.wikimedia.org/old.jpg"}
        existing = {"schema": profiles.SCHEMA, "species": {"Rhincodon typus": {
            "description": {"text": "x"}, "photo": kept, "photo_file": "File:Pinned shark.jpg"}}}
        sparql = {"results": {"bindings": [{"g": {"value": "1"}, "i": {"value": "http://commons.wikimedia.org/wiki/Special:FilePath/Other.jpg"}}]}}
        fetch = fake_fetch([("query.wikidata.org", sparql), ("Pinned+shark.jpg", imageinfo(mime="image/svg+xml"))])
        payload, _ = profiles.update_profiles(sightings_payload, existing, fetch, "2026-12-16")
        self.assertEqual(payload["species"]["Rhincodon typus"]["photo"], kept)
        payload, log = profiles.update_profiles(sightings_payload, existing, fetch, "2026-12-16", refresh_photos=True)
        self.assertIsNone(payload["species"]["Rhincodon typus"]["photo"])
        self.assertIn("Rhincodon typus: no photo (not a photo (image/svg+xml))", log)
        self.assertFalse(any("Other.jpg" in url for url in fetch.calls))

    def test_category_search_replaces_an_unusable_wikidata_image(self):
        sightings_payload = {"species": [{"scientific": "Sphyrna mokarran", "gbif_key": 1}]}
        sparql = {"results": {"bindings": [{"g": {"value": "1"}, "c": {"value": "Sphyrna mokarran"},
                                            "i": {"value": "http://commons.wikimedia.org/wiki/Special:FilePath/Sphyrna%20mokarran.svg"}}]}}

        def page(index, title, **kwargs):
            return {"index": index, "title": title, "imageinfo": imageinfo(**kwargs)["query"]["pages"]["1"]["imageinfo"]}
        search = {"query": {"pages": {
            "9": page(4, "File:Great hammerhead wild.jpg", artist="Diver Two"),
            "5": page(1, "File:Great hammerhead skeleton.jpg"),
            "6": page(2, "File:Great hammerhead small.jpg", width=640),
            "7": page(3, "File:Great hammerhead nc.jpg", licence="CC BY-NC 4.0", url=None),
            "8": page(5, "File:Great hammerhead later.jpg", artist="Diver Three"),
        }}}
        fetch = fake_fetch([("query.wikidata.org", sparql), ("Sphyrna+mokarran.svg", imageinfo(mime="image/svg+xml")),
                            ("generator=search", search)])
        payload, log = profiles.update_profiles(sightings_payload, {}, fetch, "2026-12-16")
        photo = payload["species"]["Sphyrna mokarran"]["photo"]
        self.assertEqual(photo["file"], "File:Great hammerhead wild.jpg")
        self.assertEqual(photo["creator"], "Diver Two")
        self.assertTrue(any('incategory%3A%22Sphyrna+mokarran%22+filetype%3Abitmap' in url for url in fetch.calls))
        self.assertFalse(any("no photo" in line for line in log))

    def test_committed_profiles_cover_every_species_with_known_statuses(self):
        committed = json.loads(profiles.OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual(committed["schema"], profiles.SCHEMA)
        listed = json.loads(sp.DATASET.read_text(encoding="utf-8"))["species"]
        for item in listed:
            entry = committed["species"].get(item["scientific"], {})
            self.assertIn(entry.get("conservation", {}).get("code"), profiles.STATUS_LABELS, item["scientific"])
            self.assertTrue(entry.get("description", {}).get("text"), item["scientific"])
            photo = entry.get("photo")
            if photo:
                self.assertIsNotNone(profiles.accepted_license(photo["license"], photo.get("license_url")))
                for key in ("src", "source_page", "creator", "license", "width", "height"):
                    self.assertTrue(photo.get(key), key)


if __name__ == "__main__":
    unittest.main()
