// Zero-dependency local skill-library search & ledger engine for skill-index (dsh-skill-index).
// Shared by both the universal stdio MCP server (bin/mcp-server.mjs) and the DSH bundle (index.js).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const MAX_FILES = 3000
export const MAX_DEPTH = 5

export const DEFAULT_ROOTS = [
  '~/.skills',
  '~/.claude/skills',
  '~/.codex/skills',
  '~/.agents/skills',
  '~/.config/skills',
  './skills',
  './.agents/skills',
]

export const GLOSSARY = {
  无障碍: ['accessibility', 'a11y', 'aria'],
  键盘: ['keyboard'],
  焦点: ['focus'],
  配色: ['color', 'colour', 'palette'],
  颜色: ['color', 'colour'],
  对比度: ['contrast'],
  排版: ['typography'],
  布局: ['layout'],
  间距: ['spacing', 'rhythm'],
  文案: ['copy', 'writing'],
  动效: ['motion', 'animation'],
  图标: ['icon'],
  组件: ['component'],
  状态: ['state'],
  交互: ['interaction'],
  计划: ['plan', 'planning'],
  测试: ['test', 'testing'],
  调试: ['debug', 'debugging'],
  审查: ['review'],
  评审: ['review'],
  提交: ['commit', 'pull request'],
  分支: ['branch'],
  技术: ['technical'],
  抓取: ['crawl', 'crawling'],
  索引: ['index', 'indexing'],
  速度: ['speed', 'performance'],
  性能: ['performance'],
  安全: ['security'],
  审计: ['audit'],
  部署: ['deploy', 'deployment'],
  测试驱动: ['tdd'],
  重构: ['refactor'],
  设计: ['design'],
  组件库: ['design system'],
  视频: ['video'],
  术语: ['jargon', 'plain language'],
  合同: ['contract'],
  磁盘: ['storage', 'disk'],
  清理: ['cleanup', 'clean'],
  报告: ['report'],
  论文: ['paper'],
  翻译: ['translation', 'translate'],
  水印: ['watermark'],
  音乐: ['music'],
  歌曲: ['song'],
}

const HUB_RE = /(合集|总入口|入口|编排|分发|路由|hub|dispatcher|collection of|entry point|router)/i
const MAX_SESSIONS = 200
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function isDir(p) {
  try { return fs.statSync(p).isDirectory() } catch { return false }
}

function expand(p) {
  if (typeof p !== 'string') return ''
  let out = p.trim()
  if (!out) return ''
  if (out.startsWith('~')) out = path.join(os.homedir(), out.slice(1))
  out = out.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (m, k) => process.env[k] ?? m)
  out = out.replace(/%([A-Za-z0-9_()]+)%/g, (m, k) => process.env[k] ?? m)
  return path.resolve(out)
}

