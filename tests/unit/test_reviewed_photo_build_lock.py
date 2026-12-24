import tempfile
import threading
import unittest
from pathlib import Path

from tools import reviewed_photo_browser_data as photos


class ReviewedPhotoBuildLockTests(unittest.TestCase):
    def test_a_second_builder_waits_and_then_leaves_the_output_alone(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            assignments = root / photos.ASSIGNMENTS
            assignments.parent.mkdir(parents=True)
            assignments.write_text('[]', encoding='utf-8')
            (root / photos.PHOTO_R2_MAP).parent.mkdir(parents=True)
            (root / photos.PHOTO_R2_MAP).write_text('{}', encoding='utf-8')
            results = []
            waiter = threading.Thread(target=lambda: results.append(photos.build(root)), daemon=True)
            with photos.build_lock(root):
                waiter.start()
                waiter.join(0.5)
                self.assertTrue(waiter.is_alive(), 'build() did not wait for the lock')
                # What the process holding the lock does meanwhile.
                photos.build_outputs(root)
            waiter.join(30)
            self.assertEqual([result['built'] for result in results], [False])


if __name__ == '__main__':
    unittest.main()
