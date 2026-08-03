"""Athlete domain model."""

from dataclasses import dataclass
from typing import Optional


@dataclass
class Athlete:
    id: Optional[int]
    bib_number: int
    first_name: str
    last_name: str
    license_number: Optional[str] = None
    team: Optional[str] = None
    birth_year: Optional[int] = None
    chip_number: Optional[str] = None
    chip_id: Optional[str] = None
    category_id: Optional[int] = None
    status: str = "registered"
    notes: Optional[str] = None
    # Populated by joined queries, not stored on this table.
    category_name: Optional[str] = None
    category_start_time: Optional[str] = None
    # Computed at read time (not a DB column) - True if this athlete has
    # DNS/DNF/DQ/finished status or at least one recorded lap. Used by the
    # Athletes page to highlight rows that already have activity.
    has_activity: bool = False

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()

    @staticmethod
    def from_row(row) -> "Athlete":
        keys = row.keys()
        return Athlete(
            id=row["id"],
            bib_number=row["bib_number"],
            first_name=row["first_name"],
            last_name=row["last_name"],
            license_number=row["license_number"],
            team=row["team"],
            birth_year=row["birth_year"],
            chip_number=row["chip_number"],
            chip_id=row["chip_id"],
            category_id=row["category_id"],
            status=row["status"],
            notes=row["notes"],
            category_name=row["category_name"] if "category_name" in keys else None,
            category_start_time=row["category_start_time"] if "category_start_time" in keys else None,
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "bib_number": self.bib_number,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "full_name": self.full_name,
            "license_number": self.license_number,
            "team": self.team,
            "birth_year": self.birth_year,
            "chip_number": self.chip_number,
            "chip_id": self.chip_id,
            "category_id": self.category_id,
            "category_name": self.category_name,
            "category_start_time": self.category_start_time,
            "status": self.status,
            "notes": self.notes,
            "has_activity": self.has_activity,
        }
