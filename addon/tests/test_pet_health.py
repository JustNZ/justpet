"""Health signs compare each cat with her own past, never with fixed numbers."""
from petkit_local.events.pet_health import DAY, Visit, assess

NOW = 100 * DAY


def _daily(days, per_day, weight, end=NOW - DAY):
    out = []
    for d in range(days):
        for i in range(per_day):
            out.append(Visit(end - d * DAY - i * 3600, weight))
    return out


def test_a_new_cat_raises_nothing():
    h = assess([Visit(NOW - 3600, 4000)], NOW)
    assert not any(h.alerts.values())
    assert h.visits_per_day is None


def test_weight_loss_is_relative_to_her_own_baseline():
    old = [Visit(NOW - d * DAY, 4000) for d in range(8, 28)]
    recent = [Visit(NOW - d * DAY, 3780) for d in range(0, 5)]  # -5.5 %
    h = assess(old + recent, NOW)
    assert h.alerts["weight_loss"] and h.weight_change_pct == -5.5
    # The same shape for a 7 kg cat: the rule is proportional, not absolute.
    heavy = [Visit(v.at, v.weight * 1.75) for v in old + recent]
    assert assess(heavy, NOW).alerts["weight_loss"]


def test_a_stable_cat_and_one_partial_weighing_are_not_loss():
    old = [Visit(NOW - d * DAY, 4000) for d in range(8, 28)]
    recent = [Visit(NOW - d * DAY, 3990) for d in range(0, 5)] + [Visit(NOW - 7200, 1741)]
    assert not assess(old + recent, NOW).alerts["weight_loss"]


def test_no_visit_for_a_daily_visitor_unless_someone_unrecognised_went():
    visits = _daily(10, 3, 4000, end=NOW - 1.2 * DAY)
    h = assess(visits, NOW)
    assert h.alerts["no_visit"]
    assert not assess(visits, NOW, unrecognised_24h=1).alerts["no_visit"]


def test_frequent_visits_needs_double_her_usual_and_a_margin():
    usual = _daily(10, 2, 4000)
    busy = usual + [Visit(NOW - i * 3600, 4000) for i in range(1, 7)]  # 6 in 24 h
    assert assess(busy, NOW).alerts["frequent_visits"]
    slightly = usual + [Visit(NOW - i * 3600, 4000) for i in range(1, 4)]  # 3 in 24 h
    assert not assess(slightly, NOW).alerts["frequent_visits"]


def test_a_short_history_is_not_divided_by_two_weeks():
    """Four days of three visits a day is a usual of 3, not 12/14."""
    h = assess(_daily(4, 3, 4000, end=NOW - DAY - 1), NOW)
    assert h.visits_per_day == 3.0
