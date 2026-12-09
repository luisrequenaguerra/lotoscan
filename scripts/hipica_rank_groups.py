"""Offline prototype for auditing race evidence with dead heats.

No HTTP, no publication and no prize calculation. Input must be an
explicitly verified classification, not a guessed order or missing runners.
"""
def audit_race(program, groups, withdrawn, unclassified, winner=None, second=None):
    """Groups are (official rank, list of tied dorsals), in rank order."""
    def checked(values):
        if not isinstance(values, (list, tuple)) or any(
                type(n) is not int or not 1 <= n <= 20 for n in values):
            raise ValueError("invalid dorsals")
        if len(set(values)) != len(values):
            raise ValueError("duplicate dorsal")
        return set(values)
    roster = checked(program)
    if len(roster) < 2:
        raise ValueError("invalid program")
    retired = checked(withdrawn)
    other = checked(unclassified)
    seen = set()
    normalized = []
    next_rank = 1
    for rank, horses in groups:
        if type(rank) is not int or rank != next_rank:
            raise ValueError("inconsistent official ranks")
        ids = checked(horses)
        if not ids or seen & ids:
            raise ValueError("empty group or duplicate dorsal")
        seen.update(ids)
        normalized.append({"rank": rank, "dorsals": sorted(ids)})
        next_rank += len(ids)
    if len(seen) < 2:
        raise ValueError("incomplete classification")
    if (retired & other or seen & (retired | other)
            or seen | retired | other != roster):
        raise ValueError("classification does not match program")
    first = normalized[0]["dorsals"]
    runner_up = next((g["dorsals"] for g in normalized if g["rank"] == 2), [])
    if winner is not None and (type(winner) is not int or winner not in first):
        raise ValueError("winner disagrees with official draw")
    # SELAE's single second dorsal is not sufficient to resolve a first-place tie.
    if second is not None and (type(second) is not int or
            second not in (first if len(first) > 1 else runner_up)):
        raise ValueError("second disagrees with official draw")
    ties = [g for g in normalized if len(g["dorsals"]) > 1]
    return {"rank_groups": normalized, "withdrawn": sorted(retired),
            "participants": sorted(seen | other), "unclassified": sorted(other),
            "winners": first, "second": runner_up, "ties": ties,
            "needs_rule_review": any(g["rank"] <= 2 for g in ties),
            "legacy_order_lossless": not ties}
