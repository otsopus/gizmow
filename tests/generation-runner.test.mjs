import test from 'node:test'
import assert from 'node:assert/strict'
import { GenerationRequestError, runGeneration } from '../src/generationRunner.ts'

function harness() {
  let time = 0
  const calls = [], saved = [], waits = [], messages = []
  const options = {
    start: 0, total: 3, nextRequestAt: { current: 0 }, stopped: () => false,
    now: () => time, wait: async (ms) => { waits.push(ms); time += ms }, random: () => 0,
    send: async (index) => { calls.push([index, time]) }, saved: index => saved.push(index),
    status: message => messages.push(message),
  }
  return { options, calls, saved, waits, messages }
}

test('10 RPM pacing survives pause/resume and never bursts fast page responses', async () => {
  const h = harness()
  h.options.total = 2
  await runGeneration(h.options)
  h.options.start = 2; h.options.total = 3
  await runGeneration(h.options)
  assert.deepEqual(h.calls, [[0, 0], [1, 6000], [2, 12000]])
  assert.deepEqual(h.saved, [0, 1, 2])
})

test('temporary quota waits honor provider delays, retry the same page, and then continue', async () => {
  const h = harness(), send = h.options.send
  let attempts = 0
  h.options.send = async index => {
    await send(index)
    if (++attempts === 1) throw new GenerationRequestError('Wait', 429, 45)
  }
  await runGeneration(h.options)
  assert.deepEqual(h.calls, [[0, 0], [0, 45000], [1, 51000], [2, 57000]])
  assert.deepEqual(h.saved, [0, 1, 2])
})

test('daily quotas, validation errors and repeated throttles stop with resumable progress', async () => {
  for (const error of [new GenerationRequestError('Daily', 429, 30, true), new GenerationRequestError('Invalid', 422)]) {
    const h = harness()
    h.options.send = async () => { throw error }
    await assert.rejects(runGeneration(h.options), error)
    assert.deepEqual(h.waits, [])
    assert.deepEqual(h.saved, [])
  }
  const h = harness()
  let attempts = 0
  h.options.send = async () => { attempts++; throw new GenerationRequestError('Busy', 429) }
  await assert.rejects(runGeneration(h.options), /Busy/)
  assert.equal(attempts, 4)
  assert.deepEqual(h.waits, [15000, 30000, 60000])
})

test('pausing during a rate-limit wait sends no further pages', async () => {
  const h = harness()
  let stopped = false
  h.options.stopped = () => stopped
  h.options.wait = async () => { stopped = true }
  await runGeneration(h.options)
  assert.equal(h.calls.length, 1)
  assert.deepEqual(h.saved, [0])
})
