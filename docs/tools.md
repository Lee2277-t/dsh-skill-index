# 五个工具

本文件是 [README](../README.md) 的附录：`skill_search`、`skill_read`、`skill_active`、`skill_drop`、`skill_catalog` 的完整说明与示例。

五个工具，schema 合计约 420 tokens/轮。

## `skill_search`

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

## `skill_read`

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

## `skill_active`

看本会话加载了哪些技能、各占多少 token、多久之前读的，最后一行是自动提示的状态。

## `skill_drop`

任务变了就停用不再适用的技能。**它改变行为，不改变上下文体积**——正文已在历史里，真释放要等压缩。

## `skill_catalog`

按分类列全部技能。category 过滤用的是目录名（中文），例如 `02-微信小程序`、`10-网站与部署`。
