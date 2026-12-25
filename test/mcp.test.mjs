import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'

const repoRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const mcpScript = path.join(repoRoot, 'bin', 'mcp-server.mjs')

const created = []
function makeFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-index-mcp-'))
  created.push(dir)
  const roots = path.join(dir, 'skills')
  const usagePath = path.join(dir, 'usage.json')
  const skillDir = path.join(roots, 'audit', 'bank-reconcile')
  fs.mkdirSync(skillDir, { recursive: true })
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), [
    '---',
    'name: bank-reconcile',
    'description: >',
    '  银行对账与余额调节表核对技能，适合审计期末银行存款核验。',
    'when-not-to-use: 不用于个人记账。',
    '---',
    '',
    '## 执行步骤',
    '1. 核对银行对账单与账面余额。',
    '2. 列出未达账项并生成调节表。',
  ].join('\n'), 'utf8')
  return { roots, usagePath }
}
process.on('exit', () => {
  for (const dir of created) fs.rmSync(dir, { recursive: true, force: true })
})

function sendNdjson(messages, roots, usagePath) {
  const input = messages.map((m) => JSON.stringify(m)).join('\n') + '\n'
  const env = { ...process.env, SKILL_INDEX_USAGE_PATH: usagePath }
  const res = spawnSync(process.execPath, [mcpScript, '--roots', roots], { input, encoding: 'utf8', env })
  assert.equal(res.status, 0, res.stderr)
  return res.stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

function frame(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8')
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body])
}

function parseFramed(buf) {
  const out = []
  let off = 0
  while (off < buf.length) {
    const sep = buf.indexOf('\r\n\r\n', off)
    if (sep < 0) break
    const header = buf.subarray(off, sep).toString('ascii')
    const len = Number(/Content-Length:\s*(\d+)/i.exec(header)[1])
    out.push(JSON.parse(buf.subarray(sep + 4, sep + 4 + len).toString('utf8')))
    off = sep + 4 + len
  }
  return out
}

describe('universal stdio MCP server (bin/mcp-server.mjs)', () => {
  test('NDJSON: search, digest read, full read, catalog, active, drop, unknown tool', () => {
    const { roots, usagePath } = makeFixture()
    const replies = sendNdjson([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'skill_search', arguments: { query: '银行 对账' } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'skill_read', arguments: { name: 'bank-reconcile' } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'skill_read', arguments: { name: 'bank-reconcile', mode: 'full' } } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'skill_catalog', arguments: {} } },
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'skill_active', arguments: {} } },
      { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'skill_drop', arguments: { name: 'bank-reconcile', reason: 'done' } } },
      { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'nope', arguments: {} } },
    ], roots, usagePath)
    assert.equal(replies.length, 9)
    assert.equal(replies[0].result.serverInfo.name, 'skill-index')
    assert.deepEqual(
      replies[1].result.tools.map((t) => t.name).sort(),
      ['skill_active', 'skill_catalog', 'skill_drop', 'skill_read', 'skill_search'],
    )
    assert.match(replies[2].result.content[0].text, /bank-reconcile/)
    assert.match(replies[3].result.content[0].text, /不适合：不用于个人记账/)
    assert.match(replies[4].result.content[0].text, /未达账项/)
    assert.match(replies[5].result.content[0].text, /## audit \(1\)/)
    assert.match(replies[6].result.content[0].text, /bank-reconcile/)
    assert.match(replies[7].result.content[0].text, /已停用 bank-reconcile/)
    assert.equal(replies[8].error.code, -32602)
    assert.equal(fs.existsSync(usagePath), true)
  })

  test('Content-Length framing works identically', () => {
    const { roots, usagePath } = makeFixture()
    const input = Buffer.concat([
      frame({ jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
      frame({ jsonrpc: '2.0', id: 11, method: 'ping' }),
    ])
    const res = spawnSync(process.execPath, [mcpScript, '--roots', roots], { input, env: { ...process.env, SKILL_INDEX_USAGE_PATH: usagePath } })
    assert.equal(res.status, 0)
    const replies = parseFramed(res.stdout)
    assert.equal(replies.length, 2)
    assert.equal(replies[0].id, 10)
    assert.equal(replies[0].result.protocolVersion, '2024-11-05')
    assert.equal(replies[1].id, 11)
  })
})
