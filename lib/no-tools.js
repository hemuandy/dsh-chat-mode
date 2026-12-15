import { getBillionTools, onChatModeChange } from './settings-store.js'

/**
 * Chat-mode tool filter.
 *
 * The chat preset mounts no tool plugins of its own, but host-level plugins
 * (shell, file access, IM, Blender, …) register their tools globally and would
 * otherwise leak into every agent. This plugin runs inside the preset scope and
 * allowlists only the billion-context tools that are actually present. An empty
 * allowlist hides every inherited tool. Because an allowlist admits only names
 * it contains, tools registered later are hidden by default too.
 *
 * `restrict()` returns the exact disposer for the layer it added, so a
 * preference change can lift the previous mask and apply a fresh one without
 * restarting the preset.
 */

const ALLOWED_EXACT = new Set(['compress', 'decompress', 'search_context'])

/** Names published by billion-context; absent installations simply never match. */
function isBillionContext(name) {
  return name.startsWith('acp_') || ALLOWED_EXACT.has(name)
}

export default class ChatModeNoTools {
  static inject = ['tools']

  constructor(ctx) {
    this.ctx = ctx
    this.lift = undefined
    this.activeKey = undefined
    this.applying = false
    this.disposed = false
    this.sync = this.sync.bind(this)

    this.sync()
    ctx.on('tools/change', this.sync)

    const off = onChatModeChange(this.sync)
    ctx.effect(() => () => {
      this.disposed = true
      off()
      this.lift?.()
      this.lift = undefined
      this.activeKey = undefined
    })
  }

  sync() {
    // Both restrict() and its disposer emit `tools/change`; this guard keeps
    // that echo from re-entering the mask update. Teardown also lifts the
    // restriction, so ignore the event if the layer is already gone.
    if (this.disposed || this.applying) return
    this.applying = true

    try {
      const keepBillion = getBillionTools()
      // The non-PTC view lists every inherited tool. Reading the unscoped view
      // keeps the allowlist stable before and after our own restriction exists;
      // DSH 0.3 removed schemas(), and restrict() only accepts tool names for an
      // allowlist (not the reserved PTC program entry `run_code`).
      const names = this.ctx.tools.getAll().map((tool) => tool.name)
      const allow = keepBillion
        ? names.filter(isBillionContext).sort()
        : []
      const activeKey = JSON.stringify(allow)
      if (activeKey === this.activeKey) return

      // Rebuild from scratch: restrictions intersect, so the old layer must be
      // lifted before a broader allowlist can take effect.
      this.lift?.()
      this.lift = undefined
      this.activeKey = undefined
      this.lift = this.ctx.tools.restrict({ allow })
      this.activeKey = activeKey
    } finally {
      this.applying = false
    }
  }
}
