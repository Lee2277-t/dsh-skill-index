#!/usr/bin/env node
// Universal zero-dependency stdio MCP server for skill-index (dsh-skill-index).
// Configure roots via --roots <dir1,dir2> or SKILL_INDEX_ROOTS (defaults to common skill folders).
// Works across Antigravity, Claude Code, Codex, Cursor, OpenCode, Windsurf, Cline, DSH, etc.

import path from 'node:path'
import { createSkillEngine } from '../lib/engine.js'

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const SERVER_INFO = { name: 'skill-index', version: '1.7.0' }
const MAX_FRAME_BYTES = 8 * 1024 * 1024

const rootsIdx = process.argv.indexOf('--roots')
const rawRoots = (rootsIdx >= 0 && process.argv[rootsIdx + 1]) || process.env.SKILL_INDEX_ROOTS || ''
const roots = rawRoots ? rawRoots.split(path.delimiter === ';' ? /[;,]/ : /[,:]/).map((s) => s.trim()).filter(Boolean) : undefined

const engine = createSkillEngine(
  {
    ...(roots ? { roots } : {}),
    autoHint: false,
  },
  { state: 'unavailable', detail: 'MCP 模式无 systemPrompt 钩子，请直接调用 skill_search' },
)

const TOOL_LIST = [
  {
    name: 'skill_search',
    description: 'Search the local agent-skill library with CJK-aware, IDF-weighted matching and a bilingual glossary.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Space-separated keywords (Chinese and English both work).' },
        limit: { type: 'number', description: 'Max hits (1-30).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'skill_read',
    description: "Read a skill by name. Default 'digest' (~300 tokens); 'full' loads the full SKILL.md.",
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name or folder name (case insensitive; use "name @folder" if ambiguous).' },
        mode: { type: 'string', description: "'digest' (default) or 'full'." },
      },
      required: ['name'],
    },
  },
  {
    name: 'skill_catalog',
    description: 'List indexed skills grouped by category with one-line summaries.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Optional case-insensitive category filter.' },
        refresh: { type: 'boolean', description: 'Rebuild the index before listing.' },
      },
    },
  },
  {
    name: 'skill_active',
    description: 'List skills loaded in this session along with token cost and usage ledger summary.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'skill_drop',
    description: 'Mark a loaded skill as no longer applicable for the current task.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name to drop.' },
        reason: { type: 'string', description: 'Optional reason.' },
      },
      required: ['name'],
    },
  },
]

async function handle(msg) {
  if (!msg || typeof msg !== 'object') return null
  const { id, method, params } = msg
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return null
  if (method === 'initialize') {
    const pv = PROTOCOL_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0]
    return { jsonrpc: '2.0', id, result: { protocolVersion: pv, capabilities: { tools: {} }, serverInfo: SERVER_INFO } }
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOL_LIST } }
  if (method === 'tools/call') {
    const name = params?.name
    const args = params?.arguments ?? {}
    try {
      let text
      if (name === 'skill_search') text = engine.search(args, 'mcp')
      else if (name === 'skill_read') text = await engine.read(args, 'mcp')
      else if (name === 'skill_catalog') text = engine.catalog(args)
      else if (name === 'skill_active') text = engine.active('mcp')
      else if (name === 'skill_drop') text = engine.drop(args, 'mcp')
      else return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${String(name ?? '')}` } }
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: text.startsWith('ERROR:') } }
    } catch (err) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(err?.message ?? err) }], isError: true } }
    }
  }
  if (id === undefined) return null
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method ?? '')}` } }
}

function writeFrame(obj, mode) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8')
  if (mode === 'content-length') {
    process.stdout.write(`Content-Length: ${payload.length}\r\n\r\n`)
    process.stdout.write(payload)
  } else {
    process.stdout.write(payload)
    process.stdout.write('\n')
  }
}

let buf = Buffer.alloc(0)
let mode = null
let queue = Promise.resolve()
const enqueue = (raw, m) => {
  queue = queue.then(async () => {
    let msg
    try { msg = JSON.parse(raw) } catch { writeFrame({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, m); return }
    const resp = await handle(msg)
    if (resp) writeFrame(resp, m)
  }).catch(() => {})
}
function drain() {
  while (buf.length > 0) {
    if (buf.length > MAX_FRAME_BYTES) { buf = Buffer.alloc(0); return }
    if (/^Content-Length:/i.test(buf.subarray(0, Math.min(32, buf.length)).toString('ascii'))) {
      const sep = buf.indexOf('\r\n\r\n')
      const lf = sep < 0 ? buf.indexOf('\n\n') : -1
      const end = sep >= 0 ? sep : lf
      const dl = sep >= 0 ? 4 : 2
      if (end < 0) return
      const m = /Content-Length:\s*(\d+)/i.exec(buf.subarray(0, end).toString('ascii'))
      if (!m) { buf = buf.subarray(end + dl); continue }
      const len = Number(m[1])
      if (buf.length < end + dl + len) return
      const body = buf.subarray(end + dl, end + dl + len).toString('utf8')
      buf = buf.subarray(end + dl + len)
      mode = 'content-length'
      enqueue(body, mode)
      continue
    }
    const nl = buf.indexOf('\n')
    if (nl < 0) return
    const line = buf.subarray(0, nl).toString('utf8').trim()
    buf = buf.subarray(nl + 1)
    if (!line) continue
    mode = mode ?? 'ndjson'
    enqueue(line, mode)
  }
}
process.stdin.on('data', (c) => { buf = Buffer.concat([buf, c]); drain() })
process.stdin.on('end', () => { const rest = buf.toString('utf8').trim(); if (rest && !/^Content-Length:/i.test(rest)) enqueue(rest, mode ?? 'ndjson') })
