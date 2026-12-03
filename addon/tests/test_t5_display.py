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
