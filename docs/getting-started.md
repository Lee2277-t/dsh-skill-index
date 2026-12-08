# 三分钟上手与技能库发现

本文件是 [README](../README.md) 的附录：`setup.ps1` 做了什么、默认扫描哪些目录，以及怎么配置 `roots`。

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
