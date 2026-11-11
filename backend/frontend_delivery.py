"""Serve the built React app alongside the authenticated API in production."""
import os
from pathlib import Path

from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles


def frontend_directory():
    configured = os.getenv('FRONTEND_DIST')
    return Path(configured).resolve() if configured else None


def register_frontend(app):
    directory = frontend_directory()
    if directory is None:
        return
    if not (directory / 'index.html').is_file():
        raise RuntimeError('FRONTEND_DIST does not contain a built frontend/index.html')
    app.mount('/assets', StaticFiles(directory=directory / 'assets'), name='frontend-assets')

    async def frontend_page():
        return FileResponse(directory / 'index.html', headers={'Cache-Control': 'no-cache'})

    app.add_api_route('/login', frontend_page, methods=['GET'], include_in_schema=False)
    app.add_api_route('/auth/callback', frontend_page, methods=['GET'], include_in_schema=False)

    async def favicon():
        return FileResponse(directory / 'favicon.svg')

    app.add_api_route('/favicon.svg', favicon, methods=['GET'], include_in_schema=False)


def is_frontend_request(scope):
    if not os.getenv('FRONTEND_DIST') or scope.get('method') not in ('GET', 'HEAD'):
        return False
    path = scope.get('path', '')
    return path in ('/login', '/auth/callback', '/favicon.svg') or path.startswith('/assets/')
