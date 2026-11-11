import asyncio
import hashlib
import io
import threading
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, patch
from unittest.mock import Mock

import httpx
from fastapi import HTTPException
from fastapi import UploadFile
from starlette.datastructures import Headers
from cloud_workspace import Cloud, CloudWorkspaceMiddleware, metadata_read
from workspace_cache import WorkspaceCache

USER_A = '00000000-0000-0000-0000-000000000001'
USER_B = '00000000-0000-0000-0000-000000000002'


class WorkspacePerformanceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.env = patch.dict('os.environ', {'SUPABASE_URL': 'https://example.test', 'SUPABASE_PUBLISHABLE_KEY': 'public'})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.cache = WorkspaceCache()
        self.addCleanup(self.cache.close)
        self.cache_patch = patch('cloud_workspace.object_cache', self.cache)
        self.cache_patch.start()
        self.addCleanup(self.cache_patch.stop)

    def cloud(self, owner=USER_A):
        cloud = Cloud('token')
        cloud.user = {'id': owner}
        return cloud

    def row(self, path, content, owner=USER_A):
        digest = hashlib.sha256(content).hexdigest()
        return {'path': path, 'storage_path': f'{owner}/{path}.{digest}', 'digest': digest}

    async def test_repeat_reads_refresh_manifest_but_do_not_redownload_same_object(self):
        cloud = self.cloud()
        content = b'private lesson'
        cloud.rows = AsyncMock(return_value=[self.row('subject/notes.txt', content)])
        cloud.call = AsyncMock(return_value=httpx.Response(200, content=content))
        with TemporaryDirectory() as first, TemporaryDirectory() as second:
            await cloud.hydrate(Path(first))
            await cloud.hydrate(Path(second))
            self.assertEqual((Path(second) / 'subject/notes.txt').read_bytes(), content)
        self.assertEqual(cloud.rows.await_count, 2)
        self.assertEqual(cloud.call.await_count, 1)
        self.assertEqual(cloud.cache_hits, 1)

    async def test_owner_and_updated_hash_are_separate_cache_entries(self):
        for owner, content in [(USER_A, b'first'), (USER_B, b'first'), (USER_A, b'updated')]:
            cloud = self.cloud(owner)
            cloud.rows = AsyncMock(return_value=[self.row('subject/notes.txt', content, owner)])
            cloud.call = AsyncMock(return_value=httpx.Response(200, content=content))
            with TemporaryDirectory() as temporary:
                await cloud.hydrate(Path(temporary))
            cloud.call.assert_awaited_once()

    async def test_metadata_read_downloads_no_document_blobs(self):
        cloud = self.cloud()
        cloud.metadata_only = True
        content = b'[]'
        cloud.rows = AsyncMock(return_value=[self.row('subject/materials.json', content), self.row('subject/slides.pptx', b'large file')])
        cloud.call = AsyncMock(return_value=httpx.Response(200, content=content))
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            manifest = await cloud.hydrate(root)
            self.assertTrue((root / 'subject/materials.json').is_file())
            self.assertFalse((root / 'subject/slides.pptx').exists())
            self.assertEqual(len(manifest), 2)
        cloud.call.assert_awaited_once()

    async def test_download_concurrency_is_bounded_and_greater_than_one(self):
        cloud = self.cloud()
        cloud.rows = AsyncMock(return_value=[self.row(f'subject/{i}.txt', b'data') for i in range(9)])
        active = 0
        peak = 0
        async def download(*args, **kwargs):
            nonlocal active, peak
            active += 1
            peak = max(peak, active)
            await asyncio.sleep(0)
            active -= 1
            return httpx.Response(200, content=b'data')
        cloud.call = download
        with TemporaryDirectory() as temporary:
            await cloud.hydrate(Path(temporary))
        self.assertGreater(peak, 1)
        self.assertLessEqual(peak, 4)

    async def test_checksum_mismatch_is_not_cached(self):
        cloud = self.cloud()
        cloud.rows = AsyncMock(return_value=[self.row('subject/file.txt', b'correct')])
        cloud.call = AsyncMock(return_value=httpx.Response(200, content=b'wrong'))
        with TemporaryDirectory() as temporary:
            with self.assertRaises(HTTPException):
                await cloud.hydrate(Path(temporary))
        self.assertEqual(self.cache.size, 0)

    async def test_read_only_route_never_commits_partial_workspace(self):
        async def app(scope, receive, send):
            await send({'type': 'http.response.start', 'status': 200, 'headers': []})
            await send({'type': 'http.response.body', 'body': b'{}'})
        with patch.object(Cloud, 'call', AsyncMock(return_value=httpx.Response(200, json={'id': USER_A}))), \
             patch.object(Cloud, 'hydrate', AsyncMock(return_value={})), patch.object(Cloud, 'sync', AsyncMock()) as sync:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=CloudWorkspaceMiddleware(app)), base_url='http://test') as client:
                response = await client.get('/subjects/123/materials', headers={'Authorization': 'Bearer token'})
        self.assertEqual(response.status_code, 200)
        sync.assert_not_awaited()

    async def test_voice_does_not_wait_for_same_users_document_job(self):
        entered = asyncio.Event()
        release = asyncio.Event()
        async def app(scope, receive, send):
            if scope['path'] == '/ai/generate':
                entered.set()
                await release.wait()
            await send({'type': 'http.response.start', 'status': 200, 'headers': []})
            await send({'type': 'http.response.body', 'body': b'{}'})
        with patch.object(Cloud, 'call', AsyncMock(return_value=httpx.Response(200, json={'id': USER_A}))), \
             patch.object(Cloud, 'hydrate', AsyncMock(return_value={})), patch.object(Cloud, 'sync', AsyncMock()):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=CloudWorkspaceMiddleware(app)), base_url='http://test', headers={'Authorization': 'Bearer token'}) as client:
                job = asyncio.create_task(client.get('/ai/generate'))
                await entered.wait()
                try:
                    voice = await asyncio.wait_for(client.get('/ai/voice'), timeout=1)
                    self.assertEqual(voice.status_code, 200)
                finally:
                    release.set()
                    await job

    async def test_connection_pool_is_reused_and_closed(self):
        cloud = self.cloud()
        client = httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(200, json={})))
        cloud.client = client
        await cloud.call('GET', '/rest/v1/subjects')
        await cloud.call('GET', '/rest/v1/workspace_files')
        self.assertIs(cloud.client, client)
        await cloud.close()
        self.assertTrue(client.is_closed)

    async def test_transcription_provider_runs_off_the_server_event_loop(self):
        from main import transcribe_mimo_audio
        main_thread = threading.get_ident()
        used_threads = []
        def generate(*args, **kwargs):
            used_threads.append(threading.get_ident())
            return Mock(text='A DFA has a finite set of states.')
        file = UploadFile(filename='answer.webm', file=io.BytesIO(b'audio'), headers=Headers({'content-type': 'audio/webm'}))
        with patch.dict('os.environ', {'GEMINI_API_KEY': 'test-key'}), patch('main.genai.Client'), patch('main.generate_with_recovery', side_effect=generate):
            response = await transcribe_mimo_audio(file=file)
        self.assertIn('DFA', response['transcript'])
        self.assertTrue(all(thread != main_thread for thread in used_threads))

    async def test_uploaded_evaluation_provider_runs_off_the_server_event_loop(self):
        from ai_features import evaluate_uploaded_answer
        main_thread = threading.get_ident()
        used_threads = []
        def generate(*args, **kwargs):
            used_threads.append(threading.get_ident())
            return Mock(text='Clear answer with a missing example.')
        file = UploadFile(filename='answer.png', file=io.BytesIO(b'image'), headers=Headers({'content-type': 'image/png'}))
        with patch('ai_features.get_gemini_credentials', return_value=('test-key', 'test-model')), \
             patch('ai_features.get_subject_context', return_value=''), patch('ai_features.genai.Client'), \
             patch('ai_features.generate_with_recovery', side_effect=generate):
            response = await evaluate_uploaded_answer(file=file, question='Define DFA', subject_id='')
        self.assertIn('missing example', response['result'])
        self.assertTrue(all(thread != main_thread for thread in used_threads))

    def test_metadata_allowlist_does_not_include_ai_writes_files_or_analytics(self):
        for path in ('/subjects/x/materials', '/ai/exams', '/ai/syllabus/x/coverage'):
            self.assertTrue(metadata_read({'method': 'GET', 'path': path}))
        for method, path in [('POST', '/subjects/x/materials'), ('GET', '/subjects/x/materials/y/file'), ('GET', '/ai/analytics/real-overview')]:
            self.assertFalse(metadata_read({'method': method, 'path': path}))

    def test_disk_cache_evicts_and_expires(self):
        cache = WorkspaceCache(max_bytes=5, ttl=10)
        self.addCleanup(cache.close)
        with patch('workspace_cache.time.monotonic', return_value=0):
            cache.store('first', b'123')
            cache.store('second', b'456')
            self.assertNotIn('first', cache.entries)
            self.assertLessEqual(cache.size, 5)
        with patch('workspace_cache.time.monotonic', return_value=11):
            cache.prune()
        self.assertEqual(cache.size, 0)
