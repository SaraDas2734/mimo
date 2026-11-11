import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from main import VoiceRequest, generate_mimo_voice


class VoiceEndpointTests(unittest.IsolatedAsyncioTestCase):
    async def invoke(self, response=None, error=None):
        client = AsyncMock()
        client.post.return_value = response
        client.post.side_effect = error
        with patch.dict('os.environ', {
            'ELEVENLABS_API_KEY': 'test-secret', 'ELEVENLABS_VOICE_ID': 'same-mimo',
        }), patch('main.httpx.AsyncClient') as factory:
            factory.return_value.__aenter__.return_value = client
            result = await generate_mimo_voice(VoiceRequest(text='Hello!', language_code='en'))
        self.assertTrue(client.post.call_args.args[0].endswith('/same-mimo'))
        return result

    async def test_successful_audio(self):
        result = await self.invoke(httpx.Response(200, content=b'audio'))
        self.assertEqual(result.body, b'audio')

    async def test_provider_error_explains_failure_without_secret(self):
        with self.assertRaises(HTTPException) as raised:
            await self.invoke(httpx.Response(401, json={
                'detail': {'message': 'Invalid credential test-secret'},
            }))
        self.assertEqual(raised.exception.status_code, 502)
        self.assertIn('401', raised.exception.detail)
        self.assertNotIn('test-secret', raised.exception.detail)

    async def test_network_error(self):
        with self.assertRaises(HTTPException) as raised:
            await self.invoke(error=httpx.ConnectError('blocked'))
        self.assertEqual(raised.exception.status_code, 503)
        self.assertIn('network', raised.exception.detail)

    async def test_timeout(self):
        with self.assertRaises(HTTPException) as raised:
            await self.invoke(error=httpx.ReadTimeout('timeout'))
        self.assertEqual(raised.exception.status_code, 504)
        self.assertIn('timed out', raised.exception.detail)


if __name__ == '__main__':
    unittest.main()
