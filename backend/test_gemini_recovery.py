import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException
from google.genai import types
import httpx

from gemini_recovery import generate_with_recovery, RecoveryExhausted


class ProviderError(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(f'Provider HTTP {code}')


class GeminiRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.sleep = patch('gemini_recovery.time.sleep').start()
        self.env = patch.dict('os.environ', {'GEMINI_FALLBACK_MODEL': 'backup'})
        self.env.start()
        self.addCleanup(patch.stopall)

    def generate(self, **kwargs):
        return generate_with_recovery(self.client, model='primary', contents=['lesson'], **kwargs)

    def test_transient_overload_recovers_without_switching_model(self):
        result = Mock(text='correct answer')
        self.client.models.generate_content.side_effect = [ProviderError(503), result]
        self.assertIs(self.generate(), result)
        self.assertEqual([call.kwargs['model'] for call in self.client.models.generate_content.call_args_list], ['primary', 'primary'])
        self.sleep.assert_called_once()

    def test_fallback_keeps_prompt_json_and_visual_settings(self):
        result = Mock(text='{}')
        config = types.GenerateContentConfig(system_instruction='educational rules', response_mime_type='application/json', temperature=0.2)
        self.client.models.generate_content.side_effect = [ProviderError(503), ProviderError(503), result]
        self.assertIs(self.generate(config=config), result)
        calls = self.client.models.generate_content.call_args_list
        self.assertEqual([c.kwargs['model'] for c in calls], ['primary', 'primary', 'backup'])
        for call in calls:
            self.assertEqual(call.kwargs['contents'], ['lesson'])
            self.assertEqual(call.kwargs['config'].response_mime_type, 'application/json')
            self.assertEqual(call.kwargs['config'].system_instruction, 'educational rules')
            self.assertEqual(call.kwargs['config'].http_options.retry_options.attempts, 1)
        self.assertIsNone(config.http_options)

    def test_configuration_quota_and_input_errors_are_not_retried(self):
        for code in (400, 401, 403, 404, 429):
            with self.subTest(code=code):
                self.client.reset_mock()
                self.sleep.reset_mock()
                self.client.models.generate_content.side_effect = ProviderError(code)
                with self.assertRaises(ProviderError):
                    self.generate()
                self.assertEqual(self.client.models.generate_content.call_count, 1)
                self.sleep.assert_not_called()

    def test_total_exhaustion_is_bounded_and_marked_for_outer_wrappers(self):
        self.client.models.generate_content.side_effect = ProviderError(503)
        with self.assertRaises(RecoveryExhausted) as raised:
            self.generate()
        self.assertEqual(self.client.models.generate_content.call_count, 3)
        self.assertEqual(raised.exception.code, 503)
        self.assertTrue(raised.exception.recovery_handled)

    def test_missing_backup_preserves_original_overload(self):
        self.client.models.generate_content.side_effect = [ProviderError(503), ProviderError(503), ProviderError(404)]
        with self.assertRaises(RecoveryExhausted) as raised:
            self.generate()
        self.assertEqual(raised.exception.code, 503)

    def test_timeout_can_recover(self):
        self.client.models.generate_content.side_effect = [httpx.ReadTimeout('timeout'), Mock(text='recovered')]
        self.assertEqual(self.generate().text, 'recovered')

    def test_success_does_not_repeat_generation(self):
        self.client.models.generate_content.return_value = Mock(text='answer')
        self.generate()
        self.assertEqual(self.client.models.generate_content.call_count, 1)
        self.sleep.assert_not_called()

    def test_disabled_fallback_retries_only_the_primary(self):
        self.client.models.generate_content.side_effect = [ProviderError(503), ProviderError(503), Mock(text='answer')]
        with patch.dict('os.environ', {'GEMINI_FALLBACK_MODEL': ''}):
            self.generate()
        self.assertEqual([c.kwargs['model'] for c in self.client.models.generate_content.call_args_list], ['primary'] * 3)

    def test_planner_preserves_exhaustion_marker_from_real_shared_caller(self):
        from ai_features import call_planner_ai
        self.client.models.generate_content.side_effect = ProviderError(503)
        with patch('ai_features.get_gemini_credentials', return_value=('test-key', 'primary')), \
             patch('ai_features.genai.Client', return_value=self.client):
            with self.assertRaises(HTTPException) as raised:
                call_planner_ai(system_prompt='rules', user_prompt='lesson')
        self.assertEqual(self.client.models.generate_content.call_count, 3)
        self.assertEqual(raised.exception.status_code, 503)
        self.assertTrue(raised.exception.recovery_handled)
        self.assertEqual(raised.exception.headers['Retry-After'], '15')

    def test_exhausted_recovery_is_not_repeated_by_planner_or_guide(self):
        from ai_features import call_planner_ai
        from smart_study_guide import call_ai_with_backoff
        failure = HTTPException(503, 'busy')
        failure.recovery_handled = True
        for target, wrapper in [('ai_features.call_ai', call_planner_ai), ('smart_study_guide.call_ai', call_ai_with_backoff)]:
            with self.subTest(wrapper=target), patch(target, side_effect=failure) as generate:
                with self.assertRaises(HTTPException):
                    wrapper(user_prompt='same request')
                self.assertEqual(generate.call_count, 1)

    def test_deadline_stops_additional_attempts(self):
        self.client.models.generate_content.side_effect = ProviderError(503)
        with patch('gemini_recovery.time.monotonic', side_effect=[0, 0, 76]):
            with self.assertRaises(RecoveryExhausted):
                self.generate()
        self.assertEqual(self.client.models.generate_content.call_count, 1)
