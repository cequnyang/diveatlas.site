"""datasets/site-descriptions must be what the current summaries produce."""
import unittest

from tools import build_site_descriptions as descriptions

COMMAND = "python tools/build_site_descriptions.py"


def unix_lines(content: bytes) -> bytes:
    return content.replace(b"\r\n", b"\n")


class SiteDescriptionsAreCurrent(unittest.TestCase):
    def test_committed_files_match_the_summaries(self):
        expected = descriptions.output_files(descriptions.build()[0])
        root = descriptions.OUTPUT
        committed = {path.relative_to(root).as_posix(): path for path in root.rglob("*") if path.is_file()}
        problems = [f"missing: {name}" for name in sorted(expected.keys() - committed.keys())]
        problems += [f"extra: {name}" for name in sorted(committed.keys() - expected.keys())]
        problems += [f"changed: {name}" for name in sorted(expected.keys() & committed.keys())
                     if unix_lines(committed[name].read_bytes()) != expected[name]]
        if problems:
            shown = "\n  ".join(problems[:10]) + (f"\n  and {len(problems) - 10} more" if len(problems) > 10 else "")
            self.fail(f"datasets/site-descriptions is out of date. Run `{COMMAND}` and commit the result.\n  {shown}")


if __name__ == "__main__":
    unittest.main()
