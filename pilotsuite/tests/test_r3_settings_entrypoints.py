"""R3 settings navigation contracts without HA or provider connections."""
from pathlib import Path
import re
import unittest

WEB = Path(__file__).resolve().parents[1] / "pilotsuite" / "web"


class SettingsEntrypointTests(unittest.TestCase):
    def test_existing_owner_paths_and_boundaries(self):
        src = (WEB / "workspace.js").read_text()
        start = src.index("const settingsIntro=E(")
        end = src.index("setup.prepend(settingsIntro);", start)
        settings = src[start:end]
        self.assertLess(settings.index("Habitus-Engine"), settings.index("['Styx'"))
        self.assertNotIn("links.prepend(", settings)
        routes = re.findall(r"\['[^']+','([^']+)','[^']+'\]", settings)
        self.assertEqual(routes, [
            "chat#styx-settings", "maintenance#maintenance-updates",
            "maintenance#maintenance-backups", "maintenance",
        ])
        for route in routes:
            page, sep, section = route.partition("#")
            html = (WEB / f"{page}.html").read_text()
            if sep:
                self.assertIn(f'id="{section}"', html)
        self.assertNotIn("'input'", settings)
        self.assertIn("Updates erfolgen über Home Assistant", settings)
        self.assertIn("Lokale Konfigurations-Speicherpunkte von nativen", settings)
