import { getBillionTools, onChatModeChange } from './settings-store.js'

/**
 * Chat-mode tool filter.
 *
 * The chat preset mounts no tool plugins of its own, but host-level plugins
 * (shell, file access, IM, Blender, …) and agent-scoped providers such as the
 * built-in CUA MCP server would otherwise add tools to every agent. A scoped
 * `tools.restrict()` cannot hide those agent-owned tools: in DSH 0.3 it masks
 * inherited tools only, while CUA publishes `cua_run_code` as an own-scope
 * inclusion on the agent.
 *
 * This preset therefore installs its own native tool root. The root receives
 * every registration the agent can see (including agent-scoped ones) and
 * offers only the billion-context allowlist. An empty allowlist offers no
 * tools at all. Because the root reads the preference on every lookup, toggling
 * the setting takes effect without rebuilding the preset.
 */

const ALLOWED_EXACT = new Set(['compress', 'decompress', 'search_context'])

/** Names published by billion-context; absent installations simply never match. */
export function isBillionContext(name) {
  return name.startsWith('acp_') || ALLOWED_EXACT.has(name)
}

/**
 * Minimal ToolRegistry used as a preset-scoped root.
 *
 * ToolsService calls `include(registrations)` once; `registrations` is its
 * scope-resolved view, so delegating to it preserves the normal shadowing and
 * conflict rules. The wrapper only narrows `get`/`getAll` by the live
 * billion-context preference. No DSH runtime package needs to be imported.
 */
export class ChatModeToolRoot {
  constructor() {
    this.source = undefined
    this.own = new Map()
  }

  include(source) {
    this.source = source
    return () => {
      if (this.source === source) this.source = undefined
    }
  }

  register(tool) {
    this.own.set(tool.name, tool)
    return () => {
      if (this.own.get(tool.name) === tool) this.own.delete(tool.name)
    }
  }

  isAllowed(name) {
    return getBillionTools() && isBillionContext(name)
  }

  get(name, scope) {
    if (!this.isAllowed(name)) return undefined
    return this.own.get(name) ?? this.source?.get(name, scope)
  }

  getAll(scope) {
    const tools = [...(this.source?.getAll(scope) ?? []), ...this.own.values()]
    return tools.filter((tool) => this.isAllowed(tool.name))
  }
}

export default class ChatModeNoTools {
  static inject = ['tools']

  constructor(ctx) {
    this.ctx = ctx
    this.root = new ChatModeToolRoot()

    // setRoot() installs the root for this preset and every agent parented to
    // it. It must run once per preset mount; the returned disposer is owned by
    // the preset effect so unloading the preset removes the root selection.
    ctx.effect(() => ctx.tools.setRoot(this.root))

    // A settings change does not alter the registrations themselves, but
    // emitting the normal change event makes subscribers (including the client
    // tool catalog) refresh immediately rather than on the next model step.
    const off = onChatModeChange(() => ctx.emit('tools/change'))
    ctx.effect(() => off)
  }
}
