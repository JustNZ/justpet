"""Push notifications for the JustPet app (notify/)."""
import tempfile

from petkit_local.devices.registry import DeviceRegistry
from petkit_local.ha.categories import get_entities_for_device
from petkit_local.notify import expo, messages
from petkit_local.notify.rules import CARE, FAULT, HEALTH, evaluate
from petkit_local.notify.tokens import PushTokens, clean_names, valid_token
from petkit_local.notify.watch import COOLDOWN, OFFLINE_HOLD, Notifier

TOKEN = "ExponentPushToken[abcdefghijkl]"
OTHER = "ExponentPushToken[mnopqrstuvwx]"


class Clock:
    def __init__(self, t=1_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


class Outbox:
    def __init__(self, gone=()):
        self.batches = []
        self.gone = list(gone)

    async def __call__(self, messages):
        self.batches.append(messages)
        return expo.Result(sent=len(messages), gone=self.gone)

    @property
    def all(self):
        return [m for b in self.batches for m in b]


def _t5(doc, *, online=True):
    reg = DeviceRegistry()
    d = reg.get_or_create(petkit_id=7, device_type="t5", serial_number="SN")
    d.online = online
    return reg, d


def _notifier(tmp, reg, doc, clock, outbox, **kw):
    n = Notifier(data_dir=tmp, registry=reg, state_document=lambda _d: doc,
                 sender=outbox, clock=clock, **kw)
    n.tokens.register(TOKEN, lang="de", categories=[HEALTH, FAULT, CARE], names={})
    return n


# --- rules ---------------------------------------------------------------

def _entities():
    return get_entities_for_device(_t5({})[1])


def test_a_problem_sensor_an_error_and_a_spent_countdown_are_alerts():
    doc = {"state": {"boxFull": 1, "errorMsg": "Hall sensor (L)",
                     "deodorantLeftDays": 0, "sprayLeftDays": 12}}
    r = evaluate("petkit_7", _entities(), doc)
    got = {(a.rule, a.category, a.detail) for a in r.on}
    assert got == {("waste_bin", CARE, ""), ("error", FAULT, "Hall sensor (L)"),
                   ("n50_durability", CARE, "")}
    assert {"waste_bin", "error", "n50_durability", "n60_spray_days"} <= r.known


def test_an_absent_value_is_unknown_not_off():
    r = evaluate("petkit_7", _entities(), {"state": {"errorMsg": ""}})
    assert r.on == ()
    assert "waste_bin" not in r.known and "error" in r.known


def test_tokens_and_names_are_validated():
    assert valid_token(TOKEN) and valid_token("ExpoPushToken[abcdefgh_-12]")
    assert not valid_token("ExponentPushToken[x]") and not valid_token("token")
    assert not valid_token(None)
    assert clean_names({"petkit_7": " Klo ", "petkit_pet_2": "Mio", "evil": "x",
                        "petkit_8": 3}) == {"petkit_7": "Klo", "petkit_pet_2": "Mio"}


def test_messages_follow_the_phone_language():
    from petkit_local.notify.rules import Alert
    a = Alert("petkit_7", "error", FAULT, "Hall sensor (L)")
    assert messages.body(a, "de") == "Störung: Hall sensor (L)"
    assert messages.body(a, "en-GB") == "Fault: Hall sensor (L)"
    assert messages.body(Alert("x", "who_knows", CARE), "fr") == "Needs attention."


# --- the watcher ---------------------------------------------------------

async def test_the_first_pass_only_records_what_is_already_on():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 1, "errorMsg": ""}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        assert await n.tick() == []
        assert out.batches == []
        assert [a["rule"] for a in n.active()] == ["waste_bin"]


async def test_an_alert_is_pushed_once_when_it_comes_on():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 0, "errorMsg": ""}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        await n.tick()
        doc["state"]["boxFull"] = 1
        clock.t += 30
        assert [a.rule for a in await n.tick()] == ["waste_bin"]
        clock.t += 30
        assert await n.tick() == []
        (msg,) = out.all
        assert msg["to"] == TOKEN and msg["body"] == "Abfallbehälter voll – bitte leeren."
        assert msg["title"] not in ("", "JustPet Home")  # the add-on's own name for it
        assert msg["data"] == {"ident": "petkit_7", "rule": "waste_bin", "category": CARE}


async def test_the_phone_name_wins_over_the_add_on_name():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 0}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        n.tokens.register(TOKEN, lang="en", categories=[CARE], names={"petkit_7": "Katzenklo"})
        await n.tick()
        doc["state"]["boxFull"] = 1
        await n.tick()
        assert out.all[0]["title"] == "Katzenklo"
        assert out.all[0]["body"] == "Waste bin is full – empty it."


