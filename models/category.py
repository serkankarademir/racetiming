"""Category domain model (e.g. "Elite Men", "Women", "Master 40+")."""

from dataclasses import dataclass
from typing import Optional


@dataclass
class Category:
    id: Optional[int]
    name: str
    sort_order: int = 0
    laps: int = 1
    start_time: Optional[str] = None
    start_interval: int = 0
    color: str = "#4f46e5"
    notes: Optional[str] = None
    # Distance configuration: for a lap race, total_distance_km is derived
    # (laps * lap_distance_km) + loop_distance_km; for a Final Result race,
    # total_distance_km is entered directly and the other two stay 0.
    lap_distance_km: float = 0.0
    loop_distance_km: float = 0.0
    total_distance_km: float = 0.0

    @property
    def computed_total_distance_km(self) -> float:
        """The actual race distance to use for reports/average speed -
        derived from laps for a lap race, entered directly otherwise."""
        if self.lap_distance_km or self.loop_distance_km:
            return round(self.laps * self.lap_distance_km + self.loop_distance_km, 3)
        return self.total_distance_km

    @staticmethod
    def from_row(row) -> "Category":
        return Category(
            id=row["id"],
            name=row["name"],
            sort_order=row["sort_order"],
            laps=row["laps"],
            start_time=row["start_time"],
            start_interval=row["start_interval"],
            color=row["color"],
            notes=row["notes"],
            lap_distance_km=row["lap_distance_km"],
            loop_distance_km=row["loop_distance_km"],
            total_distance_km=row["total_distance_km"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "sort_order": self.sort_order,
            "laps": self.laps,
            "start_time": self.start_time,
            "start_interval": self.start_interval,
            "color": self.color,
            "notes": self.notes,
            "lap_distance_km": self.lap_distance_km,
            "loop_distance_km": self.loop_distance_km,
            "total_distance_km": self.total_distance_km,
            "computed_total_distance_km": self.computed_total_distance_km,
        }
