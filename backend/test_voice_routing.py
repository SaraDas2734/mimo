import unittest
from unittest.mock import patch

from voice_routing import voice_options


class VoiceRoutingTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict('os.environ', {
            'ELEVENLABS_VOICE_ID': 'default',
            'ELEVENLABS_VOICE_ID_BN': 'bengali',
            'ELEVENLABS_VOICE_ID_HI': 'hindi',
            'ELEVENLABS_VOICE_ID_HI_MIXED': 'hinglish',
        }, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_romanized_bengali_uses_language_metadata(self):
        voice, payload = voice_options('Ami bolchi', 'bn')
        self.assertEqual(voice, 'default')
        self.assertEqual(payload['language_code'], 'bn')
        self.assertEqual(payload['model_id'], 'eleven_v3')

    def test_hinglish_keeps_mimo_voice_without_forcing_one_language(self):
        voice, payload = voice_options('Ye correct answer hai', 'hi', True)
        self.assertEqual(voice, 'default')
        self.assertNotIn('language_code', payload)

    def test_unconfigured_language_falls_back(self):
        voice, payload = voice_options('Bonjour', 'fr')
        self.assertEqual(voice, 'default')
        self.assertEqual(payload['language_code'], 'fr')

    def test_legacy_bengali_script_detection(self):
        voice, payload = voice_options('\u0986\u09ae\u09bf', None)
        self.assertEqual(voice, 'default')
        self.assertEqual(payload['language_code'], 'bn')

    def test_invalid_code_is_not_forwarded(self):
        _, payload = voice_options('Hello', '../bad')
        self.assertNotIn('language_code', payload)


if __name__ == '__main__':
    unittest.main()