export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return { name: '', description: '', notFor: '' }
  let end = -1
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') { end = i; break }
  }
  if (end < 0) return { name: '', description: '', notFor: '' }

  let name = ''
  let description = ''
  let notFor = ''
  let i = 1
  while (i < end) {
    const line = lines[i]
    const nameMatch = /^name:\s*(.+)$/.exec(line)
    if (nameMatch) {
      name = nameMatch[1].trim().replace(/^["']|["']$/g, '')
      i++
      continue
    }
    const notForMatch = /^(?:when-not-to-use|when_not_to_use):\s*(.+)$/.exec(line)
    if (notForMatch) {
      notFor = notForMatch[1].trim().replace(/^["']|["']$/g, '')
      i++
      continue
    }
    const descMatch = /^(?:description|summary|when_to_use):\s*(.*)$/.exec(line)
    if (descMatch) {
      const first = descMatch[1].trim()
      if (first === '>' || first === '|' || first === '>-' || first === '|-') {
        const buf = []
        i++
        while (i < end && (/^\s+\S/.test(lines[i]) || lines[i].trim() === '')) {
          buf.push(lines[i].trim())
          i++
        }
        description = buf.filter(Boolean).join(' ')
      } else {
        description = first.replace(/^["']|["']$/g, '')
        i++
        while (i < end && /^\s+\S/.test(lines[i]) && !/^\s*[a-z_]+:/.test(lines[i])) {
          description += ' ' + lines[i].trim()
          i++
        }
      }
      continue
    }
    i++
  }
  return { name, description: description.replace(/\s+/g, ' ').trim(), notFor: notFor.replace(/\s+/g, ' ').trim() }
}

function stripFrontmatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text)
  return m ? text.slice(m[0].length) : text
}

function enrich(skill, text) {
  if (typeof text !== 'string') {
    try { text = fs.readFileSync(skill.path, 'utf8') } catch {
      skill.chars = skill.description.length
      skill.headings = []
      skill.refs = []
      skill.body = ''
      return
    }
  }
  skill.chars = text.length
  const cut = stripFrontmatter(text).slice(0, 8000)
  skill.body = Buffer.from(cut, 'utf8').toString('utf8').toLowerCase()
  skill.headings = [...text.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim()).slice(0, 14)

  const dir = path.dirname(skill.path)
  const refs = []
  for (const sub of ['references', 'scripts', 'assets']) {
    const full = path.join(dir, sub)
    if (!fs.existsSync(full)) continue
    let entries
    try { entries = fs.readdirSync(full, { withFileTypes: true }) } catch { continue }
    for (const e of entries.slice(0, 12)) {
      if (!e.isFile()) continue
      try {
        const st = fs.statSync(path.join(full, e.name))
        refs.push({ path: `${sub}/${e.name}`, chars: st.size })
      } catch { /* skip unreadable */ }
    }
  }
  skill.refs = refs
}

export function buildDigest(skill, maxChars = 1400) {
  const head = [`# ${skill.name}  [${skill.category}]`, `全文 ≈${(skill.chars / 1.6 / 1000).toFixed(1)}k tokens · ${skill.path}`]
  if (skill.notFor) head.push('', `不适合：${skill.notFor}`)
  if (skill.description) {
    head.push('', skill.description.length > 300 ? skill.description.slice(0, 297) + '…' : skill.description)
  }
  const tail = `要照它做，调 skill_read({ name: "${skill.name}", mode: "full" }) 读全文。`
  const refs = skill.refs ?? []
  const heads = skill.headings ?? []

  for (const refCap of [Math.min(refs.length, 8), 5, 0]) {
    for (const headCap of [heads.length, 8, 0]) {
      const parts = [...head]
      if (headCap) parts.push('', '## 结构', heads.slice(0, headCap).map((h) => `- ${h}`).join('\n'))
      if (refCap) {
        const list = refs.slice(0, refCap).map((r) => `- ${r.path}  ${(r.chars / 1024).toFixed(1)}KB`)
        if (refs.length > refCap) list.push(`- …还有 ${refs.length - refCap} 个`)
        parts.push('', '## 附带文件（按需读，不用整份载入）', list.join('\n'))
      }
      parts.push('', tail)
      const out = parts.join('\n')
      if (out.length <= maxChars) return out
    }
  }

  const slim = [`# ${skill.name}  [${skill.category}]`, `全文 ≈${(skill.chars / 1.6 / 1000).toFixed(1)}k tokens · ${skill.path}`, '']
  if (skill.notFor) slim.push(`不适合：${skill.notFor}`, '')
  slim.push(tail)
  const out = slim.join('\n')
  return out.length > maxChars ? out.slice(0, maxChars) + '\n…（digest 已截断）' : out
}

export function queryTerms(words) {
  const terms = []
  const seen = new Set()
  const push = (text, weight, gloss = false) => {
    const k = text + '|' + weight
    if (seen.has(k)) return
    seen.add(k)
    terms.push({ text, weight, gloss })
  }
  for (const raw of words) {
    const w = raw.toLowerCase()
    if (!w || w.length < 2) continue
    push(w, 1)
    if (/[\u4e00-\u9fff]/.test(w) && w.length >= 3) {
      for (let i = 0; i < w.length - 1; i++) {
        const bigram = w.slice(i, i + 2)
        if (/[\u4e00-\u9fff]{2}/.test(bigram)) push(bigram, 0.75)
      }
    }
    for (const [zh, ens] of Object.entries(GLOSSARY)) {
      if (w.includes(zh)) for (const en of ens) push(en, 0.7, true)
    }
    for (const [zh, ens] of Object.entries(GLOSSARY)) {
      if (ens.some((en) => w === en || w.split(/[^a-z0-9]+/).includes(en))) push(zh, 0.6, true)
    }
  }
  return terms
}

export function termIdf(term, skills) {
  const needle = term.toLowerCase()
  let df = 0
  for (const s of skills) {
    const hay = `${s.name} ${s.description} ${(s.headings ?? []).join(' ')}`.toLowerCase()
    if (hay.includes(needle)) df++
    if (df > 60) break
  }
  const raw = Math.log(1 + skills.length / (1 + df))
  const floor = skills.length >= 30 ? 0.25 : 1.2
  return Math.min(2.2, Math.max(floor, raw / 1.6))
}

function usageKey(skill) {
  return `${skill.name}|${skill.folder}`.toLowerCase()
}

function usageCount(usage, skill) {
  if (!usage) return 0
  const exact = usage.get(usageKey(skill))
  if (exact) return Number.isFinite(exact.count) ? exact.count : 0
  const legacy = usage.get(skill.name.toLowerCase())
  return Number.isFinite(legacy?.count) ? legacy.count : 0
}

export function scoreSkill(skill, terms, idfMap, usage, queryLower) {
  const name = skill.name.toLowerCase()
  const folder = skill.folder.toLowerCase()
  const cat = skill.category.toLowerCase()
  const desc = skill.description.toLowerCase()
  const heads = (skill.headings ?? []).join(' ').toLowerCase()
  const notFor = (skill.notFor ?? '').toLowerCase()
  const aliases = skill.aliases ?? ''
  let total = 0
  for (const { text: w, weight, gloss } of terms) {
    const nameEq = gloss ? 12 : 20
    const nameInc = gloss ? 8 : 10
    if (name === w) total += nameEq * weight
    else if (w.length > 1 && name.includes(w)) total += nameInc * weight
    if (folder.includes(w)) total += 6 * weight
    if (cat.includes(w)) total += 4 * weight
    const idf = idfMap.get(w) ?? 1.5
    if (desc.includes(w)) total += 3 * weight * idf
    if (heads.includes(w)) total += 2 * weight * idf
    if (aliases && aliases.includes(w)) total += 4 * weight * idf
    if (notFor.includes(w)) total += 1 * weight * idf
  }
  if (queryLower && name.length >= 4 && queryLower.includes(name)) total += 25
  total = Math.round(total)
  if (total === 0) return 0
  if (HUB_RE.test(desc)) total = Math.round(total * 0.85)
  const uses = usageCount(usage, skill)
  return uses > 0 ? Math.round(total * (1 + 0.12 * Math.min(uses, 10))) : total
}

function scoreBody(skill, terms, idfMap) {
  const body = skill.body
  if (!body) return 0
  let extra = 0
  let matched = 0
  let longest = 0
  let strong = false
  for (const { text: w, weight } of terms) {
    const at = body.indexOf(w)
    if (at < 0) continue
    const idf = idfMap.get(w) ?? 1.5
    extra += 3 * weight * idf
    matched++
    longest = Math.max(longest, w.length)
    if (at < 2000) strong = true
    else if (body.indexOf(w, at + w.length) >= 0) strong = true
  }
  if (matched === 0) return 0
  if (matched < 2 && !(longest >= 4 && strong)) return 0
  if (extra < 3) return 0
  return Math.round(extra)
}

function formatHit(s, sc, uses, chars) {
  const desc = s.description.length > 90 ? s.description.slice(0, 87) + '…' : s.description
  const used = uses > 0 ? ` ·用过${uses}次` : ''
  const cost = chars ? ` ·全文≈${(chars / 1.6 / 1000).toFixed(1)}k` : ''
  const fam = s.family ? ` ·族:${s.family.name}(${s.family.count})` : ''
  return `- ${s.name} [${s.category}] ${sc}${cost}${fam}${used}${desc ? ' — ' + desc : ''}`
}

function estimateTokens(text) {
  return Math.round(text.length / 1.6)
}

export function createSkillEngine(config = {}, hintStatusRef = { state: 'unknown', detail: '' }) {
  let rootStats = { configured: 0, used: 0, skipped: 0, linksSkipped: 0, defaults: false }
  let cache = { at: 0, skills: [], key: '' }
  const usagePath = config?.usagePath || process.env.SKILL_INDEX_USAGE_PATH || path.join(os.homedir(), '.skill-hub', 'usage.json')
  let usageCache = null
  let usageStamp = -1
  let usageDropped = 0
  const activeBySession = new Map()

  const rootsOf = (cfg = config) => {
    const raw = Array.isArray(cfg?.roots) ? cfg.roots : cfg?.roots == null ? DEFAULT_ROOTS : []
    const fromDefaults = cfg?.roots == null
    let expanded = raw.map(expand).filter(Boolean)
    if (fromDefaults) expanded = expanded.filter(isDir)
    const skipped = fromDefaults ? 0 : raw.length - expanded.length
    rootStats = { configured: raw.length, used: expanded.length, skipped, linksSkipped: 0, defaults: fromDefaults }
    return expanded
  }

  const emptyStateText = (roots, linkNote = '') => {
    const list = Array.isArray(roots)
      ? roots
      : String(roots ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    if (list.length) return `No skills indexed under: ${list.join(', ')}${linkNote}`
    if (rootStats.defaults) {
      return 'No skills indexed — none of the usual skill folders exist on this machine. ' +
        'Point roots at any folder that contains SKILL.md files, for example ' +
        'roots: ["~/my-skills"], then call this again.'
    }
    return 'No skills indexed. Configured roots: (none)' + linkNote
  }

  const walk = (root, depth, out, visited, base, viaLink, followLinks) => {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES) return
    if (viaLink || depth === 0) {
      let real
      try { real = fs.realpathSync(root) } catch { return }
      if (visited.has(real)) return
      visited.add(real)
    }
    let entries
    try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (out.length >= MAX_FILES) return
      if (e.name.startsWith('.') || e.name.startsWith('_') || e.name === 'node_modules') continue
      const full = path.join(root, e.name)
      let isDirEntry = e.isDirectory()
      let link = false
      if (e.isSymbolicLink()) {
        if (!followLinks) { rootStats.linksSkipped++; continue }
        try { isDirEntry = fs.statSync(full).isDirectory(); link = true } catch { continue }
      }
      if (isDirEntry) { walk(full, depth + 1, out, visited, base, link, followLinks); continue }
      if (e.name !== 'SKILL.md') continue
      let text = ''
      try { text = fs.readFileSync(full, 'utf8') } catch { continue }
      const fm = parseFrontmatter(text)
      const dir = path.dirname(full)
      const rel = path.relative(base, dir)
      const parts = rel.split(path.sep)
      out.push({
        name: fm.name || path.basename(dir),
        folder: path.basename(dir),
        category: parts.length > 1 ? parts[0] : '(uncategorized)',
        description: fm.description,
        notFor: fm.notFor,
        path: full,
        dir,
        _text: text,
      })
    }
  }

  const buildIndex = (cfg = config, force = false) => {
    const roots = rootsOf(cfg)
    const key = roots.join('|').toLowerCase() + '|' + JSON.stringify(cfg?.aliases ?? null)
    const ttl = (cfg?.refreshSeconds ?? 300) * 1000
    if (!force && cache.at > 0 && cache.key === key && Date.now() - cache.at < ttl) return cache.skills

    const all = []
    for (const root of roots) {
      if (!isDir(root)) continue
      const found = []
      walk(root, 0, found, new Set(), root, false, cfg?.followLinks !== false)
      for (const s of found) all.push(s)
    }

    const byKey = new Map()
    for (const s of all) {
      const k = `${s.name.toLowerCase()}|${s.folder.toLowerCase()}`
      const prev = byKey.get(k)
      if (!prev || s.path.length < prev.path.length) byKey.set(k, s)
    }

    const skills = [...byKey.values()]
    const aliasMap = cfg?.aliases && typeof cfg.aliases === 'object' ? cfg.aliases : {}
    for (const s of skills) {
      const list = aliasMap[s.name] ?? aliasMap[s.name.toLowerCase()]
      s.aliases = Array.isArray(list) ? list.join(' ').toLowerCase() : ''
    }
    for (const s of skills) {
      enrich(s, s._text)
      delete s._text
    }

    const famCount = new Map()
    for (const s of skills) {
      const fam = s.name.includes('-') ? s.name.split('-')[0] : ''
      if (fam) famCount.set(fam, (famCount.get(fam) ?? 0) + 1)
    }
    for (const s of skills) {
      const fam = s.name.includes('-') ? s.name.split('-')[0] : ''
      s.family = fam && (famCount.get(fam) ?? 0) >= 3 ? { name: fam, count: famCount.get(fam) } : null
    }
    cache = { at: Date.now(), skills, key }
    return cache.skills
  }

  const usageMtime = () => {
    try { return fs.statSync(usagePath).mtimeMs } catch { return 0 }
  }

  const readUsageFile = () => {
    try {
      return new Map(Object.entries(JSON.parse(fs.readFileSync(usagePath, 'utf8'))))
    } catch (e) {
      if (e && e.code !== 'ENOENT') {
        try { fs.renameSync(usagePath, `${usagePath}.bad-${Date.now()}`) } catch { /* ignore */ }
      }
      return new Map()
    }
  }

  const loadUsage = () => {
    const stamp = usageMtime()
    if (usageCache && stamp === usageStamp) return usageCache
    usageCache = readUsageFile()
    usageStamp = usageMtime()
    return usageCache
  }

  const recordUsage = async (skill) => {
    const key = usageKey(skill)
    const lock = `${usagePath}.lock`
    try { await fs.promises.mkdir(path.dirname(usagePath), { recursive: true }) } catch { usageDropped++; return }
    let fd = null
    const deadline = Date.now() + 800
    while (Date.now() < deadline) {
      try { fd = await fs.promises.open(lock, 'wx'); break } catch (e) {
        if (e.code !== 'EEXIST') { usageDropped++; return }
        try {
          const st = await fs.promises.stat(lock)
          if (Date.now() - st.mtimeMs > 5000) await fs.promises.unlink(lock)
        } catch { /* ignore */ }
        await sleep(2 + Math.random() * 6)
      }
    }
    if (fd === null) { usageDropped++; return }
    try {
      const usage = readUsageFile()
      const prev = usage.get(key) ?? { count: 0, last: null }
      const count = (Number.isFinite(prev.count) ? prev.count : 0) + 1
      usage.set(key, { count, last: new Date().toISOString() })
      usageCache = usage
      const tmp = `${usagePath}.${process.pid}.tmp`
      await fs.promises.writeFile(tmp, JSON.stringify(Object.fromEntries(usage), null, 1), 'utf8')
      let moved = false
      for (let i = 0; i < 6 && !moved; i++) {
        try { await fs.promises.rename(tmp, usagePath); moved = true } catch (e) {
          if (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES') break
          await sleep(5 + i * 15)
        }
      }
      if (!moved) {
        usageDropped++
        try { await fs.promises.unlink(tmp) } catch { /* ignore */ }
      }
      usageStamp = usageMtime()
    } catch { usageDropped++ } finally {
      try { await fd.close() } catch { /* ignore */ }
      try { await fs.promises.unlink(lock) } catch { /* ignore */ }
    }
  }

  const activeOf = (sessionId = 'global') => {
    const key = sessionId ? String(sessionId) : 'global'
    if (!activeBySession.has(key)) {
      if (activeBySession.size > MAX_SESSIONS) {
        const oldest = activeBySession.keys().next().value
        activeBySession.delete(oldest)
      }
      activeBySession.set(key, new Map())
    }
    return activeBySession.get(key)
  }

  const activeLine = (sessionId) => {
    const active = activeOf(sessionId)
    if (active.size === 0) return null
    const parts = [...active.entries()].map(([n, info]) => `${n}(${(info.tokens / 1000).toFixed(1)}k)`)
    return `已加载：${parts.join('、')} —— 若本次任务与它们无关，先调 skill_drop 停用，不要沿用它的流程。`
  }

  return {
    rootsOf,
    buildIndex,
    search(args, sessionId = 'global') {
      const words = String(args?.query ?? '').split(/\s+/).filter(Boolean)
      if (words.length === 0) return 'ERROR: query is empty.'
      const skills = buildIndex(config, false)
      if (skills.length === 0) {
        const roots = rootsOf(config).join(', ')
        const linkNote = rootStats.linksSkipped > 0 ? ` 检测到 ${rootStats.linksSkipped} 个软链目录已跳过（followLinks: false）。` : ''
        return emptyStateText(roots, linkNote)
      }
      const wantedLimit = Number(args.limit ?? config?.maxResults ?? 8)
      const limit = Math.max(1, Math.min(30, Number.isFinite(wantedLimit) ? Math.trunc(wantedLimit) : 8))
      const usage = loadUsage()
      const terms = queryTerms(words)
      const idfMap = new Map(terms.map((tm) => [tm.text, termIdf(tm.text, skills)]))
      const ranked = skills
        .map((s) => ({ skill: s, score: scoreSkill(s, terms, idfMap, usage, String(args.query ?? '').toLowerCase()) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)

      if (ranked.length > 1 && args.limit === undefined) {
        const top = ranked[0]
        const floor = Math.max(6, top.score * 0.2)
        const kept = ranked.filter((r) => r.score >= floor)
        ranked.length = 0
        ranked.push(...(kept.length ? kept : [top]))
      }

      const ledger = activeLine(sessionId)
      const prefix = ledger ? `[技能台账] ${ledger}` : null
      if (ranked.length === 0) {
        const deep = []
        for (const s of skills) {
          const sc = scoreBody(s, terms, idfMap)
          if (sc > 0) deep.push({ skill: s, score: sc })
        }
        deep.sort((a, b) => b.score - a.score)
        if (deep.length) {
          const names = deep.slice(0, limit).map((r) => `${r.skill.name}(${r.score})`).join(', ')
          return [
            prefix,
            `没有元数据强匹配。正文里出现过这些词：${names}`,
            '只是线索，不算命中——用 skill_read 看一眼 digest 再决定，别直接照做。',
          ].filter((x) => x !== null).join('\n')
        }
        return `No skill matched "${words.join(' ').slice(0, 60)}" among ${skills.length} indexed skills.\nTry fewer or different keywords, or call skill_catalog to see the categories.`
      }
      const MIN_STRONG = 6
      if (ranked[0].score < MIN_STRONG) {
        const names = ranked.slice(0, 5).map((r) => r.skill.name).join(', ')
        return [
          prefix,
          `没有强匹配（最高 ${ranked[0].score} 分，阈值 ${MIN_STRONG}）。可能相关：${names}`,
          '这些不太可能适用——直接做，或换个说法再搜。硬读一个弱匹配的技能，比不读更贵。',
        ].filter((x) => x !== null).join('\n')
      }
      const shown = words.join(' ').slice(0, 60)
      const header = `Matched ${ranked.length} of ${skills.length} indexed skills for "${shown}${words.join(' ').length > 60 ? '…' : ''}":`
      const body = ranked.map((r) => formatHit(r.skill, r.score, usageCount(usage, r.skill), r.skill.chars))
      return [prefix, header, '', ...body].filter((x) => x !== null).join('\n')
    },
    catalog(args = {}) {
      const skills = buildIndex(config, Boolean(args.refresh))
      if (skills.length === 0) return emptyStateText(rootsOf(config))
      const filter = String(args.category ?? '').toLowerCase()
      const groups = new Map()
      for (const s of skills) {
        if (filter && !s.category.toLowerCase().includes(filter)) continue
        if (!groups.has(s.category)) groups.set(s.category, [])
        groups.get(s.category).push(s)
      }
      if (groups.size === 0) return `No category matched "${args.category}".`
      const listed = [...groups.values()].reduce((n, arr) => n + arr.length, 0)
      const out = [`${listed} skills in ${groups.size} categories:`]
      for (const cat of [...groups.keys()].sort()) {
        const items = groups.get(cat).sort((a, b) => a.name.localeCompare(b.name))
        out.push('', `## ${cat} (${items.length})`)
        for (const s of items) {
          const d = s.description.length > 80 ? s.description.slice(0, 77) + '…' : s.description
          out.push(`- ${s.name}${d ? ' — ' + d : ''}`)
        }
      }
      return out.join('\n')
    },
    async read(args, sessionId = 'global') {
      const wanted = String(args?.name ?? '').trim()
      if (!wanted) return 'ERROR: name is required.'
      const skills = buildIndex(config, false)
      if (skills.length === 0) return emptyStateText(rootsOf(config))
      let raw = wanted
      let hint = ''
      const sepAt = raw.search(/[@（(]/)
      if (sepAt > 0) {
        hint = raw.slice(sepAt + 1).replace(/[）)]$/, '').trim().toLowerCase()
        raw = raw.slice(0, sepAt).trim()
      }
      const key = raw.toLowerCase()
      const sameName = skills.filter((s) => s.name.toLowerCase() === key && (!hint || s.folder.toLowerCase() === hint))
      if (sameName.length > 1) {
        const names = sameName.map((s) => `${s.name} @${s.folder}`).join(', ')
        return `"${wanted}" 匹配到多个技能：${names}。用完整名字，重名时写成 名字 @目录。`
      }
      let hit = sameName[0] ?? skills.find((s) => s.folder.toLowerCase() === key && !hint)
      if (!hit) {
        const partial = key.length < 2 ? [] : skills.filter((s) => s.name.toLowerCase().includes(key) || s.folder.toLowerCase().includes(key))
        if (partial.length > 1) {
          const seen = new Map()
          for (const s of partial) seen.set(s.name.toLowerCase(), (seen.get(s.name.toLowerCase()) ?? 0) + 1)
          const names = partial.slice(0, 8).map((s) => (seen.get(s.name.toLowerCase()) > 1 ? `${s.name} @${s.folder}` : s.name)).join(', ')
          return `"${wanted}" 匹配到多个技能：${names}。用完整名字，重名时写成 名字 @目录。`
        }
        hit = partial[0]
      }
      if (!hit) {
        return `No skill named "${wanted}" among ${skills.length} indexed skills.\nCall skill_search with keywords to find it first.`
      }
      let text
      try { text = fs.readFileSync(hit.path, 'utf8') } catch (e) { return `ERROR: cannot read ${hit.path}: ${e.message}` }
      await recordUsage(hit)
      const mode = String(args.mode ?? 'digest').trim().toLowerCase()
      if (mode !== 'full') {
        const digest = buildDigest({ ...hit, chars: text.length, text })
        activeOf(sessionId).set(hit.name, { tokens: estimateTokens(digest), at: Date.now(), category: hit.category, mode: 'digest' })
        return digest
      }
      activeOf(sessionId).set(hit.name, { tokens: estimateTokens(text), at: Date.now(), category: hit.category, mode: 'full' })
      const MAX = 40000
      const body = text.length > MAX ? text.slice(0, MAX) + `\n\n… truncated (${text.length} chars total); full text at ${hit.path}` : text
      return `# ${hit.name}\ncategory: ${hit.category}\npath: ${hit.path}\n\n${body}`
    },
    drop(args, sessionId = 'global') {
      const wanted = String(args?.name ?? '').trim()
      if (!wanted) return 'ERROR: name is required.'
      const active = activeOf(sessionId)
      const key = [...active.keys()].find((k) => k.toLowerCase() === wanted.toLowerCase())
      if (!key) {
        const list = active.size ? [...active.keys()].join(', ') : '(空)'
        return `当前会话没有加载过 "${wanted}"。已加载：${list}`
      }
      const info = active.get(key)
      active.delete(key)
      const rest = active.size ? `仍在用：${[...active.keys()].join(', ')}` : '当前会话已无活跃技能。'
      return [
        `已停用 ${key}（${(info.tokens / 1000).toFixed(1)}k tokens）。`,
        `从现在起不要再用它的流程、清单或判断标准。${args.reason ? `原因：${args.reason}` : ''}`,
        rest,
        '',
        `注意：它的正文仍在上下文里，只有压缩才会真正释放这 ${(info.tokens / 1000).toFixed(1)}k token。`,
        '这一步改变的是行为，不是上下文体积。',
      ].join('\n')
    },
    active(sessionId = 'global') {
      const hintLine =
        config?.autoHint === false
          ? '自动提示：已关闭（config.autoHint = false）'
          : hintStatusRef.state === 'ok' || hintStatusRef.state === 'manual'
            ? '自动提示：开（每轮第一步检索一次，强命中才注入一行）'
            : hintStatusRef.state === 'unknown'
              ? '自动提示：待首次触发时检测'
              : `自动提示：不可用（${hintStatusRef.detail || hintStatusRef.state}）`
      const active = activeOf(sessionId)
      rootsOf(config)
      const notices = []
      if (rootStats.skipped > 0) notices.push(`注意：${rootStats.configured} 个配置根里有 ${rootStats.skipped} 个无效（非字符串或空），已跳过。`)
      if (usageDropped > 0) notices.push(`记账有 ${usageDropped} 次因并发冲突放弃，排序权重可能略偏。`)
      const allSkills = buildIndex(config, false)
      const ledger = loadUsage()
      const touched = allSkills.filter((s) => usageCount(ledger, s) > 0).length
      const ledgerLine = allSkills.length
        ? `使用台账：${allSkills.length} 个技能里 ${touched} 个读过（${Math.round((touched / allSkills.length) * 100)}%），${allSkills.length - touched} 个从未读过。`
        : null
      if (active.size === 0) {
        return [`本会话没有加载过技能。当前任务可以直接做，或先 skill_search 看有没有适用的。`, ledgerLine, ...notices, '', hintLine]
          .filter((x) => x !== null).join('\n')
      }
      const now = Date.now()
      const rows = [...active.entries()]
        .sort((a, b) => b[1].at - a[1].at)
        .map(([n, info]) => {
          const mins = Math.round((now - info.at) / 60000)
          const when = mins < 1 ? '刚刚' : mins < 60 ? `${mins} 分钟前` : `${Math.round(mins / 60)} 小时前`
          return `  ${n}  [${info.category}]  ${(info.tokens / 1000).toFixed(1)}k tokens · ${when}`
        })
      const total = [...active.values()].reduce((s, i) => s + i.tokens, 0)
      return [
        `本会话加载了 ${active.size} 个技能，合计约 ${(total / 1000).toFixed(1)}k tokens：`,
        '',
        ...rows,
        '',
        '如果当前任务和其中某些无关，用 skill_drop 停用它们——停用会改变后续行为，但不减少上下文，',
        '真正释放要等压缩。技能里最贵的不是搜索，是「加载了却用不上还一直占着」。',
        '',
        ...notices,
        ledgerLine,
        hintLine,
      ].filter((x) => x !== null).join('\n')
    },
  }
}
