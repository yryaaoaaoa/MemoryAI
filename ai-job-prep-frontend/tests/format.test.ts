import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatBytes, formatDuration } from '../src/utils/format'

test('formats byte counts with the expected unit and precision', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(1023), '1023 B')
  assert.equal(formatBytes(1024), '1.0 KB')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(1024 ** 2), '1.0 MB')
  assert.equal(formatBytes(1024 ** 3), '1.00 GB')
})

test('formats a duration with optional minute padding', () => {
  assert.equal(formatDuration(0), '0:00')
  assert.equal(formatDuration(59, true), '00:59')
  assert.equal(formatDuration(65), '1:05')
  assert.equal(formatDuration(65, true), '01:05')
  assert.equal(formatDuration(3600, true), '60:00')
})
