"""Re-initialise a T5's OLED without rebooting the box.

**The failure this exists for** (captured on a real T5, 2026-12-03): after some
hours the display freezes on whatever frame it last showed, while everything
else keeps working. It is not a software hang. `ctrl` keeps running its display
state machine, and on every redraw the kernel logs hundreds of
`spidev spi0.0` transfers. The panel's controller simply stops acting on
them. Buttons don't help, and neither does the power button's long press, which
only flips `pk_hmi_set_power_sta` and never re-runs `Oled_Init`. That function
runs once, at boot, which is why only a power cycle recovered it.

**The fix is to repeat `Oled_Init` from a shell**, which worked first time on
that frozen panel. The sequence is read out of T5 `ctrl` (`Oled_Init`,
0x46e72c):

* GPIO 70 is the panel reset: low, 100 ms, high, 100 ms.
* GPIO 67 is D/C, and 0 selects a command, as in `OLED_WR_Byte`.
* Then 23 command bytes go out one transfer at each, as the firmware sends them.
  `81 5F` is `Oled_Set_Brightness(0x5f)` inlined; `AF` turns the panel on.

The panel comes back with whatever is in its RAM, and `ctrl` repaints over it
on its next redraw.

GPIO 69 (set high after the reset, most likely panel power) and the
`Fill_All`/full-refresh calls are deliberately not repeated. Both stay as the
running `ctrl` left them, and neither was needed for the recovery.

**Why this is a shell command and not a protocol message:** no service or
setting in the firmware reaches `Oled_Init`. So this travels as a
`user_cmd.run_cmd`, the same `msgType` frame the patchers use
(`patchers/common.py::build_run_cmd`). That frame is confirmed executed on a T5
over both MQTT `user/get` and the HTTP heartbeat, and it needs no patch on the
device.

The pin numbers and init bytes are T5 hardware. On any other model GPIO 70
could be wired to something else entirely, a motor driver included, so this is
offered for the T5 only (`ha/categories.py`), and the script additionally exits
untouched unless the two GPIOs `ctrl` exported for the panel and the SPI node
are all present.

Writing to `/dev/spidev0.0` from outside `ctrl` races `ctrl`'s own transfers
for the length of the loop. The worst case is one garbled frame, and pressing
the button again fixes that.
"""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, Awaitable, Callable

from petkit_local.events.normalize import MOTOR_DONE_AT
from petkit_local.utils.coerce import to_float, to_int

log = logging.getLogger(__name__)

#: `Oled_Init`'s command bytes, in the order `ctrl` sends them.
OLED_INIT_COMMANDS: tuple[int, ...] = (
    0xAE,              # display off
    0xA8, 0x7F,        # multiplex ratio: 128 lines
    0xD5, 0xF0,        # clock divide / oscillator
    0xC0,              # COM scan direction
    0xD3, 0x00,        # display offset
    0xDC, 0x00,        # display start line
    0x20,              # memory addressing mode
    0x81, 0x5F,        # contrast (Oled_Set_Brightness(0x5f))
    0xA0,              # segment remap
    0xA4,              # display follows RAM
    0xA6,              # normal (not inverted)
    0xAD, 0x8A,        # DC-DC control
    0xD9, 0x22,        # pre-charge period
    0xDB, 0x35,        # VCOMH deselect level
    0xAF,              # display on
)

GPIO_RESET = 70
GPIO_DC = 67
SPI_NODE = "/dev/spidev0.0"


def reinit_script() -> str:
    """The shell command that re-runs `Oled_Init` on a T5.

    Busybox `printf` takes octal escapes, not `\\x`, so each byte is written as
    `\\NNN`. The `[ -w ]` guard makes the command a no-op on hardware whose
    panel is not wired the way the T5's is.
    """
    octal = " ".join(f"{b:03o}" for b in OLED_INIT_COMMANDS)
    gpio = "/sys/class/gpio"
    return (
        f"G={gpio}; S={SPI_NODE}; "
        f"[ -w $G/gpio{GPIO_RESET}/value ] && [ -w $G/gpio{GPIO_DC}/value ] "
        f"&& [ -c $S ] || exit 0; "
        f"echo 0 > $G/gpio{GPIO_RESET}/value; usleep 100000; "
        f"echo 1 > $G/gpio{GPIO_RESET}/value; usleep 100000; "
        f"echo 0 > $G/gpio{GPIO_DC}/value; "
        f'for b in {octal}; do printf "\\\\$b" > $S; done'
    )


def reinit_frame() -> dict[str, Any]:
    """The `msgType` frame carrying `reinit_script`.

    The same shape as `patchers/common.py::build_run_cmd`, but as a dict
    because both the MQTT `user/get` publish and the heartbeat queue take one.
    """
    return {"msgType": 0, "user_cmd": {"run_cmd": reinit_script()}}


