"""What a push says, in the language the phone registered with.

The title is the device's or the cat's name; the body says what happened and,
where there is one, what to do. Short enough for a lock screen: iOS shows
about two lines before it truncates.
"""
from __future__ import annotations

from petkit_local.notify.rules import Alert

LANGS = ("de", "en")

#: rule -> (de, en). `{detail}` is the device's own error text.
_TEXT: dict[str, tuple[str, str]] = {
    # health
    "weight_loss": ("Hat in der letzten Woche abgenommen.",
                    "Has lost weight over the last week."),
    "no_visit": ("Seit 24 Stunden nicht auf dem Klo gewesen.",
                 "Has not used the litter box for 24 hours."),
    "frequent_visits": ("Ungewöhnlich oft auf dem Klo – ein frühes Zeichen für Harnwegsprobleme.",
                        "Unusually many litter visits – an early sign of a urinary problem."),
    "soft_stool": ("Mehrmals weicher Kot in den letzten zwei Tagen.",
                   "Soft stool on several visits in the last two days."),
    # faults
    "error": ("Störung: {detail}", "Fault: {detail}"),
    "offline": ("Seit über 10 Minuten nicht erreichbar.",
                "Has been unreachable for more than 10 minutes."),
    "meal_missed": ("Eine geplante Mahlzeit wurde nicht ausgegeben.",
                    "A scheduled meal was not dispensed."),
    "food_blocked": ("Futter blockiert – bitte den Auswurf prüfen.",
                     "Food is blocked – check the outlet."),
    "w5_breakdown": ("Der Brunnen meldet eine Störung.", "The fountain reports a fault."),
    "ctw3_breakdown": ("Der Brunnen meldet eine Störung.", "The fountain reports a fault."),
    # care
    "food_low": ("Futter fast leer – bitte nachfüllen.", "Food is running low – time to refill."),
    "waste_bin": ("Abfallbehälter voll – bitte leeren.", "Waste bin is full – empty it."),
    "tray_full": ("Auffangschale voll – bitte leeren.", "Waste tray is full – empty it."),
    "water_lack": ("Wasser fast leer – bitte nachfüllen.", "Water is low – time to refill."),
    "w5_water_missing": ("Wasser fast leer – bitte nachfüllen.", "Water is low – time to refill."),
    "ctw3_water_lack": ("Wasser fast leer – bitte nachfüllen.", "Water is low – time to refill."),
    "liquid_lack": ("Duftflüssigkeit leer – bitte nachfüllen.",
                    "Deodorizer liquid is empty – time to refill."),
    "replace_filter": ("Filter wechseln.", "Time to replace the filter."),
    "w5_filter_warn": ("Filter wechseln.", "Time to replace the filter."),
    "ctw3_filter_warn": ("Filter wechseln.", "Time to replace the filter."),
    "desiccant_days": ("Trockenmittel wechseln.", "Time to replace the desiccant."),
    "n50_durability": ("N50-Geruchsneutralisierer wechseln.", "Time to replace the N50 deodorizer."),
    "n60_spray_days": ("N60-Spray wechseln.", "Time to replace the N60 spray."),
    "w5_clean_days": ("Brunnen reinigen.", "Time to clean the fountain."),
    "ctw3_clean_days": ("Brunnen reinigen.", "Time to clean the fountain."),
}

_FALLBACK = ("Braucht Aufmerksamkeit.", "Needs attention.")

_TEST = ("Benachrichtigungen funktionieren.", "Notifications are working.")


def lang_of(value: object) -> str:
    v = str(value or "").lower()[:2]
    return v if v in LANGS else "en"


def body(alert: Alert, lang: str) -> str:
    de, en = _TEXT.get(alert.rule, _FALLBACK)
    text = de if lang_of(lang) == "de" else en
    return text.format(detail=alert.detail or "?")


def test_body(lang: str) -> str:
    return _TEST[0] if lang_of(lang) == "de" else _TEST[1]
