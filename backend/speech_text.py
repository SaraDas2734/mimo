"""Remove math markup from speech without changing the displayed answer."""

import re


def _math_text(expression: str, language: str = 'en') -> str:
    # Keep symbols language-neutral so the selected speech language can read them.
    symbols = {
        'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'Delta': 'Δ',
        'epsilon': 'ε', 'theta': 'θ', 'lambda': 'λ', 'mu': 'μ', 'pi': 'π',
        'sigma': 'σ', 'Sigma': 'Σ', 'omega': 'ω', 'Omega': 'Ω',
        'times': '×', 'cdot': '·', 'div': '÷', 'pm': '±', 'infty': '∞',
        'leq': '≤', 'geq': '≥', 'neq': '≠', 'in': '∈', 'notin': '∉',
        'cup': '∪', 'cap': '∩', 'emptyset': '∅', 'rightarrow': '→',
        'to': '→', 'subseteq': '⊆',
    }
    expression = re.sub(r'\\(?:left|right)\b', '', expression)
    expression = re.sub(r'\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}', r'\1', expression)
    expression = re.sub(r'\\([A-Za-z]+)\b', lambda match: symbols.get(match[1], match[0]), expression)
    expression = re.sub(r'\\[,;! ]', ' ', expression)
    # A bare lowercase "a" is commonly read as an article or "aa" by TTS.
    # Spell its letter name phonetically only inside math expressions.
    letter_a = {'en': 'ay', 'hi': 'ए', 'bn': 'এ'}.get(language, 'a')
    expression = re.sub(r'(?<![\w\\])a(?!\w)', letter_a, expression)
    return expression.strip()


def speech_text(text: str, language: str = 'en') -> str:
    # Convert only paired math delimiters; ordinary prices and escaped dollars survive.
    patterns = [
        r'(?<!\\)\$\$([\s\S]*?)(?<!\\)\$\$',
        r'\\\[([\s\S]*?)\\\]',
        r'\\\(([\s\S]*?)\\\)',
        r'(?<![\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)(?<!\\)\$(?!\$)',
    ]
    for pattern in patterns:
        text = re.sub(pattern, lambda match: _math_text(match[1], language), text)
    return text.replace(r'\$', '$')


def viva_speech_text(data: dict) -> str:
    """Assemble separate spoken fields so the model answer cannot become a greeting."""
    evaluation = data.get('evaluation') or {}
    question = data.get('next_question') or {}

    def spoken(value, fallback):
        return value.strip() if isinstance(value, str) and value.strip() else fallback

    answer = spoken(data.get('speech_model_answer'), evaluation.get('model_answer', ''))
    next_question = '' if data.get('is_finished') else spoken(
        data.get('speech_next_question'), question.get('question', '')
    )
    return '\n\n'.join(part for part in [answer, next_question] if part)
