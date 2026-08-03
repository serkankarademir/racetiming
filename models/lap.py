"""
Lap / time-record domain model.

Two times are stored for every lap:
- raw_time: exactly what the stopwatch/RFID reader captured, unmodified.
- corrected_time: raw_time with the athlete's category wave-start offset
  subtracted (see services/wave_start_service.py). For a race with a single
  mass start (no wave offsets), corrected_time equals raw_time.

Results, Timing, and Logs all display corrected_time as the athlete's
official race time - raw_time is kept for transparency/audit and is what
Logs shows alongside it.
"""

from dataclasses import dataclass
from typing import Optional


@dataclass
class Lap:
    id: Optional[int]
    athlete_id: int
    lap_number: int
    timestamp: str
    raw_time: str
    corrected_time: str
    source: str = "manual"
    penalty_seconds: int = 0

    @staticmethod
    def from_row(row) -> "Lap":
        return Lap(
            id=row["id"],
            athlete_id=row["athlete_id"],
            lap_number=row["lap_number"],
            timestamp=row["timestamp"],
            raw_time=row["raw_time"],
            corrected_time=row["corrected_time"],
            source=row["source"],
            penalty_seconds=row["penalty_seconds"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "athlete_id": self.athlete_id,
            "lap_number": self.lap_number,
            "timestamp": self.timestamp,
            "raw_time": self.raw_time,
            "corrected_time": self.corrected_time,
            "source": self.source,
            "penalty_seconds": self.penalty_seconds,
        }
