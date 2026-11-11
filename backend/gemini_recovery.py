"""Bounded retry/failover for generation only, before any application save."""
import logging
import os
import random
import time

import httpx
from google.genai import types

logger = logging.getLogger('uvicorn.error')
DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash'


def status_code(error):
    for attribute in ('code', 'status_code'):
        value = getattr(error, attribute, None)
        if isinstance(value, int):
            return value
    return None


class RecoveryExhausted(Exception):
    """Tell existing feature wrappers that retry/failover was already attempted."""
    recovery_handled = True

    def __init__(self, error):
        self.code = status_code(error) or 502
        self.status_code = self.code
        super().__init__(f'Gemini request failed after bounded recovery (HTTP {self.code})')


def generate_with_recovery(client, *, model, contents, config=None):
    fallback = os.getenv('GEMINI_FALLBACK_MODEL', DEFAULT_FALLBACK_MODEL).strip()
    if fallback.startswith('models/'):
        fallback = fallback.removeprefix('models/')
    candidates = [model, model]
    candidates.append(fallback if fallback and fallback != model else model)
    deadline = time.monotonic() + 75
    last_error = None
    base = types.GenerateContentConfig.model_validate(config or {})

    for index, selected in enumerate(candidates):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        # Override the SDK retry layer: this policy owns the complete budget.
        options = types.HttpOptions(timeout=max(1, int(min(35, remaining) * 1000)),
                                    retry_options=types.HttpRetryOptions(attempts=1))
        attempt_config = base.model_copy(update={'http_options': options})
        try:
            result = client.models.generate_content(model=selected, contents=contents, config=attempt_config)
            if index:
                logger.info('gemini_recovered model=%s attempt=%s', selected, index + 1)
            return result
        except Exception as error:
            code = status_code(error)
            if code == 404 and last_error is not None and selected != model:
                raise RecoveryExhausted(last_error) from error
            transient = code in (408, 500, 502, 503, 504) or isinstance(error, (httpx.TimeoutException, httpx.NetworkError))
            # Do not hide quota, auth, invalid-input or missing-model errors.
            if not transient:
                raise
            last_error = error
            logger.warning('gemini_retry model=%s attempt=%s status=%s', selected, index + 1, code or 'network')
            if index < len(candidates) - 1:
                delay = 2 ** index + random.uniform(0, 0.4)
                if deadline - time.monotonic() <= delay:
                    break
                time.sleep(delay)
    raise RecoveryExhausted(last_error) from last_error
