import assert from 'node:assert/strict'
import { ApiError, explainApiError } from './src/apiErrors.ts'

const busy = explainApiError(new ApiError(503, 'Gemini is temporarily overloaded.', 'Failed'), 'Schedule failed')
assert.equal(busy.title, 'Gemini is busy right now')
assert.equal(busy.tone, 'warning')
assert.ok(busy.message.includes('entries have been kept'))
assert.equal(explainApiError(new ApiError(429, 'Quota exceeded', 'Failed'), 'Failed').title, 'AI usage limit reached')
assert.equal(explainApiError(new ApiError(503, 'Gemini API key is not configured.', 'Failed'), 'Configuration problem').title, 'Configuration problem')
assert.equal(explainApiError(new TypeError('Failed to fetch'), 'Failed').title, 'Could not reach mimo')
const validation = new ApiError(422, [{ loc: ['body', 'hours'], msg: 'Invalid' }], 'Invalid entries')
assert.ok(!validation.message.includes('[object Object]'))
assert.ok(!validation.message.includes('loc'))
console.log('Popup messages distinguish overload, quota, configuration, network, and validation failures.')
