"""Allocate already eligible regional candidates without sharing originals.

Call ``allocate(candidates)`` with ``{site_uuid: {original_identity: cost}}``.
Eligibility (location, subject and reuse evidence) belongs to the caller. Lower
cost prefers a closer/better match. Existing exact-site heroes are excluded by
the caller, and their original identities belong in ``reserved``.

Requires SciPy, also used by the geographic photo discovery workers.
"""
import math
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import min_weight_full_bipartite_matching


def allocate(candidates, *, reserved=()):
    """Maximize distinct matches, then minimize total candidate cost.

    Never relax uniqueness when candidates run out. Return unmatched UUIDs to
    the caller so it can collect more photos or explicitly retain the current
    image. Do not silently substitute an unrelated photo or a different crop.
    """
    sites = sorted(candidates)
    reserved = set(reserved)
    normalized = {}
    for site in sites:
        normalized[site] = {}
        for identity, cost in candidates[site].items():
            if not identity:
                raise ValueError('A stable original-photo identity is required')
            if not isinstance(cost, (int, float)) or not math.isfinite(cost) or cost < 0:
                raise ValueError('Candidate cost must be finite and nonnegative')
            if identity not in reserved:
                normalized[site][identity] = cost
    identities = sorted({key for options in normalized.values() for key in options})
    if not sites or not identities:
        return {}, sites
    columns = {identity: index for index, identity in enumerate(identities)}
    n, m = len(sites), len(identities)
    maximum = max(cost for options in normalized.values() for cost in options.values())
    # Each site has a private dummy column. One unmatched site must cost more
    # than every possible real edge combined: otherwise greedy cheap matches
    # could strand a site that has only one eligible original.
    penalty = (maximum + 1) * (n + 1)
    rows, cols, weights = [], [], []
    for i, site in enumerate(sites):
        for identity, cost in sorted(normalized[site].items()):
            rows.append(i); cols.append(columns[identity]); weights.append(cost + 1)
        rows.append(i); cols.append(m + i); weights.append(penalty)
    graph = coo_matrix((weights, (rows, cols)), shape=(n, m + n)).tocsr()
    rr, cc = min_weight_full_bipartite_matching(graph)
    selected, unmatched = {}, []
    for i, j in zip(rr, cc):
        if j < m:
            selected[sites[i]] = identities[j]
        else:
            unmatched.append(sites[i])
    return selected, unmatched


def spread_existing(candidates, assigned, neighbours):
    """Reduce nearby duplicate pairs when a region has fewer photos than sites.

    ``candidates`` maps editable sites to eligible original identities/costs.
    All sites, including protected heroes, remain in ``assigned``/``neighbours``.
    Only editable sites may move. Each move strictly decreases nearby duplicate
    pairs, or leaves those unchanged and decreases total reuse pairs. This keeps
    sparse regions usable without pretending that finite photos are all unique.
    """
    result = dict(assigned)
    members = {}
    for site, identity in result.items():
        members.setdefault(identity, set()).add(site)
    def conflicts(site, identity):
        return len(neighbours.get(site, set()) & (members.get(identity, set()) - {site}))
    # Process the most constrained sites first, with stable tie breaking.
    order = sorted(candidates, key=lambda site: (len(candidates[site]), site))
    passes = moves = 0
    while True:
        changed = 0
        for site in order:
            old = result[site]
            old_local, old_count = conflicts(site, old), len(members[old])
            if old_local == 0:
                continue
            choices = []
            for identity, cost in candidates[site].items():
                if identity == old:
                    continue
                if not math.isfinite(cost) or cost < 0:
                    raise ValueError('Candidate cost must be finite and nonnegative')
                local, count = conflicts(site, identity), len(members.get(identity, set()))
                if local < old_local or (local == old_local and count + 1 < old_count):
                    choices.append((local, count, cost, identity))
            if not choices:
                continue
            identity = min(choices)[3]
            members[old].remove(site)
            members.setdefault(identity, set()).add(site)
            result[site] = identity
            changed += 1
        passes += 1
        moves += changed
        if not changed:
            break
    return result, {'passes': passes, 'moves': moves}
