import datetime

try:
    import zoneinfo
except ImportError:
    from backports import zoneinfo  # type: ignore


class TimeService:
    _time_zone = None

    @classmethod
    def get_time_zone_name(cls) -> str:
        if cls._time_zone is None:
            # Automatically detect local operating system time zone
            local_tz = datetime.datetime.now().astimezone().tzinfo
            cls._time_zone = str(local_tz) if local_tz else "UTC"
        return cls._time_zone

    @classmethod
    def set_time_zone(cls, tz_name: str):
        cls._time_zone = tz_name

    @classmethod
    def get_tz_info(cls):
        tz_name = cls.get_time_zone_name()
        try:
            return zoneinfo.ZoneInfo(tz_name)
        except Exception:
            return datetime.datetime.now().astimezone().tzinfo

    @classmethod
    def now(cls) -> datetime.datetime:
        """Returns timezone-aware datetime in local OS timezone."""
        return datetime.datetime.now(cls.get_tz_info())

    @classmethod
    def format_log_timestamp(cls, dt: datetime.datetime = None) -> str:
        if dt is None:
            dt = cls.now()
        elif dt.tzinfo is None:
            dt = dt.replace(tzinfo=cls.get_tz_info())
        
        local_dt = dt.astimezone(cls.get_tz_info())
        tz_name = cls.get_time_zone_name()
        return f"{local_dt.strftime('%Y-%m-%d %H:%M:%S')} {tz_name}"

    @classmethod
    def get_custom_start_timestamp(cls, custom_time_str: str) -> datetime.datetime:
        now = cls.now()
        parts = [int(p) for p in custom_time_str.strip().split(':')]
        h = parts[0] if len(parts) > 0 else 0
        m = parts[1] if len(parts) > 1 else 0
        s = parts[2] if len(parts) > 2 else 0
        return now.replace(hour=h, minute=m, second=s, microsecond=0)

    @classmethod
    def calculate_net_time_seconds(cls, passage_time: str, athlete_start_time: str) -> float:
        """Calculates Net Time = Passage Time - Athlete Start Time for Time Trial."""
        def parse_time_to_seconds(t_str: str) -> float:
            if not t_str:
                return 0.0
            parts = [float(p) for p in t_str.strip().split(':')]
            if len(parts) == 3:
                return parts[0] * 3600 + parts[1] * 60 + parts[2]
            elif len(parts) == 2:
                return parts[0] * 3600 + parts[1] * 60
            return 0.0

        p_sec = parse_time_to_seconds(passage_time)
        s_sec = parse_time_to_seconds(athlete_start_time)
        return max(0.0, p_sec - s_sec)
