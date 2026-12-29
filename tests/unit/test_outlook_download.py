import hashlib
import json
import threading
import tempfile
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from tools import precomputed_scores as scores

MONTHS = [{"month": number, "asset": f"month-{number:02d}.bin.gz"} for number in range(1, 13)]
FILES = {"ocean-mask.bin.gz": b"mask", "static-support.bin.gz": b"support", **{m["asset"]: f"month {m['month']}".encode() for m in MONTHS}}


def release(**changes):
    manifest = {"dataVersion": "sha256-x", "oceanMask": {"file": "ocean-mask.bin.gz"},
                "encoding": {"staticSupport": {"file": "static-support.bin.gz"}}, "months": MONTHS,
                "files": {name: {"sha256": hashlib.sha256(body).hexdigest()} for name, body in FILES.items()}}
    manifest.update(changes)
    return manifest


class Host:
    """A data host that refuses a client without the headers the real one let through (a bot challenge, HTTP 403)."""

    def __init__(self, manifest, files=FILES, refuse_all=False):
        outer = self
        self.requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                outer.requests.append(self.headers.get("User-Agent"))
                allowed = self.headers.get("User-Agent") == "DiveAtlas-release-check/1" and self.headers.get("Origin") == "https://diveatlas.site"
                name = self.path.rsplit("/", 1)[-1]
                body = json.dumps(manifest).encode() if name == "manifest.json" else files.get(name)
                if refuse_all or not allowed or body is None:
                    self.send_response(403 if (refuse_all or not allowed) else 404)
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/releases/x/"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class DownloadOutlookTest(unittest.TestCase):
    def download(self, host):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "data"
            result = scores.download_outlook(host.url, target)
            return result, sorted(path.name for path in (target / "dive-experience-outlook" / "v3").iterdir())

    def test_downloads_the_manifest_and_the_14_files_with_the_accepted_headers(self):
        host = Host(release())
        try:
            result, names = self.download(host)
        finally:
            host.close()
        self.assertEqual(result["files"], 15)  # manifest, mask, support and 12 months
        self.assertEqual(len(names), 15)
        self.assertEqual(set(host.requests), {"DiveAtlas-release-check/1"})

    def test_a_refusal_stops_the_build(self):
        host = Host(release(), refuse_all=True)
        try:
            with self.assertRaisesRegex(SystemExit, "HTTP 403"):
                self.download(host)
        finally:
            host.close()

    def test_a_file_that_does_not_match_the_manifest_stops_the_build(self):
        host = Host(release(), files={**FILES, "month-05.bin.gz": b"changed"})
        try:
            with self.assertRaisesRegex(SystemExit, "month-05.bin.gz does not match the manifest checksum"):
                self.download(host)
        finally:
            host.close()

    def test_a_manifest_without_a_checksum_stops_the_build(self):
        manifest = release()
        del manifest["files"]["month-02.bin.gz"]
        host = Host(manifest)
        try:
            with self.assertRaisesRegex(SystemExit, "no checksum for month-02.bin.gz"):
                self.download(host)
        finally:
            host.close()

    def test_a_missing_file_stops_the_build(self):
        files = {name: body for name, body in FILES.items() if name != "static-support.bin.gz"}
        host = Host(release(), files=files)
        try:
            with self.assertRaisesRegex(SystemExit, "HTTP 404"):
                self.download(host)
        finally:
            host.close()

    def test_a_host_that_cannot_be_reached_stops_the_build(self):
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(SystemExit):
            scores.download_outlook("http://127.0.0.1:9/releases/x/", Path(directory) / "data")


class NoNodeRequestsTest(unittest.TestCase):
    def test_the_node_tools_make_no_request_to_the_data_host(self):
        root = Path(__file__).resolve().parents[2] / "tools"
        for name in ("precompute_site_scores.js", "check_precomputed_score_parity.js"):
            text = (root / name).read_text(encoding="utf-8")
            self.assertNotIn("fetch(", text.replace("route.fetch", "").replace("await fetch(window", ""), name)
            self.assertNotIn("data-url", text, name)
            self.assertNotIn("https://", text.replace("https://diveatlas.site", ""), name)


if __name__ == "__main__":
    unittest.main()
