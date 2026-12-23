"""Exact shared query arguments without contacting Recorder."""
import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, Mock, patch

SOURCE = Path(__file__).resolve().parents[2] / "custom_components/pilotsuite_single_action/zone_recorder_window.py"
spec = importlib.util.spec_from_file_location("zone_recorder_window_fixture", SOURCE)
window = importlib.util.module_from_spec(spec)
spec.loader.exec_module(window)


class ZoneRecorderWindowTests(IsolatedAsyncioTestCase):
    async def test_exact_existing_query_for_two_and_six_hours(self):
        hass = object()
        rows = object()
        backend = SimpleNamespace(async_add_executor_job=AsyncMock(return_value=rows))
        recorder = ModuleType("homeassistant.components.recorder")
        recorder.get_instance = Mock(return_value=backend)
        recorder.history = SimpleNamespace(get_significant_states=Mock())
        now = datetime(2026, 12, 23, 3, 5, tzinfo=timezone.utc)
        with patch.dict("sys.modules", {recorder.__name__: recorder}), patch.object(window, "datetime") as clock:
            clock.now.return_value = now
            for hours in (2, 6):
                result = await window.read_significant_zone_window(hass, {"sensor.x", "binary_sensor.zone"}, hours=hours)
                start = now - timedelta(hours=hours)
                self.assertEqual(result, (rows, start, now))
                clock.now.assert_called_once_with(timezone.utc)
                recorder.get_instance.assert_called_once_with(hass)
                backend.async_add_executor_job.assert_awaited_once_with(
                    recorder.history.get_significant_states, hass, start, now,
                    ["binary_sensor.zone", "sensor.x"], None, True, False, False, False, False)
                clock.now.reset_mock()
                recorder.get_instance.reset_mock()
                backend.async_add_executor_job.reset_mock()

    async def test_reject_other_windows_before_any_recorder_call(self):
        recorder = ModuleType("homeassistant.components.recorder")
        recorder.get_instance = Mock()
        with patch.dict("sys.modules", {recorder.__name__: recorder}):
            for hours in (0, 3, 12, True, 2.0, "2", None):
                with self.assertRaises(ValueError):
                    await window.read_significant_zone_window(object(), {"binary_sensor.zone"}, hours=hours)
        recorder.get_instance.assert_not_called()
