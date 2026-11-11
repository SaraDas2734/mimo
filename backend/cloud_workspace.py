"""Supabase auth/RLS gateway and private cloud persistence for legacy AI files.

The AI pipeline still works on files, in an isolated temporary directory per
request. A single backend worker serializes each user's workspace transactions.
No service role or frontend-provided user ID is used.
"""
import asyncio
from contextvars import ContextVar
import hashlib
import json
import os
import logging
import weakref
import re
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote, parse_qsl
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from starlette.responses import JSONResponse
from user_workspace import workspace_root
from frontend_delivery import is_frontend_request
from workspace_cache import object_cache

cloud_router = APIRouter(prefix='/account', tags=['Account'])
cloud_context = ContextVar('cloud_context')
_locks = weakref.WeakValueDictionary()


def metadata_read(scope):
    if scope.get('method') != 'GET':
        return False
    path = scope.get('path', '')
    return path == '/ai/exams' or bool(re.fullmatch(
        r'/(?:subjects/[^/]+/materials|ai/syllabus/[^/]+(?:/coverage)?|'
        r'ai/subjects/[^/]+/(?:exams(?:/[^/]+/study-plan)?|mock-attempts|subjective-attempts|viva-attempts)|'
        r'ai/study-guide/modules/[^/]+)', path))


class Cloud:
    def __init__(self, token):
        self.url = os.getenv('SUPABASE_URL', '').rstrip('/')
        key = os.getenv('SUPABASE_PUBLISHABLE_KEY') or os.getenv('SUPABASE_ANON_KEY', '')
        if not self.url or not key:
            raise HTTPException(503, 'Configure Supabase using AUTH_SETUP.md before signing in.')
        self.headers = {'apikey': key, 'Authorization': f'Bearer {token}'}
        self.user = None
        self.client = None
        self.metadata_only = False
        self.cache_hits = 0
        self.downloads = 0

    async def close(self):
        if self.client is not None:
            await self.client.aclose()
            self.client = None

    async def call(self, method, path, **kwargs):
        headers = {**self.headers, **kwargs.pop('headers', {})}
        if self.client is None:
            self.client = httpx.AsyncClient(timeout=90, limits=httpx.Limits(max_connections=6, max_keepalive_connections=6))
        try:
            response = await self.client.request(method, self.url + path, headers=headers, **kwargs)
        except httpx.RequestError as exc:
            raise HTTPException(503, 'Could not reach Supabase. Please retry.') from exc
        if response.status_code >= 400:
            if path == '/auth/v1/user':
                raise HTTPException(401, 'Session expired. Please sign in again.')
            # Provider error bodies may contain private data; do not return them.
            raise HTTPException(502, f'Cloud save/load failed ({response.status_code}). Check Supabase migration and policies.')
        return response

    async def rows(self, table, query=''):
        params = dict(parse_qsl(query))
        if 'limit' in params:
            return (await self.call('GET', f'/rest/v1/{table}', params=params)).json()
        params.setdefault('order', 'path.asc' if table == 'workspace_files' else 'id.asc')
        result = []
        while True:
            params.update(limit='1000', offset=str(len(result)))
            batch = (await self.call('GET', f'/rest/v1/{table}', params=params)).json()
            result.extend(batch)
            if len(batch) < 1000:
                return result

    async def save(self, table, data, conflict='id'):
        return await self.call('POST', f'/rest/v1/{table}?on_conflict={conflict}', json=data,
                               headers={'Prefer': 'resolution=merge-duplicates,return=minimal'})

    async def hydrate(self, root):
        rows = await self.rows('workspace_files', 'select=path,storage_path,digest')
        targets = []
        for row in rows:
            target = (root / row['path']).resolve()
            if not target.is_relative_to(root.resolve()):
                raise HTTPException(502, 'Invalid cloud file path.')
            if not self.metadata_only or target.suffix == '.json':
                targets.append((row, target))
        limit = asyncio.Semaphore(4)

        async def download(row, target):
            async with limit:
                key = object_cache.key(self.url, self.user['id'], row['storage_path'], row['digest'])
                if object_cache.restore(key, target):
                    self.cache_hits += 1
                    return
                response = await self.call('GET', '/storage/v1/object/authenticated/mimo-documents/' + quote(row['storage_path'], safe='/'))
                if hashlib.sha256(response.content).hexdigest() != row['digest']:
                    raise HTTPException(502, 'Cloud file checksum mismatch. Please retry.')
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(response.content)
                object_cache.store(key, response.content)
                self.downloads += 1

        results = await asyncio.gather(*(download(row, target) for row, target in targets), return_exceptions=True)
        for result in results:
            if isinstance(result, BaseException):
                raise result
        return {r['path']: r for r in rows}

    async def sync(self, root, previous, history=None):
        manifest = []
        materials = []
        obsolete = []
        for path in root.rglob('*'):
            if not path.is_file():
                continue
            relative = path.relative_to(root).as_posix()
            content = path.read_bytes()
            digest = hashlib.sha256(content).hexdigest()
            old = previous.get(relative)
            storage_path = f'{self.user["id"]}/{relative}.{digest}'
            if not old or old['digest'] != digest:
                await self.call('POST', '/storage/v1/object/mimo-documents/' + quote(storage_path, safe='/'),
                                content=content, headers={'Content-Type': 'application/octet-stream', 'x-upsert': 'true'})
                object_cache.store(object_cache.key(self.url, self.user['id'], storage_path, digest), content)
                if old:
                    obsolete.append(old['storage_path'])
            manifest.append({'path': relative, 'storage_path': storage_path, 'digest': digest})
        current = {r['path'] for r in manifest}
        obsolete.extend(old['storage_path'] for relative, old in previous.items() if relative not in current)
        if not history and current == set(previous) and all(previous[r['path']]['digest'] == r['digest'] for r in manifest):
            return
        for meta in root.glob('*/materials.json'):
            for item in json.loads(meta.read_text(encoding='utf-8')):
                materials.append({'id': item['file_id'], 'subject_id': meta.parent.name, 'data': item})
        # Atomically commit the manifest, relational file metadata, and generated
        # feature record. Upload failures leave the previous workspace intact.
        await self.call('POST', '/rest/v1/rpc/commit_workspace', json={
            'manifest': manifest, 'materials': materials, 'history': history,
        })
        if obsolete:
            try:
                await self.call('DELETE', '/storage/v1/object/mimo-documents', json={'prefixes': obsolete})
            except HTTPException:
                logging.getLogger('uvicorn.error').warning('Obsolete private file cleanup deferred')


