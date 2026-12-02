"""Regression cases for nearby-site photo allocation (no network)."""
import unittest
from distinct_photo_allocation import allocate, spread_existing


class AllocationTests(unittest.TestCase):
    def test_scarce_site_keeps_its_only_candidate(self):
        selected, unmatched = allocate({'flexible': {'a': 1, 'b': 3}, 'scarce': {'a': 2}})
        self.assertEqual(selected, {'flexible': 'b', 'scarce': 'a'})
        self.assertEqual(unmatched, [])

    def test_shortage_is_explicit_instead_of_reusing_one_photo(self):
        selected, unmatched = allocate({'one': {'same-original': 1}, 'two': {'same-original': 2}})
        self.assertEqual(selected, {'one': 'same-original'})
        self.assertEqual(unmatched, ['two'])

    def test_confirmed_hero_originals_are_reserved(self):
        self.assertEqual(allocate({'nearby': {'confirmed': 1, 'other': 20}}, reserved={'confirmed'}),
                         ({'nearby': 'other'}, []))

    def test_cardinality_wins_over_a_cheap_partial_allocation(self):
        selected, unmatched = allocate({'a': {'one': 0, 'two': 50000}, 'b': {'one': 0}})
        self.assertEqual(selected, {'a': 'two', 'b': 'one'})
        self.assertFalse(unmatched)

    def test_empty_and_reserved_only_inputs(self):
        self.assertEqual(allocate({}), ({}, []))
        self.assertEqual(allocate({'a': {'x': 0}, 'b': {}}, reserved={'x'}), ({}, ['a', 'b']))

    def test_invalid_identity_or_cost_is_rejected(self):
        for options in ({'': 0}, {'x': -1}, {'x': float('nan')}, {'x': float('inf')}):
            with self.subTest(options=options), self.assertRaises(ValueError):
                allocate({'a': options})

    def test_spread_keeps_confirmed_heroes_and_reduces_nearby_pairs(self):
        assigned = {'confirmed': 'a', 'one': 'a', 'two': 'a', 'other': 'b'}
        neighbours = {s: set(assigned)-{s} for s in assigned}
        result, _ = spread_existing({'one': {'a': 1, 'b': 2, 'c': 3}, 'two': {'a': 1, 'b': 2, 'c': 3}}, assigned, neighbours)
        self.assertEqual(result['confirmed'], 'a')
        self.assertEqual(result['other'], 'b')
        self.assertEqual(len(set(result.values())), 3)
        self.assertEqual(result, spread_existing({'two': {'c': 3, 'b': 2, 'a': 1}, 'one': {'c': 3, 'b': 2, 'a': 1}}, assigned, neighbours)[0])

    def test_single_photo_region_is_explicitly_unchanged(self):
        original = {'one': 'a', 'two': 'a'}
        self.assertEqual(spread_existing({'one': {'a': 0}, 'two': {'a': 0}}, original,
            {'one': {'two'}, 'two': {'one'}})[0], original)

    def test_isolated_site_does_not_move_to_balance_distant_reuse(self):
        original = {'alone': 'a', 'far': 'a'}
        self.assertEqual(spread_existing({'alone': {'a': 1, 'b': 2}}, original,
            {'alone': set(), 'far': set()})[0], original)


if __name__ == '__main__':
    unittest.main()
