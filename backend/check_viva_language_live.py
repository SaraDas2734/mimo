"""Manual live Gemini smoke check; no ElevenLabs calls or saved viva attempts."""

import logging

from ai_features import VivaTurnRequest, turn_viva_session


def main():
    logging.basicConfig(level=logging.INFO)
    history = []
    language, mixed = 'en', False
    cases = [
        ('A stack removes the most recently inserted item first.', 'en', None),
        ('स्टैक में सबसे आखिर में डाला गया तत्व सबसे पहले निकलता है।', 'hi', ('\u0900', '\u097f')),
        ('স্ট্যাকে সবার শেষে ঢোকানো উপাদানটি সবার আগে বের হয়।', 'bn', ('\u0980', '\u09ff')),
        ('A queue removes the earliest inserted item first.', 'en', None),
    ]
    for index, (answer, expected, script) in enumerate(cases, 1):
        result = turn_viva_session(VivaTurnRequest(
            subject_id='00000000-0000-0000-0000-000000000000',
            question_history=history, latest_answer=answer,
            current_question_index=index, total_questions=10,
            language_code=language, mixed_language=mixed,
        ))
        language, mixed = result['language_code'], result['mixed_language']
        evaluation = result['evaluation']
        spoken = result.get('speech_text')
        assert isinstance(spoken, str) and spoken.strip(), 'Missing pronunciation text'
        assert '$' not in spoken and '\\(' not in spoken, 'Raw LaTeX in pronunciation text'
        print({'turn': index, 'expected': expected, 'selected': language,
               'confidence': result['language_confidence'],
               'model_answer': evaluation['model_answer'], 'speech_text': spoken}, flush=True)
        assert language == expected, (language, expected)
        if script:
            assert any(script[0] <= char <= script[1] for char in spoken), 'Speech language'
            for key in ['feedback', 'model_answer']:
                assert not any(script[0] <= char <= script[1] for char in evaluation[key]), key
            assert not any(script[0] <= char <= script[1] for char in result['next_question']['question'])
        history.append({'question': 'Explain stacks and queues.', 'answer': answer,
                        'feedback': evaluation['feedback']})
    print('LIVE English -> Hindi -> Bengali -> English checks passed', flush=True)


if __name__ == '__main__':
    main()