# --- the automatic re-inits ---------------------------------------------------
#
# A freeze cannot be detected: SPI to this panel is write-only and `ctrl` never
# learns it froze. So every automatic remedy is a blind re-init, and each is
# VISIBLE: one sent to a healthy panel was watched on hardware (2026-12-03) and
# gives a short flicker, then the normal picture. Two triggers exist:
#
# * AFTER A DRUM JOB (on by default). Both freezes caught on 2026-12-03 froze
#   the leveling page mid-run, and a third leveling run did not freeze, so it
#   is intermittent and tied to the drum moving rather than to anything `ctrl`
#   does differently -- its page sequence was identical in all three. A re-init
#   a few seconds after each cleaning, emptying, reset or leveling clears such a
#   freeze while nobody is likely to be watching, and costs one flicker per job.
# * ON A TIMER (off by default), every N minutes, for a freeze with some other
#   cause.
#
# Both skip a box that is working, spraying or lit, and one that is offline.

#: `config["local"]` keys: ours, never served to the device.
AFTER_WORK_KEY = "displayReinitAfterWork"
AUTO_KEY = "displayAutoReinit"
INTERVAL_KEY = "displayReinitInterval"
LAST_KEY = "displayLastReinit"

DEFAULT_INTERVAL_MIN = 60
MIN_INTERVAL_MIN = 15
MAX_INTERVAL_MIN = 1440

#: How long after a drum job ends before re-initialising. The box shows its
#: "done" page and returns to the menu ~3 s after the completion report (T5
#: logcat: `cmd=30` follows `cmd=1,value=7`), so this lands after that redraw.
AFTER_WORK_DELAY_S = 8

#: A device not heard from for this long is left alone. A frame queued for a
#: device that is gone would fire whenever it came back, at no chosen time.
ONLINE_WITHIN_S = 300

#: Short, because the after-job trigger should follow the job, not trail it by
#: a minute. A pass is a dict lookup per device.
WATCH_INTERVAL_S = 5.0

#: `state_tables.WORK_MODE_IDLE`, repeated so this module keeps to `utils`.
_IDLE = -1


def local_defaults() -> dict[str, Any]:
    """What the controls show before anyone sets them: after-job on, timer off."""
    return {AFTER_WORK_KEY: 1, AUTO_KEY: 0, INTERVAL_KEY: DEFAULT_INTERVAL_MIN}


def _busy(device: Any) -> bool:
    """The box is doing something the display is showing: a work cycle, a spray
    or the light. Redrawing under those is exactly the flicker to avoid."""
    state = device.state or {}
    mode = state.get("workingState")
    if mode is not None and mode != _IDLE:
        return True
    return bool(state.get("deodorizing")) or bool(state.get("lightOn"))


def _after_work_due(device: Any, local: dict, last: float, now: float) -> bool:
    if not to_int(local.get(AFTER_WORK_KEY), 1):
        return False
    done = to_float((device.state or {}).get(MOTOR_DONE_AT), 0.0)
    return done > last and now - done >= AFTER_WORK_DELAY_S


def _timer_due(local: dict, last: float, now: float) -> bool:
    if not to_int(local.get(AUTO_KEY), 0):
        return False
    minutes = to_int(local.get(INTERVAL_KEY), DEFAULT_INTERVAL_MIN)
    minutes = min(max(minutes, MIN_INTERVAL_MIN), MAX_INTERVAL_MIN)
    return now - last >= minutes * 60


def is_due(device: Any, now: float) -> bool:
    """Whether an automatic re-init should go to `device` now."""
    if str(getattr(device, "device_type", "")).lower() != "t5":
        return False
    local = device.config.get("local") or {}
    last = to_float(local.get(LAST_KEY), 0.0)
    if not (_after_work_due(device, local, last, now) or _timer_due(local, last, now)):
        return False
    contact = max(device.last_heartbeat, device.last_state_report,
                  device.last_seen, device.last_mqtt)
    if now - contact > ONLINE_WITHIN_S:
        return False
    return not _busy(device)


def mark_sent(device: Any, now: float) -> None:
    """Restart the interval. A button press counts too, so an hourly schedule
    does not flicker the panel again minutes after someone pressed it."""
    device.config.setdefault("local", {})[LAST_KEY] = now


Deliver = Callable[[Any, str, dict[str, Any]], Awaitable[Any]]


async def watch_once(registry: Any, deliver: Deliver, suffix: str,
                     now: float | None = None) -> int:
    """Send every due re-init once. Returns how many went out."""
    now = time.time() if now is None else now
    sent = 0
    for device in registry.all():
        if not is_due(device, now):
            continue
        mark_sent(device, now)
        await deliver(device, suffix, reinit_frame())
        log.info("Automatic display re-init sent to device %d", device.petkit_id)
        sent += 1
    if sent:
        mark = getattr(registry, "mark_dirty", None)
        if mark is not None:
            mark()
    return sent


async def watch_loop(registry: Any, deliver: Deliver, suffix: str,
                     interval: float = WATCH_INTERVAL_S) -> None:
    """Forever: re-init each T5 after a drum job, or on its owner's timer."""
    while True:
        try:
            await watch_once(registry, deliver, suffix)
        except Exception:  # noqa: BLE001 - a watcher that dies watches nothing
            log.exception("Display re-init watcher iteration failed")
        await asyncio.sleep(interval)
