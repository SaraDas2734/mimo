import unittest
from unittest.mock import patch

from speech_text import speech_text, viva_speech_text
from voice_routing import voice_options


class SpeechTextTests(unittest.TestCase):
    def test_spoken_answer_and_question_are_both_included(self):
        data = {'evaluation': {'model_answer': 'Displayed answer'},
                'speech_model_answer': 'बोला गया पूरा उत्तर।',
                'speech_next_question': 'अगला प्रश्न?',
                'next_question': {'question': 'Displayed question'}}
        self.assertEqual(viva_speech_text(data), 'बोला गया पूरा उत्तर।\n\nअगला प्रश्न?')
        data['is_finished'] = True
        self.assertEqual(viva_speech_text(data), 'बोला गया पूरा उत्तर।')

    def test_missing_spoken_fields_fall_back_to_full_displayed_content(self):
        self.assertEqual(viva_speech_text({
            'evaluation': {'model_answer': 'Full explanation'},
            'next_question': {'question': 'Next question?'},
            'speech_model_answer': ' ', 'speech_next_question': None,
        }), 'Full explanation\n\nNext question?')

    def test_inline_math(self):
        self.assertEqual(speech_text('Let $a$ and $b$ be values: $a+b=c$.'),
                         'Let ay and b be values: ay+b=c.')

    def test_display_and_latex_delimiters(self):
        self.assertEqual(speech_text(r'$$a+b=c$$ then \(x\) and \[y=z\]'),
                         'ay+b=c then x and y=z')

    def test_symbols_and_formatting_commands(self):
        self.assertEqual(speech_text(r'$\Sigma \cup \emptyset$ and $\mathrm{LIFO}$'),
                         'Σ ∪ ∅ and LIFO')

    def test_prices_are_preserved(self):
        self.assertEqual(speech_text(r'Costs $5 and $10, or \$20.'),
                         'Costs $5 and $10, or $20.')

    def test_multilingual_prose_is_preserved(self):
        self.assertEqual(speech_text('मान लो $a$ है। ধরি $b$।'), 'मान लो ay है। ধরি b।')

    def test_outbound_payload_is_cleaned_and_voice_stays_same(self):
        original = 'Explain $a$.'
        with patch.dict('os.environ', {'ELEVENLABS_VOICE_ID': 'mimo'}):
            voice, payload = voice_options(original, 'en')
        self.assertEqual(voice, 'mimo')
        self.assertEqual(payload['text'], 'Explain ay.')
        self.assertEqual(original, 'Explain $a$.')

    def test_letter_name_does_not_change_articles_or_longer_names(self):
        self.assertEqual(speech_text('Use a stack and $a$, $alpha$, $a_1$.'),
                         'Use a stack and ay, alpha, a_1.')

    def test_math_letter_pronunciation_follows_selected_language(self):
        for code, expected in [('en', 'ay'), ('hi', 'ए'), ('bn', 'এ'), ('fr', 'a')]:
            with self.subTest(code=code):
                self.assertEqual(speech_text('$a$', code), expected)

    def test_language_pronunciation_keeps_voice_and_provider_settings(self):
        with patch.dict('os.environ', {'ELEVENLABS_VOICE_ID': 'mimo'}, clear=True):
            for code, mixed, text, expected in [
                ('hi', False, 'मान लो $a$ है', 'मान लो ए है'),
                ('bn', False, 'ধরি $a$', 'ধরি এ'),
                ('hi', True, 'मान लो $a$ is a variable', 'मान लो ए is a variable'),
            ]:
                voice, payload = voice_options(text, code, mixed)
                self.assertEqual(voice, 'mimo')
                self.assertEqual(payload['text'], expected)
                self.assertEqual(payload['model_id'], 'eleven_v3')
                self.assertNotIn('voice_settings', payload)
                self.assertEqual(payload.get('language_code'), None if mixed else code)


if __name__ == '__main__':
    unittest.main()
