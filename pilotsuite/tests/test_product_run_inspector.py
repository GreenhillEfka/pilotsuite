"""Product inspector presentation; no real HA or live trace access."""
import unittest
from pathlib import Path


class ProductRunInspectorTests(unittest.TestCase):
    def test_asset_starts_without_an_implicitly_selected_run(self):
        page = Path(__file__).resolve().parents[1] / 'pilotsuite/web/product-run-inspector.html'
        self.assertTrue(page.is_file(), 'Product inspector entry asset is missing')
        self.assertIn('<option value="">', page.read_text(encoding='utf-8'))