class SubjectInput(BaseModel):
    name: str = Field(min_length=1, max_length=150)


@cloud_router.get('/subjects')
async def subjects():
    return await cloud_context.get().rows('subjects', 'select=id,name&order=created_at.asc')


@cloud_router.post('/subjects')
async def add_subject(body: SubjectInput):
    cloud = cloud_context.get()
    response = await cloud.call('POST', '/rest/v1/subjects', json={'user_id': cloud.user['id'], 'name': body.name.strip()},
                                headers={'Prefer': 'return=representation'})
    return response.json()[0]


@cloud_router.delete('/subjects/{subject_id}')
async def delete_subject(subject_id: UUID):
    cloud = cloud_context.get()
    # RLS scopes this list and every deletion to the verified user.
    rows = await cloud.rows('workspace_files', 'select=path,storage_path')
    selected = [r for r in rows if r['path'].startswith(str(subject_id) + '/')]
    await cloud.call('POST', '/rest/v1/rpc/delete_student_subject', json={'subject': str(subject_id)})
    if selected:
        try:
            await cloud.call('DELETE', '/storage/v1/object/mimo-documents', json={'prefixes': [r['storage_path'] for r in selected]})
        except HTTPException:
            logging.getLogger('uvicorn.error').warning('Deleted subject private file cleanup deferred')
    return {'deleted': True}


@cloud_router.get('/history/{kind}')
async def history(kind: str):
    allowed = {'ai_notes', 'study_plans', 'pyq_analyses', 'mock_exams', 'mock_attempts',
               'answer_evaluations', 'viva_sessions', 'chat_history'}
    if kind not in allowed:
        raise HTTPException(404, 'Unknown history category')
    return await cloud_context.get().rows(kind, 'select=*&order=created_at.desc&limit=100')


