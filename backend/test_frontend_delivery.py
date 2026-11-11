import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import httpx
from fastapi import FastAPI

from cloud_workspace import CloudWorkspaceMiddleware
from frontend_delivery import register_frontend


class FrontendDeliveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_production_login_callback_assets_public_but_api_private(self):
        with TemporaryDirectory() as temporary, patch.dict(os.environ, {'FRONTEND_DIST': temporary}):
            root = Path(temporary)
            (root / 'assets').mkdir()
            (root / 'index.html').write_text('<main>mimo</main>')
            (root / 'assets' / 'app.js').write_text('console.log("mimo")')
            app = FastAPI()
            register_frontend(app)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=CloudWorkspaceMiddleware(app)), base_url='http://test') as client:
                for path in ('/login', '/auth/callback', '/assets/app.js'):
                    response = await client.get(path)
                    self.assertEqual(response.status_code, 200, path)
                for path in ('/account/subjects', '/ai/exams', '/subjects/123/materials'):
                    response = await client.get(path)
                    self.assertEqual(response.status_code, 401, path)
                response = await client.get('/assets/../.env')
                self.assertNotEqual(response.status_code, 200)

    async def test_missing_build_fails_at_startup(self):
        with TemporaryDirectory() as temporary, patch.dict(os.environ, {'FRONTEND_DIST': temporary}):
            with self.assertRaisesRegex(RuntimeError, 'built frontend'):
                register_frontend(FastAPI())
