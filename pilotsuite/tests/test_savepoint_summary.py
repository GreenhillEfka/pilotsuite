import unittest

from pilotsuite.core.savepoint_summary import summarize_savepoints


class SavepointSummaryTest(unittest.TestCase):
    def test_scoped_metadata_only(self):
        def row(at):
            return dict(valid=True, scope="pilotsuite_zone_configuration", created_at=at,
                        label="Private", id="private-id", sha256="not exposed", zones=["private"])
        self.assertEqual(summarize_savepoints([
            row("2026-12-21T19:00:00+02:00"), row("2026-12-21T17:01:00Z"),
            dict(valid=False, id="damaged"),
        ]), {"status": "available", "count": 2, "unreadable_count": 1,
             "latest_at": "2026-12-21T17:01:00+00:00"})

    def test_empty_is_not_unavailable(self):
        self.assertEqual(summarize_savepoints([]), {"status": "available", "count": 0,
                        "unreadable_count": 0, "latest_at": None})
        for rows in (None, [{}], [dict(valid=True, scope="home_assistant_backup")],
                     [dict(valid=True, scope="pilotsuite_zone_configuration",
                           created_at="2026-12-21T18:00:00")], [{}]*65):
            self.assertEqual(summarize_savepoints(rows), {"status": "unavailable"})
