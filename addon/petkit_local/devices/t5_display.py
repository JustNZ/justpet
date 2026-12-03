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

from typing import Any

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
