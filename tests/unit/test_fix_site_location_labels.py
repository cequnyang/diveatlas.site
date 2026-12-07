import unittest

from maintenance.fix_site_location_labels import is_all_lowercase, title_case_name


class TitleCaseNameTests(unittest.TestCase):
    def test_capitalises_words_and_keeps_connectors_lowercase(self):
        self.assertEqual(title_case_name('yolanda house reef'), 'Yolanda House Reef')
        self.assertEqual(title_case_name('le rocher de la vacca sud'), 'Le Rocher de la Vacca Sud')
        self.assertEqual(title_case_name('plate aux mérous'), 'Plate aux Mérous')
        self.assertEqual(title_case_name('the arch'), 'The Arch')

    def test_elided_articles(self):
        self.assertEqual(title_case_name("l'arche de noel"), "L'Arche de Noel")
        self.assertEqual(title_case_name("isolotti dell'ogliastra"), "Isolotti dell'Ogliastra")
        self.assertEqual(title_case_name("gallow's point"), "Gallow's Point")

    def test_leaves_numbers_hyphen_parts_and_unreviewable_names(self):
        self.assertEqual(title_case_name('2nd gulf of vouliagmeni'), '2nd Gulf of Vouliagmeni')
        self.assertEqual(title_case_name('écomusée sous-marin'), 'Écomusée Sous-Marin')
        self.assertEqual(title_case_name('www.scubasur.net'), 'www.scubasur.net')
        self.assertEqual(title_case_name('sue&#039;s groyne'), 'sue&#039;s groyne')

    def test_lowercase_detection_ignores_mixed_case(self):
        self.assertTrue(is_all_lowercase('casa cenote'))
        self.assertFalse(is_all_lowercase('Âncoras'))
        self.assertFalse(is_all_lowercase('KRM'))


if __name__ == '__main__':
    unittest.main()
