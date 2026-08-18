"""
Race / project model.

A "race" and a "project" are the same thing in this application: opening a
project means opening the race it represents (projects/<name>/config.json +
race.db). This class represents the metadata stored in config.json.

Note: `race_type` is a free-text discipline label (e.g. "Mountain Bike",
"Road") - it is unrelated to `is_lap_race`, which is the structural toggle
that decides whether the Lap column/lap counting appears anywhere in the
app (Athletes, Timing, Results, exports). A "Final Result Race" (single
finish-line pass, no laps) still uses `is_lap_race=False` regardless of
what `race_type` says.
"""

from dataclasses import dataclass, asdict
from typing import Optional


@dataclass
class Race:
    name: str
    race_type: str = ""
    organizer: str = ""
    city: str = ""
    race_date: str = ""
    description: str = ""
    is_lap_race: bool = True
    official_left_title: str = "Finiş Hakemi"
    official_left_name: str = ""
    official_right_title: str = "Yarış Komiseri"
    official_right_name: str = ""

    @staticmethod
    def from_dict(data: dict) -> "Race":
        right_title = data.get("official_right_title", "Yarış Komiseri")
        if right_title == "Baş Hakem":
            right_title = "Yarış Komiseri"
        return Race(
            name=data.get("name", data.get("race_name", "")),
            race_type=data.get("race_type", ""),
            organizer=data.get("organizer", ""),
            city=data.get("city", ""),
            race_date=data.get("race_date", ""),
            description=data.get("description", ""),
            is_lap_race=data.get("is_lap_race", True),
            official_left_title=data.get("official_left_title", "Finiş Hakemi"),
            official_left_name=data.get("official_left_name", ""),
            official_right_title=right_title,
            official_right_name=data.get("official_right_name", ""),
        )

    def to_dict(self) -> dict:
        return asdict(self)
