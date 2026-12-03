"""The T5 display re-init button: what it runs, where it goes, who gets it."""
import json
import shutil
import subprocess

import pytest

from petkit_local.devices import defaults, t5_display
from petkit_local.devices.base import Device
from petkit_local.devices.registry import DeviceRegistry
from petkit_local.devices.ble import BLERegistry
from petkit_local.ha.categories import get_entities_for_device
from petkit_local.ha.commands import handle_ha_command
from petkit_local.http.handlers.heartbeat import _to_heartbeat_content
from petkit_local.mqtt.bridge import MQTTBridge
from petkit_local.mqtt.topics import USER_GET_SUFFIX
from tests._fakes import FakeMqttClient


def _device(device_type: str) -> Device:
    d = Device(device_type=device_type, petkit_id=1, serial_number="SN")
    d.config.setdefault("settings", defaults.default_settings(d))
    return d


def _button(d: Device):
    return next((e for e in get_entities_for_device(d)
                 if e.key == "display_reinit" and e.component == "button"), None)


def test_only_the_t5_gets_the_button():
    """The pins are T5 wiring; on another model GPIO 70 could be anything."""
    assert _button(_device("t5")) is not None
    for other in ("t3", "t4", "t6", "t7", "d4sh", "w5"):
        assert _button(_device(other)) is None, other


def test_the_press_is_a_run_cmd_frame_for_user_get():
    d = _device("t5")
    suffix, frame = handle_ha_command(d, _button(d), "")
    assert suffix == USER_GET_SUFFIX
    assert frame["msgType"] == 0
    assert frame["user_cmd"]["run_cmd"] == t5_display.reinit_script()


def test_the_command_bytes_are_oled_init_in_order():
    """Read out of T5 `ctrl` `Oled_Init`; the order is the firmware's."""
    assert t5_display.OLED_INIT_COMMANDS == (
        0xAE, 0xA8, 0x7F, 0xD5, 0xF0, 0xC0, 0xD3, 0x00, 0xDC, 0x00, 0x20,
        0x81, 0x5F, 0xA0, 0xA4, 0xA6, 0xAD, 0x8A, 0xD9, 0x22, 0xDB, 0x35, 0xAF)


@pytest.mark.skipif(shutil.which("sh") is None, reason="needs a POSIX sh")
def test_the_script_writes_exactly_those_bytes(tmp_path):
    """Run it against a fake sysfs and SPI node: the reset pulse happens, D/C
    ends at command, and the bytes on the "bus" are the init sequence.

    The SPI node is a regular file here, so the guard's `[ -c ]` becomes
    `[ -f ]` and each per-byte `>` becomes `>>` to keep every byte written."""
    gpio = tmp_path / "gpio"
    for pin in (67, 70):
        (gpio / f"gpio{pin}").mkdir(parents=True)
        (gpio / f"gpio{pin}" / "value").write_text("1\n")
    spi = tmp_path / "spi"
    spi.write_bytes(b"")

    script = (t5_display.reinit_script()
              .replace("/sys/class/gpio", str(gpio))
              .replace("/dev/spidev0.0", str(spi))
              .replace("[ -c $S ]", "[ -f $S ]")
              .replace('> $S;', '>> $S;'))
    subprocess.run(["sh", "-c", "usleep() { :; }; " + script], check=True, timeout=10)
    out = spi.read_bytes()

    assert out == bytes(t5_display.OLED_INIT_COMMANDS)
    assert (gpio / "gpio70" / "value").read_text().strip() == "1"
    assert (gpio / "gpio67" / "value").read_text().strip() == "0"


def test_the_script_does_nothing_on_hardware_without_those_pins(tmp_path):
    script = t5_display.reinit_script().replace("/sys/class/gpio", str(tmp_path))
    marker = tmp_path / "ran"
    script = script.replace("echo 0 >", f"touch {marker}; echo 0 >", 1)
    subprocess.run(["sh", "-c", "usleep() { :; }; " + script], check=True, timeout=10)
    assert not marker.exists()


async def test_over_mqtt_it_goes_to_user_get_not_a_service_topic():
    reg = DeviceRegistry()
    dev = reg.get_or_create(petkit_id=10, device_type="t5", serial_number="SN")
    bridge = MQTTBridge(reg, None, BLERegistry())
    bridge._client = FakeMqttClient()
    dev.mqtt_product_key, dev.mqtt_device_name = "pk", "dn"

    await bridge.publish_to_device(dev, USER_GET_SUFFIX, t5_display.reinit_frame())

    topic, payload, _kw = bridge._client.published[-1]
    assert topic == "/pk/dn/user/get"
    assert json.loads(payload)["user_cmd"]["run_cmd"] == t5_display.reinit_script()


def test_over_the_heartbeat_the_routing_tag_is_not_sent():
    """The command router tags a queued command with its suffix; a `msgType`
    frame is passed through as-is, so the tag must come off first."""
    frame = t5_display.reinit_frame()
    frame["_service_suffix"] = USER_GET_SUFFIX
    sent = json.loads(_to_heartbeat_content(frame))
    assert "_service_suffix" not in sent
    assert sent["msgType"] == 0
    assert sent["user_cmd"]["run_cmd"] == t5_display.reinit_script()


# --- the scheduled re-init ---------------------------------------------------

NOW = 1_800_000_000.0


class _Registry:
    def __init__(self, *devices):
        self.devices = list(devices)
        self.dirty = 0

    def all(self):
        return self.devices

    def mark_dirty(self):
        self.dirty += 1


