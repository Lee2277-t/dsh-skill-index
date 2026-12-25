// skill-index (dsh-skill-index) — DSH bundle plugin entrypoint.
// Core indexing, search, digest, and ledger logic live in ./lib/engine.js so both
// DSH and the universal stdio MCP server (bin/mcp-server.mjs) share the exact same engine.

import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { DEFAULT_ROOTS, createSkillEngine, queryTerms, scoreSkill, termIdf } from './lib/engine.js'

export const name = 'skill-index'
export const inject = ['tools']

export const Config = Schema.object({
  roots: Schema.array(Schema.string())
    .default(DEFAULT_ROOTS)
    .description('技能库根目录。支持 ~ 与 $ENV 变量；可以给多个。'),
  maxResults: Schema.number().default(8).description('搜索结果条数上限。'),
  refreshSeconds: Schema.number().default(300).description('索引缓存有效期（秒）；0 表示每次都重建。'),
  autoHint: Schema.boolean().default(true).description('每轮第一步自动检索一次，强命中就提示一行。'),
  autoHintMinScore: Schema.number().default(14).description('自动提示的分数门槛，调高更安静。'),
  aliases: Schema.any().description('按技能名补口语别名：{ "技能名": ["用户会怎么问"] }。'),
  followLinks: Schema.boolean()
    .default(true)
    .description('是否跟随技能库内部的目录软链/junction。关掉可以防止库里的链接指向库外。'),
})

const CONTINUATIONS = /^(继续|接着|然后呢?|好的?|嗯+|对|可以|行|ok|okay|go on|continue|yes|谢谢|多谢)[。.!！?？]*$/i

function sessionKey(exec) {
  return exec?.agent?.id ? String(exec.agent.id) : 'global'
}

function messageText(messages) {
  const parts = []
  for (const m of messages ?? []) {
    for (const block of m?.content ?? []) {
      if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    }
  }
  return parts.join(' ').trim()
}

function registerAutoHint(ctx, config, engine, hintStatus) {
  if (config?.autoHint === false) return
  const hinted = new Map()
  const pendingHints = new Map()

  const takeHint = (agentId) => {
    const key = agentId ? String(agentId) : 'unknown'
    const slot = pendingHints.get(key)
    if (!slot) return ''
    pendingHints.delete(key)
    if (Date.now() - slot.at > 2000) return ''
    return slot.text
  }

  const prompt = ctx.get?.('systemPrompt')
  if (prompt?.context) {
    prompt.context({ name: 'skill-hint', order: 90, text: (c) => takeHint(c?.agent?.id) })
    hintStatus.state = 'ok'
  } else {
    hintStatus.state = 'no-system-prompt'
    hintStatus.detail = '主机没有暴露 systemPrompt 服务'
  }

  ctx.on(
    'agent/pre-step',
    async (payload, next) => {
      const decision = await next()
      try {
        if (decision.kind === 'reject' || payload.signal?.aborted || payload.step !== 1) return decision
        const text = messageText(decision.messages)
        const hasRequest = (s) =>
          /(帮我|帮忙|麻烦|请你|您帮|需要你|能不能|可不可以)/.test(s) ||
          /(做|写|生成|建)(一个|个|份|版)/.test(s) ||
          /(如何|怎么|为什么|为何|哪里|哪儿|是不是|有没有|能否|是否|什么原因|怎么回事)/.test(s) ||
          /\S{1,6}(一下|看下|看看)/.test(s) ||
          /\b(can you|could you|would you|please|help me|i (need|want|would like)|how (do|to|can|should) i)\b/i.test(s)

        const fence = text.search(/```/)
        const head = fence < 0 ? text : text.slice(0, fence)
        const pasteLike = fence >= 0 || /\n#{1,3}\s/.test(text) || /\n\|\s*-{3,}/.test(text)
        if (pasteLike && text.length > 400 && !hasRequest(head)) return decision
        if (!hasRequest(text) && text.length > 200) return decision
        if (text.trim().length < 2 || CONTINUATIONS.test(text.trim())) return decision

        const sessionId = String(payload.agent?.id ?? '')
        const skills = engine.buildIndex(config, false)
        if (skills.length === 0) return decision
        const rawWords = text.split(/[\s,，。；;？?！!]+/).filter(Boolean)
        const words = rawWords.slice(0, 8 + Math.floor(text.length / 200))
        const terms = queryTerms(words)
        const idfMap = new Map(terms.map((tm) => [tm.text, termIdf(tm.text, skills)]))
        const best = skills
          .map((s) => ({ skill: s, score: scoreSkill(s, terms, idfMap, new Map(), text.toLowerCase()) }))
          .filter((r) => r.score > 0)
          .sort((a, b) => b.score - a.score)[0]

        const minScore = config?.autoHintMinScore ?? 14
        const need = text.length > 400 ? Math.round(minScore * 1.5) : minScore
        if (!best || best.score < need) return decision

        const seen = hinted.get(sessionId) ?? new Set()
        if (seen.has(best.skill.name)) return decision
        seen.add(best.skill.name)
        hinted.set(sessionId, seen)

        const cost = (best.skill.chars / 1.6 / 1000).toFixed(1)
        const hint = `[技能库] 可能有用的技能：${best.skill.name}（全文≈${cost}k）。要按它做就 skill_read；不适用就忽略，不必回应这句。`
        pendingHints.set(sessionId || 'unknown', { text: hint, at: Date.now() })
        hintStatus.state = 'ok'
        return decision
      } catch {
        return decision
      }
    },
    { prepend: true },
  )
}

export function apply(ctx, config = {}) {
  const hintStatus = { state: 'unknown', detail: '' }
  const engine = createSkillEngine(config, hintStatus)

  ctx.tools.register(
    defineTool({
      name: 'skill_search',
      description:
        'Search the local skill library by keyword. Hits come back one line each with a context-cost ' +
        'label; weak matches are reported by name only. Cheap — run it at every task boundary.',
      parameters: {
        query: { type: 'string', required: true, description: 'Keywords, space separated. Chinese and English both work.' },
        limit: { type: 'number', description: 'Max hits (default from config).' },
      },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args, exec) { return engine.search(args, sessionKey(exec)) },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'skill_read',
      description:
        "Read a skill by name. Default 'digest' is ~300 tokens (when-not-to-use, description, section " +
        "headings, bundled files); 'full' loads the whole SKILL.md (~4k). Read the digest first.",
      parameters: {
        name: { type: 'string', required: true, description: 'Skill name or folder name, case insensitive.' },
        mode: { type: 'string', description: "'digest' (default) or 'full'." },
      },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args, exec) { return engine.read(args, sessionKey(exec)) },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'skill_catalog',
      description: 'List every skill grouped by category with a one-line summary. Use when keywords are unknown.',
      parameters: {
        category: { type: 'string', description: 'Only show this category (case-insensitive substring). Omit for every category.' },
        refresh: { type: 'boolean', description: 'Rebuild the index before listing.' },
      },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args) { return engine.catalog(args) },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'skill_active',
      description: 'List skills loaded in this session with their context cost and age.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(_args, exec) { return engine.active(sessionKey(exec)) },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'skill_drop',
      description:
        'Mark a loaded skill as no longer applicable when the task changes. Stops it being suggested ' +
        'again; does not free context — only compaction does.',
      parameters: {
        name: { type: 'string', required: true, description: '要停用的技能名，大小写不敏感。' },
        reason: { type: 'string', description: '一句话说明为什么不再适用（用于台账）。' },
      },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args, exec) { return engine.drop(args, sessionKey(exec)) },
    }),
  )

  registerAutoHint(ctx, config, engine, hintStatus)
}
