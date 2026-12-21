import os
import unittest
from pathlib import Path
from unittest.mock import patch

from pilotsuite.app import Settings, create_app


class McpTransportBoundaryTest(unittest.TestCase):
    def test_existing_app_router_exposes_no_mcp_server_surface(self):
        with patch.dict(os.environ, {}, clear=True), patch('pilotsuite.app.PilotSuiteService') as service:
            service.return_value.context.path = Path('/unused-test-fixture')
            app = create_app(Settings.load())
        paths = {resource.canonical for resource in app.router.resources()}
        self.assertIn('/', paths)
        self.assertFalse(any('mcp' in part.lower() for path in paths for part in path.split('/')))
