import json
import unittest
from unittest.mock import patch

from ai_features import VivaTurnRequest, turn_viva_session


class ExplicitSwitchEndpointTests(unittest.TestCase):
    def test_spanish_answer_switches_despite_prior_english_only_feedback(self):
        detection = json.dumps({'language_code': 'es', 'confidence': 0.85,
                                'substantive': True, 'mixed_language': False})
        answer = json.dumps({
            'evaluation': {'model_answer': 'Un conjunto es una colección de elementos.'},
            'next_question': {'question': '¿Qué significa pertenecer a un conjunto?'},
            'language_code': 'es', 'is_finished': False,
        })
        bad_feedback = 'Keep our discussion in English for the remaining questions.'
        with patch('ai_features.call_ai', side_effect=[detection, answer]) as ai:
            result = turn_viva_session(VivaTurnRequest(
                subject_id='00000000-0000-0000-0000-000000000000',
                question_history=[{'question': 'What is a set?', 'answer': 'A collection.',
                                   'feedback': bad_feedback}],
                latest_answer='Un conjunto es una colección bien definida de elementos.',
                current_question_index=2, language_code='en',
            ))
        self.assertEqual(result['language_code'], 'es')
        self.assertTrue(result['language_switch_accepted'])
        prompt = ai.call_args.kwargs
        self.assertIn('selected response language is es', prompt['system_prompt'])
        self.assertIn('NO English-only session policy', prompt['system_prompt'])
        self.assertNotIn(bad_feedback, prompt['user_prompt'])
        self.assertIn('A collection.', prompt['user_prompt'])

    def test_spanish_command_skips_remote_detection(self):
        response = json.dumps({
            'evaluation': {'model_answer': 'Una pila sigue el principio LIFO.'},
            'next_question': {'question': '¿Cómo funciona una cola?'},
            'language_code': 'es', 'is_finished': False,
        })
        with patch('ai_features.call_ai', return_value=response) as ai:
            result = turn_viva_session(VivaTurnRequest(
                subject_id='00000000-0000-0000-0000-000000000000',
                question_history=[], latest_answer='Switch to Spanish',
                current_question_index=1, language_code='hi', mixed_language=True,
            ))
        # Only response generation uses Gemini; detection must not make a call.
        ai.assert_called_once()
        self.assertIn('selected response language is es', ai.call_args.kwargs['system_prompt'])
        self.assertEqual(result['language_code'], 'es')
        self.assertTrue(result['language_switch_accepted'])
        self.assertFalse(result['mixed_language'])


if __name__ == '__main__':
    unittest.main()
