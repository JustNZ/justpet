"""A CTW3's drinking log (cmd 251) and the status bytes nothing read before.

Every frame below is the owner's own, relayed by their D3 and D4 between
2026-12-01 and 2026-12-04, verbatim.
"""
import base64
import json

import pytest

from petkit_local.devices.ble import (
    DRINK_LOG_KEEP_S, apply_ctw3_drinks, ble_command_for, decode_ctw3_drinks,
    parse_ctw3_ble_response,
)
from petkit_local.utils.timeutil import local_day_bounds

from .test_ble_accessories import _bridge_with, _paired_ctw3

#: One drink: 2026-12-04 11:03:30 UTC, 86 seconds.
ONE = "6b129e020056"
#: Five drinks in one frame, 2026-12-01 morning.
FIVE = "6b0e65b3001d6b0e6626001a6b0e66ed005e6b0e681e00266b0e68cb0059"
#: A 30-byte cmd-210 status with the cat at the bowl (`detectStatus` 2).
AT_BOWL = bytes.fromhex("010102020000000000000abc32480100003f3c0214ef10666400b605fa0f")
#: A 42-byte cmd-230 off the same fountain: both induction switches on.
LONG = bytes.fromhex("010102020000000000000a9d2249010000202c0014e910696400fe06f906"
                     "030300190e10010200000101")


def _frame(cmd, raw):
    return {"device": {"type": 24, "mac": "a4c138b6623e"},
            "payload": [{"cmd": cmd, "data": base64.b64encode(raw).decode()}]}


def test_a_drink_record_is_a_utc_epoch_and_seconds():
    assert decode_ctw3_drinks(bytes.fromhex(ONE)) == [[1796382210, 86]]
    assert [s for _, s in decode_ctw3_drinks(bytes.fromhex(FIVE))] == [29, 26, 94, 38, 89]


def test_a_partial_record_is_dropped_not_padded():
    assert decode_ctw3_drinks(bytes.fromhex(ONE + "6b12")) == [[1796382210, 86]]


def test_the_parser_hands_the_log_back_as_records():
    assert parse_ctw3_ble_response(_frame(251, bytes.fromhex(ONE))) == {
        "drinkLog": [[1796382210, 86]]}


def test_the_same_drink_relayed_twice_counts_once():
    """The owner's D4 relays this fountain too, from a secret it cached."""
    now = 1796382210 + 600
    state = {}
    apply_ctw3_drinks(state, decode_ctw3_drinks(bytes.fromhex(ONE)), now=now)
    apply_ctw3_drinks(state, decode_ctw3_drinks(bytes.fromhex(ONE)), now=now)
    assert state["drinking"]["todayCount"] == 1
    assert state["drinking"]["todaySeconds"] == 86
    assert state["drinking"]["lastStart"] == "2026-12-04T11:03:30+00:00"
    assert state["drinking"]["lastSeconds"] == 86


def test_today_is_cut_at_local_midnight_even_without_a_new_drink():
    start, _, _ = local_day_bounds(now=1796382210)
    state = {}
    apply_ctw3_drinks(state, [[int(start) - 60, 40], [int(start) + 60, 20]], now=start + 120)
    assert state["drinking"]["todayCount"] == 1
    assert state["drinking"]["todaySeconds"] == 20
    # The next morning, with nothing new: today is empty, the last drink stays.
    apply_ctw3_drinks(state, [], now=start + 86400 + 3600)
    assert state["drinking"]["todayCount"] == 0
    assert state["drinking"]["lastSeconds"] == 20


def test_the_log_forgets_what_is_older_than_it_keeps():
    state = {}
    apply_ctw3_drinks(state, [[1000, 10]], now=1000 + DRINK_LOG_KEEP_S + 1)
    assert "drinkLog" not in state
    apply_ctw3_drinks(state, [[5000, 10]], now=5000)
    apply_ctw3_drinks(state, [], now=5000 + DRINK_LOG_KEEP_S + 1)
    assert state["drinkLog"] == []
    assert state["drinking"]["lastStart"] is None


def test_the_pet_sensor_bytes_are_little_endian():
    st = parse_ctw3_ble_response(_frame(210, AT_BOWL))["states"]
    assert st["detectStatus"] == 2
    assert st["detectBaseline"] == 1462
    assert st["detectLevel"] == 4090


def test_the_induction_switches_are_read_and_written_in_place():
    st = parse_ctw3_ble_response(_frame(230, LONG))["states"]
    assert st["smartInductiveSwitch"] == 1
    assert st["batteryInductiveSwitch"] == 1
    assert st["energyInterval"] == 25          # why the number steps by 1
    cmd, payload = ble_command_for(_paired_ctw3(**st), "ctw3_battery_induction", 0)
    assert cmd == 221
    assert payload == bytes.fromhex("030300190e10010200000100")


@pytest.mark.asyncio
async def test_a_drink_log_alone_is_stored_and_does_not_end_the_session():
    """The status comes later in the same session; hanging up on the log
    would cut it off."""
    bridge, reg, ble = _bridge_with("d4sh")
    ble.get(700).mac = "A4C138B6623E"
    await bridge._ble_relay._handle_ble_response(reg.get(10), {
        "content": json.dumps(_frame(251, bytes.fromhex(ONE)))})
    dev = ble.get(700)
    assert dev.state["drinkLog"] == [[1796382210, 86]]
    assert not any(json.loads(p).get("params", {}).get("connect_action") == 0
                   for _, p in bridge._client.sent)
