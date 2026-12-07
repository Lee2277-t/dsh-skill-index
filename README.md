# dsh-skill-index

[![CI](https://github.com/Lee2277-t/dsh-skill-index/actions/workflows/ci.yml/badge.svg)](https://github.com/Lee2277-t/dsh-skill-index/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**English:** [full English README](README.en.md) · **中文:** 本页 · [Releases](https://github.com/Lee2277-t/dsh-skill-index/releases)

## What it does

Wire a local agent-skill library into DSH: keyword search with CJK-aware scoring, two-level loading (a digest or the full text), a one-line hint at the start of each turn, and a per-session ledger of what was read. The five tool schemas cost about 420 tokens per turn in total.

## Install

```bash
dsh plugin add github:Lee2277-t/dsh-skill-index
```

Then run `setup.ps1` to see which skill directories are scanned and, when the library is empty, create a runnable sample.

## 30-second example

```text
skill_search({ query: "小程序 隐私" })
Matched 2 of 173 indexed skills for "小程序 隐私":
- wechat-miniprogram-privacy-audit [02-微信小程序] 54 ·全文≈0.6k ·族:wechat(4) — …
- wechat-miniprogram-asset-audit [02-微信小程序] 42 ·全文≈1.6k ·族:wechat(4) — …

skill_read({ name: "wechat-miniprogram-privacy-audit" })
# digest ≈300 tokens: when-not-to-use, description, section outline, attached files
# mode: "full" loads the whole SKILL.md once you decide to follow it
```

---

把本机技能库接成 DSH 工具：检索、按需读、记台账。

**解决的问题**：技能多了以后只有两条路——要么把所有描述塞进系统提示（173 个技能的 description 合计约 2.6 万 tokens，每轮都付），要么全靠模型自己想起来去翻文件（经常想不起来）。这个插件给第三条：**按需检索 + 两级加载 + 每轮自动提示**。

## 工具

五个工具，schema 合计约 420 tokens/轮。

### `skill_search`

按关键词检索。每条一行的紧凑格式，带上下文成本和族规模：

```
Matched 2 of 173 indexed skills for "小程序 隐私":

- wechat-miniprogram-privacy-audit [02-微信小程序] 54 ·全文≈0.6k ·族:wechat(4) — 扫描微信小程序可能涉及隐私的接口…
- wechat-miniprogram-asset-audit [02-微信小程序] 42 ·全文≈1.6k ·族:wechat(4) — 在小程序资源体积检查失败或明确要求清理资源时…
```

- `全文≈0.6k` 是**读全文要花的 token**（字符数 / 1.6），和 `skill_read` 报的是同一个数。
- `·族:seo(25)` 表示这个技能是 25 个 SEO 子技能之一，不是独立工具。
- 不给路径：读要走 `skill_read`，那才会记账。
- 命中不足时只报名字，不铺描述。
- 默认会滤掉低于头名 20% 的条目（头名 38 分后面跟 2 分的不是候选，是噪音）；
  **显式传了 `limit` 就不滤**，要 20 条就给到 20 条。

### `skill_read`

默认给 digest（约 300 tokens）：

```
# wechat-miniprogram-privacy-audit  [02-微信小程序]
全文 ≈0.6k tokens · <skills-root>\小程序隐私合规审计\SKILL.md

不适合：静态扫描不等于平台规则核验或合规结论，也读不到后台配置状态

扫描微信小程序可能涉及隐私的接口、组件、声明与失败处理…

## 结构
- 范围与依据
- 工作流程
- 失败处理与完成标准

## 附带文件（按需读，不用整份载入）
- scripts/privacy_audit.py  13.4KB

要照它做，调 skill_read({ name: "…", mode: "full" }) 读全文。
```

文件多的技能（20 个 refs 那种）会先砍文件清单、再砍章节，但最后那句「要照它做就读全文」
  永远保留——digest 的目的是让人**决定要不要读**，不是列文件。173 个技能实测 0 缺失。

`mode: "full"` 才载入整份 SKILL.md。名字有歧义时拒绝猜，直接列出候选：

```
"ppt" 匹配到多个技能：guizang-ppt-skill, ppt-master, workbuddy-pptx。请用完整名字。
```

### `skill_active`

看本会话加载了哪些技能、各占多少 token、多久之前读的，最后一行是自动提示的状态。

### `skill_drop`

任务变了就停用不再适用的技能。**它改变行为，不改变上下文体积**——正文已在历史里，真释放要等压缩。

### `skill_catalog`

按分类列全部技能。category 过滤用的是目录名（中文），例如 `02-微信小程序`、`10-网站与部署`。

## 检索是怎么打分的

元数据命中按名字 > 目录 > 分类 > 描述 > 标题的顺序加权，描述层面的命中再按**稀有度**打折——
「清理」出现在好几条描述里，「对账」只在一个名字里，后者信息量更大。

中文查询不靠空格：`去水印` 会拆出 `去水`、`水印` 两个二元组，所以能命中「去**AI图片**水印」。

库里有相当一部分技能只有英文描述（`better-*`、`seo-*`）。一张手工维护的双语词表负责搭桥，
权重打折——**翻译来的词只算半个证据**，中文精确匹配优先。

**正文兜底**：元数据一个都没命中时，才去正文里找。即使找到也只当**线索**报出来，不冒充命中：

```
没有元数据强匹配。正文里出现过这些词：webfont-subsetting(7)
只是线索，不算命中——用 skill_read 看一眼 digest 再决定，别直接照做。
```

判据是「是否出现在正文开头」或「是否反复出现」——一个词在万把字的正文里出现一次，不构成证据。

## 自动提示

每个 turn 的第一步，用用户自己的话检索一次；分数 ≥ 14 就在运行时上下文里加一行（约 50 tokens）：

```
[技能库] 可能有用的技能：wechat-miniprogram-privacy-audit（全文≈0.6k）。要按它做就 skill_read；不适用就忽略，不必回应这句。
```

抑制规则（全部会实际生效）：

- 只在 `step === 1`
- 整句就是接续词（"继续"、"好的"、"ok"）不提示；**"再查一下字体"不会**被当成接续
- 少于 2 个字符不提示
- 分数低于 `autoHintMinScore`（默认 14）不提示
- 同一会话同一个技能只提示一次
- **粘贴的内容不提示**：带代码块、markdown 标题或表格，且超过 400 字——那是贴进来的材料，不是请求。
  实测贴一段代码会命中 music-mv、贴一份报告会命中 stock-research，都是假阳性
- 超过 200 字又不是请求的，不提示。判定"是不是请求"用结构而不是动词清单：
  地址式（帮我/请你/麻烦/需要你）、疑问式（怎么/为什么/哪里/是不是/有没有/能否）、
  动词+一下（检查一下/看下/定位一下）、动宾式（做一个/写个/整理一份）、英文情态（could you/please/help me）。
  清单式的判据必然漏——「改一下」在表里而「检查一下」不在，这不是取舍，是枚举法的毛病
- 超过 400 字门槛抬高 1.5 倍：长文本关键词多，误报率天然更高
- 长文按长度多取几个词（每 200 字多 1 个），否则 500 字的真实需求会被稀释到门槛之下

提示按 `agent.id` 分桶，哪个会话的就只给哪个会话；同一条只取一次，2 秒后作废。

## 评测

`eval/` 下有一套可复现的评测，42 条查询（40 正例 + 2 负例）。

```bash
node eval/run.mjs            # hit@1 / hit@3 / MRR / 每次检索的 token
node eval/audit-fields.mjs   # 复核 when-not-to-use 字段
```

当前（173 个技能）：

| 指标 | 值 |
|---|---|
| hit@1 | 90.5% |
| hit@3 | 97.6% |
| MRR | 0.942 |
| 单次检索输出 | ≈256 tokens（评测显式传 limit；真实使用不传时约 212） |

评测**只覆盖元数据路径**，正文兜底、自动提示、软链库这类路径不在里面——它们由独立的破坏性测试覆盖。

## 省了多少

固定开销（每轮都在上下文里）：5 个工具 schema 约 420 tokens，`AGENTS.md` 那段约 275。

| 动作 | 成本 |
|---|---|
| 检索一次 | ≈212 tokens（默认，会滤掉弱条目）/ ≈256（显式给 limit） |
| 读 digest | ≈300 tokens |
| 读全文 | ≈4,500 tokens（12 个样本均值） |

省的是「判断」不是「执行」：读一个技能就照着做，要比直接读全文多付约 300；
省下来的是**看了但没用的候选**，每否掉一个省约 4,150。

所以它划算的前提是**探询比**——一场活里"看了没用"超过三次，才回本。

## 三分钟上手

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

它会列出**插件会去哪些目录找技能**、现在找到了几个，然后：

- 已经有技能 → 告诉你数量，直接用
- 一个都没有 → 在 `~/.skills` 放一个能跑通的示例技能（`examples/mini-stats`）

重复运行是安全的，不会覆盖你已有的目录。然后试一句：

```
skill_search({ query: "统计代码行数" })
```

## 装上就有东西可查

不配置也能用：默认会扫描这些位置，**存在的才扫，缺的静默跳过**——

```
~/.skills
~/.claude/skills
~/.codex/skills
~/.agents/skills
~/.config/skills
./skills
./.agents/skills
```

前四个是常见的技能安放位置（Claude、Codex、各种 agent 客户端）。任一目录里放一个
含 `name` / `description` 的 `SKILL.md`，就能被检索到。想用别的位置就配 `roots`：

```yaml
roots:
  - ~/我的技能
  - D:/work/skills
```

一个都没有时，工具会直接告诉你「把这些位置找过了、都没有，请把 roots 指到一个含
`SKILL.md` 的目录」，而不是甩一句 `(none configured)` 让你猜。

## 搜不到？补别名

通用词表只能解决中文↔英文，解决不了**同一个意思的两种说法**：作者写「网页字体裁剪」，用户问「字体太大怎么办」。

```yaml
aliases:
  webfont-subsetting:
    - 字体太大怎么办
    - 首屏白字慢
  gouji-reconciler:
    - 科目余额表对不上
    - 报表和试算不平
```

别名只在打分时算（权重高于描述、低于技能名），不改技能内容。实测：

```
别名前  字体太大怎么办        → No skill matched
别名后  字体太大怎么办        → webfont-subsetting  59
```

改别的不必等缓存过期——缓存键里带了别名，换配置立刻重建。

## 「哪些技能是白装的」

`skill_active` 会报一行台账：

```
使用台账：173 个技能里 24 个读过（14%），149 个从未读过。
```

它只统计**经由本插件读过**的技能，不代表模型没在别处用过。数字低有两种解释：技能太多用不过来，或者描述写得不像人会问的话——后者补 `aliases` 就能救。

## 请求里直接点名会加权

用户说「用 ppt-master 做一份演示」时，技能名整串出现在请求里是最强信号，额外 +25 分。四个字符以上的名字才认，避免 `watch` 这类短名误中普通词。

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `roots` | 见下 | 技能库根目录，可多个 |
| `maxResults` | 8 | 检索默认返回条数 |
| `refreshSeconds` | 300 | 索引缓存时长 |
| `autoHint` | true | 关掉自动提示 |
| `autoHintMinScore` | 14 | 自动提示的分数门槛 |
| `aliases` | {} | 按技能名补口语别名，解决「作者这么写、用户那么问」 |
| `followLinks` | true | 是否跟随技能库内部的目录软链 |

## 索引行为

- 跟随目录软链（用 junction 组织的技能库能正确索引），并做环检测；`followLinks: false` 可关掉。
  跟随有正当用途，但也意味着库里的链接可以指到库外——敏感环境建议关闭。
- 去重键是 `name + folder`：只按名字去重会让同名但不同目录的技能静默消失。
- frontmatter 不按行数截断——头部很长的技能不会退化成"没有描述"。
- 索引缓存按 roots 分键：同一进程挂多份时不会拿错库。
- 正文只留前 8KB 做兜底检索。

## 使用账本

`<home>/.skill-hub/usage.json` 记读取次数，用于让读过的技能排前面（最多 +120%，十次封顶）。

按 mtime 判失效：删掉文件或别的进程改过都能立刻生效。删掉文件就回到原始排序。
写入是「重读 → 合并 → 临时文件 → rename」，多进程同时读不会互相覆盖；
文件坏掉会先备份成 `usage.json.bad-<时间戳>` 再当空表，不会静默清空历史。

## when-not-to-use

可选的 frontmatter 字段，digest 里排在描述**前面**：

```yaml
when-not-to-use: 不是字体设计或选型；不判断授权；缺字检查需 ttf/otf 原件（woff/woff2 读不了 cmap）
```

一句、具体、不写套话。`eval/audit-fields.mjs` 会挑出太长、套话、泛开头、重述描述的四类。

## 限制

- **语义检索缺失**：只有关键词、二元组、词表和正文兜底，同义词靠手工词表，不是向量检索。
- **正文兜底是线索，不是命中**，分数天然低，只报名字。
- **自动提示只覆盖第一轮**：一个 turn 里换了话题，它不会重新提示。
- **评测集只有 42 条**，能防回归，不能证明线上一定准。
- **技能重叠没消除**：家族标注只是让人知道"这是套件里的兄弟"，不代表选对了。

## 许可

MIT。
