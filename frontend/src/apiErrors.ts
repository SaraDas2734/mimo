export class ApiError extends Error {
  status: number
  constructor(status: number, detail: unknown, fallback: string) {
    // FastAPI validation errors are arrays. Never display serialized code to students.
    super(typeof detail === 'string' ? detail : Array.isArray(detail)
      ? 'Some entries are invalid. Check your selections and try again.' : fallback)
    this.status = status
  }
}

export function explainApiError(error: unknown, fallbackTitle: string) {
  const rawMessage = error instanceof Error ? error.message : ''
  const message = rawMessage && !rawMessage.includes('[object Object]') ? rawMessage : 'Please try again. If this continues, check that the backend is running.'
  if ((error instanceof ApiError && error.status === 429) || /quota exceeded|rate limit/i.test(message)) return {
    title: 'AI usage limit reached', tone: 'warning' as const,
    message: 'Gemini has reached a request or usage limit. Wait before trying again, or check your Gemini quota. Your current entries have been kept.',
  }
  if ((error instanceof ApiError && error.status === 503 && /overload|busy|high demand|unavailable/i.test(message)) || /temporarily overloaded/i.test(message)) return {
    title: 'Gemini is busy right now', tone: 'warning' as const,
    message: 'Gemini could not handle this request right now. Your current entries have been kept. Wait a little, then try again.',
  }
  if (error instanceof TypeError && /fetch|network/i.test(message)) return {
    title: 'Could not reach mimo', tone: 'error' as const,
    message: 'Check your connection and make sure the mimo backend is running, then try again.',
  }
  return { title: fallbackTitle, message, tone: 'error' as const }
}