async def test_a_flickering_sensor_waits_out_the_cooldown():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 0}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        await n.tick()
        for value in (1, 0, 1):
            doc["state"]["boxFull"] = value
            clock.t += 60
            await n.tick()
        assert len(out.all) == 1
        doc["state"]["boxFull"] = 0
        await n.tick()
        clock.t += COOLDOWN
        doc["state"]["boxFull"] = 1
        await n.tick()
        assert len(out.all) == 2


async def test_a_report_without_the_key_does_not_end_the_alert():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 0}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        await n.tick()
        doc["state"]["boxFull"] = 1
        await n.tick()
        del doc["state"]["boxFull"]
        clock.t += COOLDOWN + 1
        await n.tick()
        doc["state"]["boxFull"] = 1
        await n.tick()
        assert len(out.all) == 1


async def test_a_restart_does_not_repeat_what_was_already_sent():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 0}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        await n.tick()
        doc["state"]["boxFull"] = 1
        await n.tick()
        again = _notifier(tmp, reg, doc, clock, out)
        clock.t += 60
        assert await again.tick() == []
        assert len(out.all) == 1


async def test_offline_is_news_only_after_the_hold():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {}}
        reg, d = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        await n.tick()
        d.online = False
        clock.t += 60
        await n.tick()
        d.online = True
        clock.t += 60
        await n.tick()
        d.online = False
        clock.t += 60
        await n.tick()
        assert out.all == []
        clock.t += OFFLINE_HOLD
        assert [a.rule for a in await n.tick()] == ["offline"]


async def test_categories_choose_who_hears_about_what():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 0, "errorMsg": ""}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, doc, clock, out)
        n.tokens.register(OTHER, lang="en", categories=[FAULT], names={})
        await n.tick()
        doc["state"].update(boxFull=1, errorMsg="Motor stalled")
        await n.tick()
        by_token = {}
        for m in out.all:
            by_token.setdefault(m["to"], set()).add(m["data"]["rule"])
        assert by_token == {TOKEN: {"waste_bin", "error"}, OTHER: {"error"}}


async def test_a_token_expo_no_longer_delivers_to_is_forgotten():
    with tempfile.TemporaryDirectory() as tmp:
        doc = {"state": {"boxFull": 0}}
        reg, _ = _t5(doc)
        clock, out = Clock(), Outbox(gone=[TOKEN])
        n = _notifier(tmp, reg, doc, clock, out)
        await n.tick()
        doc["state"]["boxFull"] = 1
        await n.tick()
        assert n.tokens.get(TOKEN) is None
        assert PushTokens(tmp).get(TOKEN) is None


async def test_a_cats_health_sign_is_pushed_under_her_name(monkeypatch):
    from petkit_local.events import pet_health

    with tempfile.TemporaryDirectory() as tmp:
        reg = DeviceRegistry()
        health = pet_health.Health()

        async def household(_store, ids, _now):
            return {i: health for i in ids}

        monkeypatch.setattr(pet_health, "household", household)

        class Pets:
            async def all(self):
                return [{"id": 3, "name": "Mio"}]

        clock, out = Clock(), Outbox()
        n = _notifier(tmp, reg, {}, clock, out, pet_registry=Pets(), event_store=object())
        await n.tick()
        health.alerts["soft_stool"] = True
        clock.t += 301
        await n.tick()
        (msg,) = out.all
        assert msg["title"] == "Mio"
        assert msg["data"]["ident"] == "petkit_pet_3" and msg["data"]["category"] == HEALTH


# --- the API -------------------------------------------------------------

async def test_a_household_member_registers_and_tests_a_phone():
    from tests.test_panel_media import _panel
    from tests.test_panel_roles import _as, _with
    from petkit_local.web.appkeys import NOTIFIER

    with tempfile.TemporaryDirectory() as tmp:
        app, reg, *_ = _panel(tmp)
        out = Outbox()
        app[NOTIFIER] = Notifier(data_dir=tmp, registry=reg, sender=out)

        async def run(c):
            kid = _as("kid")
            r = await c.post("/api/push/register", headers=kid, json={
                "token": TOKEN, "lang": "de", "categories": ["health", "bogus"],
                "names": {"petkit_1": "Klo"}})
            assert r.status == 200
            assert await r.json() == {"registered": True, "categories": ["health"], "lang": "de"}
            r = await c.post("/api/push/status", headers=kid, json={"token": TOKEN})
            assert (await r.json())["registered"] is True
            r = await c.post("/api/push/test", headers=kid, json={"token": TOKEN})
            assert r.status == 200 and out.all[0]["body"] == "Benachrichtigungen funktionieren."
            assert (await c.get("/api/push/alerts", headers=kid)).status == 200
            r = await c.post("/api/push/register", headers=kid, json={"token": "nope"})
            assert r.status == 400
            r = await c.post("/api/push/unregister", headers=kid, json={"token": TOKEN})
            assert (await r.json())["registered"] is False
        await _with(app, run)
