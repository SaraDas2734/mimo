import unittest
from unittest.mock import patch
from fastapi import HTTPException
from ai_features import call_planner_ai


class PlannerRetryTests(unittest.TestCase):
    def test_overload_recovers(self):
        with patch('ai_features.call_ai', side_effect=[HTTPException(503, 'Gemini is temporarily overloaded.'), '{"days": []}']) as ai, patch('ai_features.time.sleep') as sleep:
            self.assertEqual(call_planner_ai(user_prompt='test'), '{"days": []}')
            self.assertEqual(ai.call_count, 2)
            sleep.assert_called_once_with(2)

    def test_persistent_overload_is_bounded_and_preserves_reason(self):
        with patch('ai_features.call_ai', side_effect=HTTPException(503, 'Gemini is temporarily overloaded.')) as ai, patch('ai_features.time.sleep'):
            with self.assertRaises(HTTPException) as raised:
                call_planner_ai(user_prompt='test')
            self.assertEqual(ai.call_count, 3)
            self.assertEqual(raised.exception.status_code, 503)
            self.assertEqual(raised.exception.headers['Retry-After'], '30')
            self.assertIn('overloaded', raised.exception.detail)

    def test_quota_and_configuration_are_not_retried(self):
        for status, detail in [(429, 'Quota exceeded'), (401, 'Invalid key'), (503, 'Gemini API key is not configured.')]:
            with self.subTest(status=status), patch('ai_features.call_ai', side_effect=HTTPException(status, detail)) as ai, patch('ai_features.time.sleep') as sleep:
                with self.assertRaises(HTTPException) as raised:
                    call_planner_ai(user_prompt='test')
                self.assertEqual(raised.exception.status_code, status)
                self.assertEqual(ai.call_count, 1)
                sleep.assert_not_called()


if __name__ == '__main__':
    unittest.main()
