"""Calendar-day movement evidence is separate from the 30-minute timeline."""
import unittest

from pilotsuite.core import motion_day


ZONE = {'zone_id':'fixture-zone', 'zone_revision':3, 'area_id':'room',
        'room_revision':2, 'signal':'binary_sensor.fixture_motion'}
TZ = 'Europe/Berlin'
EVAL = '2026-10-26T12:00:00Z'
START, END = '2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z'


def row(kind, at, **kwargs):
    return {'kind':kind, 'scope':ZONE, 'at':at} | ({'signal_type':'motion'} if kind == 'state_change' else {}) | kwargs


def coverage(start=START, end=END, **kwargs):
    return row('coverage', END, start=start, end=end, source='fixture_history', **kwargs)


class MotionDayTests(unittest.TestCase):
    def project(self, **rows):
        return motion_day.project(selection=ZONE, evaluated_at=EVAL, display_timezone=TZ, rows=rows)

    def test_yesterday_uses_zone_midnights_not_rolling_24_hours(self):
        self.assertEqual(motion_day.yesterday(EVAL, TZ), ('2026-10-25', START, END))
        self.assertEqual(motion_day.yesterday('2026-03-30T09:00:00Z', TZ),
                         ('2026-03-29', '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z'))
        # This UTC instant is already the 26th in the selected zone.
        self.assertEqual(motion_day.yesterday('2026-10-25T23:30:00Z', TZ), ('2026-10-25', START, END))

    def test_repeated_midnight_uses_first_instant_at_either_boundary(self):
        tz = 'America/Havana'
        for evaluated_at, expected in (
            ('2025-11-03T05:02:00Z', ('2025-11-02', '2025-11-02T04:00:00Z', '2025-11-03T05:00:00Z')),
            ('2025-11-02T05:02:00Z', ('2025-11-01', '2025-11-01T04:00:00Z', '2025-11-02T04:00:00Z')),
        ):
            with self.subTest(evaluated_at=evaluated_at):
                self.assertEqual(motion_day.yesterday(evaluated_at, tz), expected)

    def test_nonexistent_midnight_on_existing_date_rejects_either_boundary(self):
        # In Havana on March 9 the clock jumps from March 8 to March 9 at 01:00.
        for evaluated_at in ('2025-03-10T04:02:00Z', '2025-03-09T05:02:00Z'):
            with self.subTest(evaluated_at=evaluated_at), self.assertRaises(ValueError):
                motion_day.yesterday(evaluated_at, 'America/Havana')

    def test_skipped_calendar_date_does_not_fall_back(self):
        # Apia skipped December 30; December 31's "yesterday" cannot borrow December 29.
        with self.assertRaises(ValueError):
            motion_day.yesterday('2011-12-30T10:02:00Z', 'Pacific/Apia')

    def test_latest_covered_activation_uses_utc_order_in_repeated_hour(self):
        result = self.project(first=row('state_change', '2026-10-25T00:55:00Z', value='on'),
                              second=row('state_change', '2026-10-25T01:05:00Z', value='on'),
                              off=row('state_change', '2026-10-25T20:00:00Z', value='off'),
                              after=row('state_change', END, value='on'),
                              later_known=row('state_change', '2026-10-25T22:00:00Z',
                                              value='on', known_at='2026-10-26T12:00:01Z'),
                              foreign=row('state_change', '2026-10-25T22:10:00Z', value='on',
                                          scope={**ZONE, 'room_revision':1}),
                              cover=coverage())
        self.assertEqual(result['coverage']['status'], 'full')
        self.assertEqual(result['latest']['id'], 'second')
        self.assertEqual(result['latest']['at_local'], '2026-10-25T02:05:00+01:00')

    def test_partial_coverage_keeps_only_covered_event(self):
        result = self.project(cover=coverage(end='2026-10-25T09:00:00Z'),
                              left=row('state_change', START, value='on'),
                              right=row('state_change', '2026-10-25T09:00:00Z', value='on'))
        self.assertEqual((result['coverage']['status'], result['latest']['id']), ('partial', 'left'))

    def test_absent_or_not_yet_known_coverage_withholds_event(self):
        for rows in ({}, {'cover':coverage(known_at='2026-10-26T12:00:01Z')}):
            with self.subTest(rows=rows):
                result = self.project(**rows, seen=row('state_change', START, value='on'))
                self.assertIsNone(result['coverage'])
                self.assertIsNone(result['latest'])

    def test_full_coverage_can_have_no_admitted_activation(self):
        result = self.project(cover=coverage(), seed=row('start_state', '2026-10-24T21:58:00Z', value='on'),
                              unavailable=row('state_change', START, value='unavailable'))
        self.assertEqual(result['coverage']['status'], 'full')
        self.assertIsNone(result['latest'])

    def test_generic_binary_sensor_state_is_not_motion_evidence(self):
        result = self.project(cover=coverage(), other=row('state_change', START, value='on', signal_type='contact'))
        self.assertIsNone(result['latest'])

    def test_duplicate_coverage_or_conflicting_motion_at_one_instant_fails_closed(self):
        for rows in ({'cover':coverage(), 'other':coverage()},
                     {'cover':coverage(), 'on':row('state_change', START, value='on'),
                      'off':row('state_change', START, value='off')}):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                self.project(**rows)
