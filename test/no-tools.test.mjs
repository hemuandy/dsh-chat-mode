import assert from 'node:assert/strict'
import test from 'node:test'
import ChatModeNoTools, { ChatModeToolRoot, isBillionContext } from '../lib/no-tools.js'
import { setBillionTools } from '../lib/settings-store.js'

function makeCtx(globalNames, agentNames = []) {
  let roots = 0
  let currentRoot
  let currentGlobal = [...globalNames]
  let currentAgent = [...agentNames]
  const cleanups = []
  const events = []

  const ctx = {
    tools: {
      setRoot(root) {
        roots += 1
        currentRoot = root
        const removeInclusion = root.include({
          get: (name) => {
            const names = [...currentGlobal, ...currentAgent]
            return names.includes(name) ? { name } : undefined
          },
          getAll: () => [...currentGlobal, ...currentAgent].map((name) => ({ name })),
        })
        return () => {
          removeInclusion()
          if (currentRoot === root) currentRoot = undefined
        }
      },
    },
    emit: (event) => events.push(event),
    effect: (factory) => {
      cleanups.push(factory())
    },
  }

  return {
    ctx,
    events,
    root: () => currentRoot,
    roots: () => roots,
    setGlobalNames: (next) => { currentGlobal = [...next] },
    setAgentNames: (next) => { currentAgent = [...next] },
    cleanup: () => {
      for (const dispose of cleanups.reverse()) dispose?.()
      cleanups.length = 0
    },
  }
}

const namesOf = (root, scope) => root.getAll(scope).map((tool) => tool.name)

test('isBillionContext recognizes only billion-context tool names', () => {
  for (const name of ['acp_status', 'acp_cache', 'acp_read_original_image', 'compress', 'decompress', 'search_context']) {
    assert.equal(isBillionContext(name), true, name)
  }
  for (const name of ['read', 'write', 'cua_run_code', 'run_code', 'web_search', 'acp', 'compress2']) {
    assert.equal(isBillionContext(name), false, name)
  }
})

test('off by default: the preset root hides every global and agent-scoped tool', (t) => {
  setBillionTools(false)
  const fake = makeCtx(
    ['acp_status', 'compress', 'read', 'write', 'bash'],
    ['cua_run_code', 'workflow'],
  )
  t.after(fake.cleanup)

  new ChatModeNoTools(fake.ctx)

  assert.equal(fake.roots(), 1)
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), [])
  assert.equal(fake.root().get('cua_run_code', 'chat-agent'), undefined)
  assert.equal(fake.root().get('acp_status', 'chat-agent'), undefined)
})

test('on: allows only billion-context tools and still hides CUA agent-scoped tools', (t) => {
  setBillionTools(true)
  const fake = makeCtx(
    ['acp_status', 'acp_cache', 'compress', 'decompress', 'search_context', 'read', 'bash'],
    ['cua_run_code', 'workflow'],
  )
  t.after(fake.cleanup)
  t.after(() => setBillionTools(false))

  new ChatModeNoTools(fake.ctx)

  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), [
    'acp_status', 'acp_cache', 'compress', 'decompress', 'search_context',
  ])
  assert.equal(fake.root().get('cua_run_code', 'chat-agent'), undefined)
  assert.equal(fake.root().get('workflow', 'chat-agent'), undefined)
  assert.equal(fake.root().get('read', 'chat-agent'), undefined)
  assert.equal(fake.root().get('acp_status', 'chat-agent')?.name, 'acp_status')
})

test('toggling the preference updates the same root live without re-selecting it', (t) => {
  setBillionTools(false)
  const fake = makeCtx(['acp_status', 'compress', 'read'], ['cua_run_code'])
  t.after(fake.cleanup)
  t.after(() => setBillionTools(false))

  new ChatModeNoTools(fake.ctx)
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), [])

  setBillionTools(true)
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), ['acp_status', 'compress'])
  assert.equal(fake.root().get('cua_run_code', 'chat-agent'), undefined)
  assert.equal(fake.roots(), 1)
  assert.equal(fake.events.length, 1)

  setBillionTools(false)
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), [])
  assert.equal(fake.roots(), 1)
  assert.equal(fake.events.length, 2)
  assert.equal(fake.events.every((event) => event === 'tools/change'), true)
})

test('late global and agent-scoped registrations are filtered by default', (t) => {
  setBillionTools(false)
  const fake = makeCtx(['read'], [])
  t.after(fake.cleanup)

  new ChatModeNoTools(fake.ctx)
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), [])

  fake.setGlobalNames(['read', 'bash'])
  fake.setAgentNames(['cua_run_code'])
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), [])
  assert.equal(fake.roots(), 1)
})

test('with billion-context on, late agent-scoped tools stay hidden and billion tools appear', (t) => {
  setBillionTools(true)
  const fake = makeCtx(['compress'], [])
  t.after(fake.cleanup)
  t.after(() => setBillionTools(false))

  new ChatModeNoTools(fake.ctx)
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), ['compress'])

  fake.setGlobalNames(['compress', 'read'])
  fake.setAgentNames(['cua_run_code'])
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), ['compress'])

  fake.setGlobalNames(['compress', 'acp_status', 'bash'])
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), ['compress', 'acp_status'])
})

test('an enabled preference still hides everything when billion-context is absent', (t) => {
  setBillionTools(true)
  const fake = makeCtx(['read', 'write'], ['cua_run_code'])
  t.after(fake.cleanup)
  t.after(() => setBillionTools(false))

  new ChatModeNoTools(fake.ctx)
  assert.deepEqual(namesOf(fake.root(), 'chat-agent'), [])
})

test('the root only exposes its filtered view even if it is inspected directly', () => {
  setBillionTools(false)
  const root = new ChatModeToolRoot()
  const remove = root.include({
    get: (name) => ({ name }),
    getAll: () => [{ name: 'cua_run_code' }, { name: 'acp_status' }],
  })
  assert.deepEqual(root.getAll('agent'), [])
  assert.equal(root.get('cua_run_code', 'agent'), undefined)
  remove()
  assert.deepEqual(root.getAll('agent'), [])
})
