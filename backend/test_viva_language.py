import unittest

from viva_language import language_lock, explicit_language_request


class LanguageLockTests(unittest.TestCase):
    def test_direct_commands_work_without_api_detection(self):
        for command, expected in [
            ('Switch to Spanish', 'es'), ('Please switch to Punjabi.', 'pa'),
            ('Can you reply in Bengali?', 'bn'), ('Spanish mein bolo', 'es'),
            ('Switch back to English', 'en'), ('Use Hinglish', 'hi'),
        ]:
            with self.subTest(command=command):
                detection = explicit_language_request(command)
                self.assertIsNotNone(detection)
                state = language_lock('hi', True, detection, command)
                self.assertEqual(state['language_code'], expected)
                self.assertTrue(state['language_switch_accepted'])
                self.assertEqual(state['mixed_language'], command == 'Use Hinglish')

    def test_negated_quoted_and_incidental_language_mentions_are_not_commands(self):
        for text in ['Do not switch to Spanish', 'I am studying Spanish',
                     'What if I say switch to Spanish?', '"Switch to Spanish"',
                     'Spanish', 'Switch to Spanish or French']:
            self.assertIsNone(explicit_language_request(text), text)

    def test_isolated_word_without_explicit_request_stays_locked(self):
        state = language_lock('hi', True, {
            'language_code': 'bn', 'confidence': 0.99, 'explicit_switch': False,
        })
        self.assertEqual(state['language_code'], 'hi')
        self.assertTrue(state['mixed_language'])

    def test_natural_language_switches_in_both_directions(self):
        previous = 'en'
        for candidate in ['en', 'hi', 'bn', 'en']:
            state = language_lock(previous, False, {
                'language_code': candidate, 'confidence': 0.98,
                'substantive': True, 'explicit_switch': False,
            })
            self.assertEqual(state['language_code'], candidate)
            previous = state['language_code']

    def test_uncertain_transcription_does_not_switch(self):
        state = language_lock('hi', False, {
            'language_code': 'bn', 'confidence': 0.6, 'substantive': True,
        })
        self.assertEqual(state['language_code'], 'hi')

    def test_real_sentence_switches_even_if_substantive_flag_is_wrong(self):
        state = language_lock('en', False, {
            'language_code': 'hi', 'confidence': 1, 'substantive': False,
        }, 'स्टैक में आखिरी तत्व पहले निकलता है।')
        self.assertEqual(state['language_code'], 'hi')

    def test_single_word_cannot_switch_even_if_classifier_says_substantive(self):
        state = language_lock('hi', False, {
            'language_code': 'en', 'confidence': 1, 'substantive': True,
        }, 'stack')
        self.assertEqual(state['language_code'], 'hi')

    def test_explicit_punjabi_request_bypasses_confidence_threshold(self):
        for confidence in [0.85, 0.2, None]:
            state = language_lock('hi', False, {
                'language_code': 'pa', 'confidence': confidence, 'explicit_switch': True,
            }, 'Switch to Punjabi')
            self.assertEqual(state['language_code'], 'pa')
            self.assertTrue(state['language_switch_accepted'])

    def test_natural_punjabi_switch_threshold_with_mixed_language(self):
        for mixed in [False, True]:
            for confidence, expected in [(0.79, 'hi'), (0.8, 'pa'), (0.85, 'pa')]:
                with self.subTest(mixed=mixed, confidence=confidence):
                    state = language_lock('hi', False, {
                        'language_code': 'pa', 'confidence': confidence,
                        'mixed_language': mixed, 'explicit_switch': False,
                    }, 'Main Punjabi vich jawab de reha haan')
                    self.assertEqual(state['language_code'], expected)
                    self.assertEqual(state['mixed_language'], mixed if expected == 'pa' else False)

    def test_clear_explicit_switch_is_accepted(self):
        state = language_lock('en', False, {
            'language_code': 'hi', 'confidence': 0.95, 'explicit_switch': True,
            'mixed_language': True,
        })
        self.assertEqual(state['language_code'], 'hi')
        self.assertTrue(state['mixed_language'])
        self.assertTrue(state['language_switch_accepted'])

    def test_malformed_or_missing_detection_retains_previous(self):
        for confidence in [None, '0.99', True, float('nan'), 10]:
            state = language_lock('bn', False, {
                'language_code': 'en', 'confidence': confidence, 'explicit_switch': False,
                'substantive': True,
            })
            self.assertEqual(state['language_code'], 'bn')
        self.assertEqual(language_lock('bn', False, {})['language_code'], 'bn')

    def test_invalid_target_retains_previous(self):
        state = language_lock('bn', False, {
            'language_code': 'unknown', 'confidence': 1, 'explicit_switch': True,
        })
        self.assertEqual(state['language_code'], 'bn')


if __name__ == '__main__':
    unittest.main()
