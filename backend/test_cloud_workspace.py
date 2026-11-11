import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from fastapi import FastAPI, BackgroundTasks
from cloud_workspace import Cloud, CloudWorkspaceMiddleware
from user_workspace import uploads

USER_A = '00000000-0000-0000-0000-000000000001'
USER_B = '00000000-0000-0000-0000-000000000002'


class CloudSecurityTests(unittest.IsolatedAsyncioTestCase):
    async def request(self, app, token=None, method='GET', path='/ai/test'):
        async def receive():
            return {'type': 'http.request', 'body': b'', 'more_body': False}
        messages = []
        async def send(message):
            messages.append(message)
        await app({'type': 'http', 'method': method, 'path': path,
                   'headers': [(b'authorization', f'Bearer {token}'.encode())] if token else []}, receive, send)
        return messages

    async def test_missing_auth_never_reaches_ai(self):
        downstream = AsyncMock()
        response = await self.request(CloudWorkspaceMiddleware(downstream))
        self.assertEqual(response[0]['status'], 401)
        downstream.assert_not_awaited()

    async def test_forged_token_never_reaches_ai(self):
        downstream = AsyncMock()
        with patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_PUBLISHABLE_KEY': 'public'}), \
             patch.object(Cloud, 'call', AsyncMock(side_effect=HTTPException(401, 'Invalid session'))):
            response = await self.request(CloudWorkspaceMiddleware(downstream), 'forged')
        self.assertEqual(response[0]['status'], 401)
        downstream.assert_not_awaited()

    async def test_two_users_have_separate_scratch_directories(self):
        visited = []
        async def call(cloud, method, path, **kwargs):
            return httpx.Response(200, json={'id': cloud.headers['Authorization'].split()[-1]})
        async def hydrate(cloud, root):
            (root / 'private.txt').write_text(cloud.user['id'])
            return {}
        async def downstream(scope, receive, send):
            path = uploads / 'private.txt'
            await asyncio.sleep(0)
            visited.append((path, path.read_text()))
            await send({'type': 'http.response.start', 'status': 200, 'headers': []})
            await send({'type': 'http.response.body', 'body': b'{}'})
        with patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_PUBLISHABLE_KEY': 'public'}), \
             patch.object(Cloud, 'call', call), patch.object(Cloud, 'hydrate', hydrate), \
             patch.object(Cloud, 'sync', AsyncMock()):
            app = CloudWorkspaceMiddleware(downstream)
            await asyncio.gather(self.request(app, USER_A), self.request(app, USER_B))
        self.assertEqual({value for _, value in visited}, {USER_A, USER_B})
        self.assertNotEqual(visited[0][0], visited[1][0])
        self.assertTrue(all(not path.exists() for path, _ in visited))

    async def test_upload_failure_does_not_commit_new_manifest(self):
        with patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_PUBLISHABLE_KEY': 'public'}):
            cloud = Cloud('token')
        cloud.user = {'id': USER_A}
        cloud.call = AsyncMock(side_effect=HTTPException(502, 'Storage failed'))
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root / 'notes.txt').write_text('private notes')
            with self.assertRaises(HTTPException):
                await cloud.sync(root, {})
        self.assertFalse(any('/rpc/' in call.args[1] for call in cloud.call.call_args_list))

    async def test_cloud_path_traversal_is_rejected(self):
        with patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_PUBLISHABLE_KEY': 'public'}):
            cloud = Cloud('token')
        cloud.rows = AsyncMock(return_value=[{'path': '../escape.txt', 'storage_path': 'bad', 'digest': 'bad'}])
        cloud.call = AsyncMock()
        with TemporaryDirectory() as temp:
            with self.assertRaises(HTTPException):
                await cloud.hydrate(Path(temp))
        cloud.call.assert_not_awaited()

    async def test_fastapi_sync_endpoint_and_background_files_are_saved(self):
        app = FastAPI()
        captured = []

        @app.get('/ai/test')
        def endpoint(tasks: BackgroundTasks):
            (uploads / 'answer.txt').write_text('answer')
            tasks.add_task(lambda: (uploads / 'mapped.txt').write_text('mapping'))
            return {'ok': True}

        async def sync(cloud, root, before, history):
            captured.append({p.name: p.read_text() for p in root.iterdir()})

        with patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_PUBLISHABLE_KEY': 'public'}), \
             patch.object(Cloud, 'call', AsyncMock(return_value=httpx.Response(200, json={'id': USER_A}))), \
             patch.object(Cloud, 'hydrate', AsyncMock(return_value={})), patch.object(Cloud, 'sync', sync):
            transport = httpx.ASGITransport(app=CloudWorkspaceMiddleware(app))
            async with httpx.AsyncClient(transport=transport, base_url='http://test') as client:
                response = await client.get('/ai/test', headers={'Authorization': 'Bearer test'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(captured, [{'answer.txt': 'answer', 'mapped.txt': 'mapping'}])

    async def test_save_failure_is_not_reported_as_success(self):
        async def downstream(scope, receive, send):
            await send({'type': 'http.response.start', 'status': 200, 'headers': []})
            await send({'type': 'http.response.body', 'body': b'{}'})
        with patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_PUBLISHABLE_KEY': 'public'}), \
             patch.object(Cloud, 'call', AsyncMock(return_value=httpx.Response(200, json={'id': USER_A}))), \
             patch.object(Cloud, 'hydrate', AsyncMock(return_value={})), \
             patch.object(Cloud, 'sync', AsyncMock(side_effect=HTTPException(502, 'Save failed'))):
            response = await self.request(CloudWorkspaceMiddleware(downstream), USER_A)
        self.assertEqual(response[0]['status'], 502)
        self.assertEqual(json.loads(response[1]['body'])['detail'], 'Save failed')


if __name__ == '__main__':
    unittest.main()
