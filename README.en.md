# dsh-skill-index

[![CI](https://github.com/Lee2277-t/dsh-skill-index/actions/workflows/ci.yml/badge.svg)](https://github.com/Lee2277-t/dsh-skill-index/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English | [中文](README.md)

Wire a local agent-skill library into DSH: keyword search, load a skill on demand, and keep a ledger of what was read. It replaces stuffing every skill description into the system prompt with on-demand retrieval, two-level loading and one automatic hint per turn.

## Install

```bash
dsh plugin add github:Lee2277-t/dsh-skill-index
```

Then run `setup.ps1`: it lists the directories the plugin scans, reports how many skills exist, and, when there are none, creates a runnable sample under `~/.skills`. Re-running it is safe and never overwrites existing content.

## Tools

- `skill_search({ query, limit? })` — compact one-line hits with folder, score, full-text token cost and family size. Hits below 20% of the top score are dropped unless `limit` is explicit.
- `skill_read({ name, mode? })` — a digest (about 300 tokens) by default; `mode: "full"` loads the whole `SKILL.md`. Ambiguous names are refused with candidates listed.
- `skill_active()` — loaded skills, their context cost and hint status.
- `skill_drop({ name })` — stop suggesting a skill that no longer applies.
- `skill_catalog({ category? })` — indexed skills grouped by category.

The five tool schemas cost about 420 tokens per turn.

## Search behaviour

Metadata matches are weighted by name, folder, category, description and heading; rare words count more. Chinese queries work without spaces (`去水印` also matches `去AI图片水印`). A maintained bilingual glossary bridges Chinese and English at reduced weight. When no metadata matches, body text is searched and reported as a lead, not a hit.

## Configuration

| Key | Default | Meaning |
|---|---|---|
| `roots` | common skill directories | Skill library roots |
| `maxResults` | 8 | Search hits per query |
| `refreshSeconds` | 300 | Index cache lifetime |
| `autoHint` | true | Disable the per-turn hint |
| `autoHintMinScore` | 14 | Hint score threshold |
| `aliases` | {} | Aliases per skill name |
| `followLinks` | true | Follow junctions inside the library |

When no skill is found, the tool lists the directories it checked instead of returning `(none configured)`.

## Limitations

- Keyword search only — no semantic or vector retrieval.
- The body-text fallback is a lead, not a match.
- The automatic hint covers the first turn only.
- The evaluation set has 42 queries; it guards regressions, not universal accuracy.

## License

MIT. See [LICENSE](LICENSE).
