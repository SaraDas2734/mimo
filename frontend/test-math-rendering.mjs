import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'

const text = 'ε Σ δ ∅ → ≤ ≥ ∈ x² q₀\n\n$\\frac{x^2}{2} \\leq 1$\n\n$$\n\\sum_{i=1}^{n} i\n$$'
const html = renderToStaticMarkup(React.createElement(ReactMarkdown, {
  remarkPlugins: [remarkGfm, remarkMath],
  rehypePlugins: [[rehypeKatex, { strict: 'warn', throwOnError: false }]],
}, text))
assert.match(html, /class="katex"/)
assert.match(html, /katex-display/)
assert.doesNotMatch(html, /katex-error|�/)
assert.ok(html.includes('ε Σ δ ∅ → ≤ ≥ ∈ x² q₀'))
console.log('PYQ inline math, display math and Unicode rendering passed.')
