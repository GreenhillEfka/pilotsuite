"""Read-only projection of validated App-owned configuration savepoints."""
from datetime import datetime, timezone


def summarize_savepoints(rows):
    """Emit no IDs, labels, config, digests or Home Assistant backup claims."""
    unavailable = {"status": "unavailable"}
    if not isinstance(rows, (tuple, list)) or len(rows) > 64:
        return unavailable
    dates = []
    skipped = 0
    for row in rows:
        if not isinstance(row, dict):
            return unavailable
        if row.get("valid") is False:
            skipped += 1
            continue
        if row.get("valid") is not True or row.get("scope") != "pilotsuite_zone_configuration":
            return unavailable
        stamp = row.get("created_at")
        if not isinstance(stamp, str) or not 1 <= len(stamp) <= 64:
            return unavailable
        try:
            date = datetime.fromisoformat(stamp)
            if date.utcoffset() is None:
                return unavailable
            dates.append(date.astimezone(timezone.utc))
        except (ValueError, OverflowError):
            return unavailable
    return {"status": "available", "count": len(dates), "unreadable_count": skipped,
            "latest_at": max(dates).isoformat() if dates else None}