def history_table(path, body):
    if path == '/ai/generate':
        return {'AI Notes': 'ai_notes', 'PYQ Analyzer': 'pyq_analyses', 'Mock Exams': 'mock_exams',
                'Ask mimo': 'chat_history', 'Study Planner': 'study_plans'}.get(body.get('feature'))
    if path.endswith('/study-plan'):
        return 'study_plans'
    if path == '/ai/mock-exams/save-attempt':
        return 'mock_attempts'
    if path in ('/ai/evaluate-upload', '/ai/subjective-test/evaluate'):
        return 'answer_evaluations'
    if path in ('/ai/viva/start', '/ai/viva/respond'):
        return 'viva_sessions'
    if path == '/ai/subjective-test/generate-paper':
        return 'mock_exams'


class CloudWorkspaceMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['method'] == 'OPTIONS' or scope['path'] in ('/', '/health') or is_frontend_request(scope):
            return await self.app(scope, receive, send)
        cloud = None
        started = time.monotonic()
        try:
            headers = dict(scope['headers'])
            auth = headers.get(b'authorization', b'').decode()
            if not auth.startswith('Bearer '):
                raise HTTPException(401, 'Sign in with Google to continue.')
            cloud = Cloud(auth[7:])
            cloud.user = (await cloud.call('GET', '/auth/v1/user')).json()
            user_id = str(UUID(cloud.user['id']))
            # Audio and account reads never touch a file workspace. They must
            # not queue behind a long-running document generation for this user.
            if scope['path'] in ('/ai/voice', '/ai/transcribe', '/ai/diagnostic') or (scope['method'] == 'GET' and scope['path'].startswith('/account/')):
                context = cloud_context.set(cloud)
                try:
                    return await self.app(scope, receive, send)
                finally:
                    cloud_context.reset(context)
            cloud.metadata_only = metadata_read(scope)
            # Keep weakly held locks: no permanent allocation per account.
            lock = _locks.setdefault(user_id, asyncio.Lock())
            async with lock:
                context = cloud_context.set(cloud)
                try:
                    if scope['path'].startswith('/account/') or scope['path'] in ('/ai/voice', '/ai/transcribe', '/ai/diagnostic'):
                        return await self.app(scope, receive, send)
                    with TemporaryDirectory(prefix='mimo-') as temp:
                        root = Path(temp)
                        before = await cloud.hydrate(root)
                        workspace = workspace_root.set(root)
                        outgoing = []
                        request_chunks = []

                        async def capture_receive():
                            message = await receive()
                            if message['type'] == 'http.request':
                                request_chunks.append(message.get('body', b''))
                            return message

                        async def capture_send(message):
                            outgoing.append(message)

                        try:
                            # Includes FastAPI background tasks before persistence.
                            await self.app(scope, capture_receive, capture_send)
                            status = next(m['status'] for m in outgoing if m['type'] == 'http.response.start')
                            if status < 400:
                                history = None
                                if scope['method'] in ('POST', 'PUT'):
                                    try:
                                        body = json.loads(b''.join(request_chunks))
                                    except (ValueError, UnicodeError):
                                        body = {}
                                    table = history_table(scope['path'], body)
                                    if table:
                                        payload = b''.join(m.get('body', b'') for m in outgoing)
                                        result = json.loads(payload)
                                        subject_id = body.get('subject_id')
                                        if '/subjects/' in scope['path']:
                                            subject_id = scope['path'].split('/subjects/')[1].split('/')[0]
                                        history = {'kind': table, 'subject_id': subject_id,
                                                   'data': {'request': body, 'response': result}}
                                # These allow-listed GET handlers only read JSON.
                                # Never commit a partially hydrated file tree.
                                if not cloud.metadata_only:
                                    await cloud.sync(root, before, history)
                            for message in outgoing:
                                await send(message)
                        finally:
                            workspace_root.reset(workspace)
                finally:
                    cloud_context.reset(context)
        except HTTPException as exc:
            await JSONResponse({'detail': exc.detail}, status_code=exc.status_code)(scope, receive, send)
        except Exception:
            logging.getLogger('uvicorn.error').exception('Cloud workspace request failed')
            await JSONResponse({'detail': 'Your work could not be saved. Please retry.'}, status_code=500)(scope, receive, send)
        finally:
            if cloud is not None:
                await cloud.close()
                logging.getLogger('uvicorn.error').info('mimo_request path=%s duration_ms=%d downloads=%d cache_hits=%d metadata_only=%s',
                    scope['path'], round((time.monotonic() - started) * 1000), cloud.downloads, cloud.cache_hits, cloud.metadata_only)