def _scheduled(device_type="t5", **local):
    d = _device(device_type)
    d.last_heartbeat = NOW - 10
    d.config["local"] = {t5_display.AUTO_KEY: 1, **local}
    return d


def test_off_by_default_and_hourly_when_turned_on():
    d = _device("t5")
    d.last_heartbeat = NOW - 10
    assert not t5_display.is_due(d, NOW)
    assert t5_display.local_defaults() == {t5_display.AFTER_WORK_KEY: 1,
                                           t5_display.AUTO_KEY: 0,
                                           t5_display.INTERVAL_KEY: 60}
    d.config["local"] = {t5_display.AUTO_KEY: 1}
    assert t5_display.is_due(d, NOW)
    t5_display.mark_sent(d, NOW)
    d.last_heartbeat = NOW + 60 * 60 - 10
    assert not t5_display.is_due(d, NOW + 59 * 60)
    assert t5_display.is_due(d, NOW + 60 * 60)


def test_the_interval_is_the_owners_and_clamped():
    d = _scheduled(**{t5_display.INTERVAL_KEY: 30, t5_display.LAST_KEY: NOW})
    d.last_heartbeat = NOW + 30 * 60
    assert not t5_display.is_due(d, NOW + 29 * 60)
    assert t5_display.is_due(d, NOW + 30 * 60)
    d.config["local"][t5_display.INTERVAL_KEY] = 1     # below the floor
    assert not t5_display.is_due(d, NOW + 14 * 60)


def test_never_while_the_box_is_working_spraying_or_lit():
    for state in ({"workingState": 0}, {"deodorizing": 1}, {"lightOn": 1}):
        d = _scheduled()
        d.state.update(state)
        assert not t5_display.is_due(d, NOW), state
    d = _scheduled()
    d.state.update({"workingState": -1, "deodorizing": 0, "lightOn": 0})
    assert t5_display.is_due(d, NOW)


def test_not_for_a_device_that_is_gone_or_not_a_t5():
    gone = _scheduled()
    gone.last_heartbeat = NOW - 3600
    assert not t5_display.is_due(gone, NOW)
    assert not t5_display.is_due(_scheduled("t4"), NOW)
    assert not t5_display.is_due(_scheduled("t6"), NOW)


async def test_the_watcher_sends_once_and_restarts_the_interval():
    d = _scheduled()
    reg = _Registry(d, _scheduled("t4"))
    sent = []

    async def deliver(device, suffix, payload):
        sent.append((device.petkit_id, suffix, payload))

    assert await t5_display.watch_once(reg, deliver, USER_GET_SUFFIX, now=NOW) == 1
    assert sent == [(d.petkit_id, USER_GET_SUFFIX, t5_display.reinit_frame())]
    assert reg.dirty == 1
    assert await t5_display.watch_once(reg, deliver, USER_GET_SUFFIX, now=NOW + 60) == 0


def test_a_button_press_restarts_the_interval():
    d = _scheduled()
    handle_ha_command(d, _button(d), "")
    assert not t5_display.is_due(d, d.config["local"][t5_display.LAST_KEY] + 60)


def test_the_schedule_controls_stay_local():
    """Neither is a device setting: `settings` is served back to the box."""
    d = _device("t5")
    ents = {e.key: e for e in get_entities_for_device(d)}
    assert handle_ha_command(d, ents["display_auto_reinit"], "ON") is None
    assert handle_ha_command(d, ents["display_reinit_interval"], "120") is None
    assert d.config["local"][t5_display.AUTO_KEY] == 1
    assert d.config["local"][t5_display.INTERVAL_KEY] == 120
    assert t5_display.AUTO_KEY not in d.config["settings"]


# --- after a drum job ---------------------------------------------------------

from petkit_local.events.normalize import MOTOR_DONE_AT, apply_derived_state  # noqa: E402


def _idle_t5():
    d = _device("t5")
    d.last_heartbeat = NOW - 5
    d.state["workingState"] = -1
    return d


def test_a_leveling_report_arms_the_after_job_reinit():
    """Code 12 is the T5's HTTP "leveling done" (logcat, fw 902)."""
    d = _idle_t5()
    apply_derived_state(d, "12", {"start_reason": 2})
    done = d.state[MOTOR_DONE_AT]
    assert not t5_display.is_due(d, done + 2)          # let the done page draw
    assert t5_display.is_due(d, done + t5_display.AFTER_WORK_DELAY_S)
    t5_display.mark_sent(d, done + t5_display.AFTER_WORK_DELAY_S)
    assert not t5_display.is_due(d, done + 600)        # once per job


def test_every_drum_job_arms_it_but_a_spray_does_not():
    for code in ("5", "6", "7", "12"):                  # clean, empty, reset, level
        d = _idle_t5()
        apply_derived_state(d, code, {})
        assert MOTOR_DONE_AT in d.state, code
    d = _idle_t5()
    apply_derived_state(d, "8", {})                     # deodorizing: no drum
    assert MOTOR_DONE_AT not in d.state


def test_the_after_job_reinit_can_be_switched_off_and_waits_for_idle():
    d = _idle_t5()
    d.state[MOTOR_DONE_AT] = NOW - 30
    d.state["workingState"] = 0                         # the next job already runs
    assert not t5_display.is_due(d, NOW)
    d.state["workingState"] = -1
    assert t5_display.is_due(d, NOW)
    d.config["local"] = {t5_display.AFTER_WORK_KEY: 0}
    assert not t5_display.is_due(d, NOW)
