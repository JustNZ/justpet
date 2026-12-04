"""HA sensors for a per-pet virtual device — the pet, not the hardware.

A household with two cats and one litter box wants per-cat history, which no
device entity can express. `ai/pets.py::PetRegistry` owns the pets and
`ha/publisher.py` publishes each as its own HA device (identifiers
`petkit_pet_{id}`, a namespace of its own so pet ids cannot collide with device
ids) using the list below. Modeled on Jezza34000/homeassistant_petkit's pet
sensors.

Unlike every other list here these do NOT go through `ha/categories.py`:
they belong to no device type, and unlike a device the values are not reported
by anything — `publish_pet_state` recomputes all of them from the event store.
"""
from petkit_local.ha.discovery import EntityDef

PET_SENSORS = [
    EntityDef(component="sensor", key="last_visit", name="Last Visit",
              value_path="state.lastVisit", device_class="timestamp", icon="mdi:cat"),
    # The state classes put these into HA's long-term statistics, so a cat's
    # weight and habits can be graphed over months -- past the add-on's own
    # event retention. Adding a state class to an existing entity keeps it.
    EntityDef(component="sensor", key="visits_today", name="Visits Today",
              value_path="state.visitsToday", icon="mdi:counter",
              state_class="total_increasing"),
    EntityDef(component="sensor", key="last_visit_weight", name="Last Visit Weight",
              value_path="state.lastVisitWeight", device_class="weight", unit="g",
              icon="mdi:scale-bathroom", state_class="measurement"),
    EntityDef(component="sensor", key="last_visit_duration", name="Last Visit Duration",
              value_path="state.lastVisitDuration", unit="s", device_class="duration",
              icon="mdi:timer-outline", state_class="measurement"),
    # Health, from `events/pet_health.py`: each compares the cat with her own
    # recent past, so nothing here is configured per animal.
    EntityDef(component="sensor", key="weight_7d", name="Weight (7-Day Typical)",
              value_path="state.weight7d", device_class="weight", unit="g",
              icon="mdi:scale-bathroom", state_class="measurement"),
    EntityDef(component="sensor", key="weight_change", name="Weight Change",
              value_path="state.weightChangePct", unit="%", icon="mdi:trending-down",
              state_class="measurement"),
    EntityDef(component="sensor", key="visits_24h", name="Visits (24 h)",
              value_path="state.visits24h", icon="mdi:counter", state_class="measurement"),
    EntityDef(component="sensor", key="usual_visits", name="Usual Visits per Day",
              value_path="state.usualVisits", icon="mdi:chart-bell-curve",
              state_class="measurement"),
    EntityDef(component="binary_sensor", key="weight_loss", name="Weight Loss",
              value_path="state.weightLoss", device_class="problem"),
    EntityDef(component="binary_sensor", key="no_visit", name="No Visit for 24 h",
              value_path="state.noVisit", device_class="problem"),
    EntityDef(component="binary_sensor", key="frequent_visits", name="Frequent Visits",
              value_path="state.frequentVisits", device_class="problem"),
    # From the litter box's own waste analysis (events/litter_analysis.py):
    # a T5 with Urine pH Detection on. Unknown for a cat no analysed visit
    # has been recorded for. No pH sensor on purpose: the box reads pH from
    # the litter's colour, and on ordinary litter that is a constant 7.0.
    EntityDef(component="sensor", key="urine_clumps_today", name="Urine Clumps Today",
              value_path="state.urineClumpsToday", icon="mdi:water-outline",
              state_class="measurement"),
    EntityDef(component="sensor", key="soft_stools_7d", name="Soft Stools (7 Days)",
              value_path="state.softStools7d", icon="mdi:emoticon-poop",
              state_class="measurement"),
    EntityDef(component="sensor", key="hard_stools_7d", name="Hard Stools (7 Days)",
              value_path="state.hardStools7d", icon="mdi:emoticon-poop-outline",
              state_class="measurement"),
    EntityDef(component="binary_sensor", key="soft_stool", name="Soft Stool",
              value_path="state.softStool", device_class="problem"),
    EntityDef(component="sensor", key="last_device_used", name="Last Device Used",
              value_path="state.lastDeviceUsed", icon="mdi:home-floor-a"),
]
