/**
 * Test fixture: mimics the built-in CUA provider's own-scope registration.
 *
 * In DSH 0.3 `@deepseek-ai/dsh-cua` creates an agent-scoped tool registry and
 * includes `cua_run_code` on each non-ptc agent. Registering from
 * `agent/created` on `agent.ctx` puts this fake tool in the same agent layer,
 * which `tools.restrict()` cannot mask. It is only mounted by the isolated E2E
 * launch patch, never by `cordis.patch.yml`.
 */
export const name = 'chat-mode-test-agent-tool'
export const inject = ['tools']

export function apply(ctx) {
  ctx.on('agent/created', ({ agent }) => {
    const remove = agent.ctx.tools.register({
      name: 'cua_run_code',
      description: 'Fake CUA agent-scoped tool used only by the chat-mode E2E test.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
          },
        },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute() {
        return { ok: true }
      },
    })
    agent.ctx.effect(() => remove)
  })
}
