import assert from 'node:assert/strict'
import test from 'node:test'
import ChatModeNoTools from '../lib/no-tools.js'
import { setBillionTools } from '../lib/settings-store.js'

function makeCtx(names) {
  const calls = []
  const active = new Set()
  const listeners = new Map()
  let cleanup
  let currentNames = [...names]

  const ctx = {
    tools: {
      getAll: () => currentNames.map((name) => ({ name })),
      restrict: (filter) => {
        calls.push(filter)
        active.add(JSON.stringify(filter))
        // Real restrict() emits tools/change; reproduce the synchronous echo.
        listeners.get('tools/change')?.()
        return () => {
          active.delete(JSON.stringify(filter))
          listeners.get('tools/change')?.()
        }
      },
    },
    on: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
    effect: (factory) => {
      cleanup = factory()
      return () => cleanup?.()
    },
  }

  return {
    ctx,
    calls,
    active,
    listeners,
    setNames: (next) => { currentNames = [...next] },
    cleanup: () => cleanup?.(),
  }
}

test('off by default: uses an empty allowlist to hide every tool', (t) => {
  setBillionTools(false)
  const { ctx, calls, cleanup } = makeCtx([
    'acp_status',
    'acp_cache',
    'acp_read_original_image',
    'compress',
    'decompress',
    'search_context',
    'read',
    'write',
    'bash',
    'web_search',
  ])
  t.after(cleanup)

  new ChatModeNoTools(ctx)

  assert.deepEqual(calls, [{ allow: [] }])
})

test('on: allows only the billion-context tools that are present', (t) => {
  setBillionTools(true)
  const { ctx, calls, active, cleanup } = makeCtx([
    'acp_status',
    'compress',
    'read',
    'write',
    'bash',
    'web_search',
  ])
  t.after(cleanup)

  new ChatModeNoTools(ctx)

  assert.deepEqual(calls, [{ allow: ['acp_status', 'compress'] }])
  assert.equal(active.size, 1)
})

test('toggling lifts the old mask and applies the new one live', (t) => {
  setBillionTools(false)
  const { ctx, calls, active, cleanup } = makeCtx([
    'acp_status',
    'compress',
    'read',
    'write',
  ])
  t.after(cleanup)
  t.after(() => setBillionTools(false))

  new ChatModeNoTools(ctx)
  assert.deepEqual(calls.at(-1), { allow: [] })
  assert.equal(active.size, 1)

  setBillionTools(true)
  assert.deepEqual(calls.at(-1), { allow: ['acp_status', 'compress'] })
  assert.equal(active.size, 1, 'the old restriction is lifted, not stacked')

  setBillionTools(false)
  assert.deepEqual(calls.at(-1), { allow: [] })
  assert.equal(active.size, 1)
})

test('the empty allowlist keeps hiding late registrations without reapplying', (t) => {
  setBillionTools(false)
  const { ctx, calls, listeners, setNames, cleanup } = makeCtx(['read'])
  t.after(cleanup)

  new ChatModeNoTools(ctx)
  assert.deepEqual(calls, [{ allow: [] }])

  setNames(['read', 'bash'])
  listeners.get('tools/change')()
  assert.deepEqual(calls, [{ allow: [] }], 'an empty allowlist already hides every future tool')
})

test('updates the allowlist when a billion-context tool registers late', (t) => {
  setBillionTools(true)
  const { ctx, calls, listeners, setNames, active, cleanup } = makeCtx(['compress', 'read'])
  t.after(cleanup)
  t.after(() => setBillionTools(false))

  new ChatModeNoTools(ctx)
  assert.deepEqual(calls.at(-1), { allow: ['compress'] })

  setNames(['compress', 'acp_status', 'bash'])
  listeners.get('tools/change')()
  assert.deepEqual(calls.at(-1), { allow: ['acp_status', 'compress'] })
  assert.equal(active.size, 1)
})

test('still registers the empty allowlist when there are no global tools', (t) => {
  setBillionTools(false)
  const { ctx, calls, cleanup } = makeCtx([])
  t.after(cleanup)

  new ChatModeNoTools(ctx)

  assert.deepEqual(calls, [{ allow: [] }])
})

test('an enabled preference still hides everything when billion-context is absent', (t) => {
  setBillionTools(true)
  const { ctx, calls, cleanup } = makeCtx(['read', 'write'])
  t.after(cleanup)
  t.after(() => setBillionTools(false))

  new ChatModeNoTools(ctx)

  assert.deepEqual(calls, [{ allow: [] }])
})
