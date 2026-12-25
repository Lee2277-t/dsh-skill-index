# skill-index

[![CI](https://github.com/Lee2277-t/skill-index/actions/workflows/ci.yml/badge.svg)](https://github.com/Lee2277-t/skill-index/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> 原名 `dsh-skill-index`（npm 包名 `dsh-skill-index` 保持兼容，旧 GitHub 地址自动 301 跳转）。现已抽离零依赖核心引擎 `lib/engine.js`，内置全宿主通用 stdio MCP 服务（`bin/mcp-server.mjs` + `server.json`）。

**English:** [full English README](README.en.md) · **中文:** 本页 · [Releases](https://github.com/Lee2277-t/skill-index/releases)

## 全宿主 MCP 接入（Antigravity / Claude Code / Codex / Cursor / OpenCode / DSH）

```json
{
  "mcpServers": {
    "skill-index": {
      "command": "node",
      "args": ["/path/to/skill-index/bin/mcp-server.mjs", "--roots", "/path/to/skills"]
    }
  }
}
```

也支持环境变量 `SKILL_INDEX_ROOTS`（多个目录用 `;` / `,` 分隔）。兼容 NDJSON 与 `Content-Length` 双帧格式，暴露 `skill_search`、`skill_read`、`skill_catalog`、`skill_active`、`skill_drop`；DSH 用户仍可安装原插件并在首轮享受自动提示。

## 这是什么

Wire a local agent-skill library into DSH: keyword search with CJK-aware scoring, two-level loading (a digest or the full text), a one-line hint at the start of each turn, and a per-session ledger of what was read. The five tool schemas cost about 420 tokens per turn in total.

把本机技能库接成 DSH 工具：检索、按需读、记台账。

**解决的问题**：技能多了以后只有两条路——要么把所有描述塞进系统提示（173 个技能的 description 合计约 2.6 万 tokens，每轮都付），要么全靠模型自己想起来去翻文件（经常想不起来）。这个插件给第三条：**按需检索 + 两级加载 + 每轮自动提示**。

## 适合谁

- 技能库装了几十上百个技能、描述已经塞不进系统提示的 DSH 用户。
- 想在「全量塞提示」和「靠模型自己翻文件」之间要第三条路的人：按需检索、两级加载、每轮一行提示。
- 需要知道本次会话读了哪些技能、各花多少 token 的维护者。

## 30 秒上手

安装：

```bash
dsh plugin add github:Lee2277-t/skill-index
```

Then run `setup.ps1` to see which skill directories are scanned and, when the library is empty, create a runnable sample.

```text
skill_search({ query: "小程序 隐私" })
Matched 2 of 173 indexed skills for "小程序 隐私":
- wechat-miniprogram-privacy-audit [02-微信小程序] 54 ·全文≈0.6k ·族:wechat(4) — …
- wechat-miniprogram-asset-audit [02-微信小程序] 42 ·全文≈1.6k ·族:wechat(4) — …

skill_read({ name: "wechat-miniprogram-privacy-audit" })
# digest ≈300 tokens: when-not-to-use, description, section outline, attached files
# mode: "full" loads the whole SKILL.md once you decide to follow it
```

不配置也能用：默认扫描 `~/.skills`、`~/.claude/skills`、`~/.codex/skills`、`~/.agents/skills`、`~/.config/skills`、`./skills`、`./.agents/skills`，存在的才扫。`setup.ps1` 的完整行为与 `roots` 配置见[三分钟上手与技能库发现](docs/getting-started.md)。

## 常用命令或接口

| 工具 | 用途 |
|---|---|
| `skill_search({ query, limit? })` | 按关键词检索，一行一条，带全文 token 成本与族规模；默认滤掉低于头名 20% 的条目 |
| `skill_read({ name, mode? })` | 默认给 digest（约 300 tokens）；`mode: "full"` 载入整份 `SKILL.md`；重名时列候选拒绝猜 |
| `skill_active()` | 本会话加载的技能、各自 token 成本与自动提示状态 |
| `skill_drop({ name })` | 停用不再适用的技能；改变行为，但不释放上下文 |
| `skill_catalog({ category? })` | 按分类列全部技能，category 用中文目录名 |

五个工具 schema 合计约 420 tokens/轮。完整说明与示例见[五个工具](docs/tools.md)。

## 文档索引

| 文档 | 内容 |
|---|---|
| [三分钟上手与技能库发现](docs/getting-started.md) | `setup.ps1`、默认扫描目录、`roots` 配置 |
| [五个工具](docs/tools.md) | 五个工具的完整说明与输出示例 |
| [检索是怎么打分的](docs/scoring.md) | 权重、中文二元组、双语词表、正文兜底、请求点名加权 |
| [自动提示](docs/auto-hint.md) | 触发条件、抑制规则、会话分桶 |
| [评测与成本](docs/eval.md) | 42 条查询（hit@1 90.5% / hit@3 97.6% / MRR 0.942）、固定开销与回本条件 |
| [搜不到？补别名](docs/aliases.md) | 用 `aliases` 补「作者这么写、用户那么问」的口语别名 |
| [配置与索引行为](docs/configuration.md) | 配置项、默认值、软链、去重与缓存 |
| [使用账本](docs/usage-ledger.md) | 读取台账的统计口径、加权与写入策略 |
| [when-not-to-use](docs/skill-format.md) | 可选 frontmatter 字段的写法与检查方式 |
| [限制](docs/limitations.md) | 检索、正文兜底、自动提示与评测的边界 |
| [README.en.md](README.en.md) | English README |

## 许可

MIT。


## 相关项目

- [skill-hub](https://github.com/Lee2277-t/skill-hub)：同一套思路的 PowerShell 版，负责把散落各处的技能收成一份索引并写进 AGENTS.md；本插件负责在会话内检索。
