# 技能格式：when-not-to-use

本文件是 [README](../README.md) 的附录：可选 frontmatter 字段的写法与检查方式。

可选的 frontmatter 字段，digest 里排在描述**前面**：

```yaml
when-not-to-use: 不是字体设计或选型；不判断授权；缺字检查需 ttf/otf 原件（woff/woff2 读不了 cmap）
```

一句、具体、不写套话。`eval/audit-fields.mjs` 会挑出太长、套话、泛开头、重述描述的四类。
