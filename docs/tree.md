# libofcongress-mcp-server - Directory Structure

Generated on: 2026-12-15 08:11:21

```text
libofcongress-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   ├── 0.3.x/
│   ├── 0.4.x/
│   ├── 0.5.x/
│   ├── 0.6.x/
│   └── template.md
├── docs/
│   ├── design.md
│   └── idea.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── prune-musl-packages.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── libofcongress-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── mcp-server/
│   │   ├── prompts/
│   │   │   └── definitions/
│   │   ├── resources/
│   │   │   └── definitions/
│   │   │       └── libofcongress-item.resource.ts
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── libofcongress-browse-collections.tool.ts
│   │       │   ├── libofcongress-get-item.tool.ts
│   │       │   ├── libofcongress-get-newspaper-page.tool.ts
│   │       │   ├── libofcongress-search-items.tool.ts
│   │       │   ├── libofcongress-search-newspapers.tool.ts
│   │       │   └── libofcongress-search-subjects.tool.ts
│   │       ├── notices.ts
│   │       └── render-text.ts
│   ├── services/
│   │   ├── lc-linked-data/
│   │   │   ├── lc-linked-data-service.ts
│   │   │   └── types.ts
│   │   ├── loc-api/
│   │   │   ├── date-range.ts
│   │   │   ├── item-text-match.ts
│   │   │   ├── loc-api-service.ts
│   │   │   ├── loc-text.ts
│   │   │   ├── loc-urls.ts
│   │   │   ├── page-text-match.ts
│   │   │   ├── state-names.ts
│   │   │   ├── subject-terms.ts
│   │   │   ├── tei-text.ts
│   │   │   └── types.ts
│   │   ├── http.ts
│   │   └── page-limit.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   └── server-config.test.ts
│   ├── fixtures/
│   │   ├── book-text.ts
│   │   ├── lc-subject-suggest.ts
│   │   ├── loc-challenge.ts
│   │   ├── loc-items.ts
│   │   ├── loc-newspaper-search.ts
│   │   ├── loc-page-12-text.ts
│   │   ├── loc-page-herald-text.ts
│   │   ├── loc-page-text.ts
│   │   ├── loc-pages.ts
│   │   ├── loc-subjects.ts
│   │   └── loc-text.ts
│   ├── helpers/
│   │   ├── cpu-scaling.ts
│   │   ├── item-resource-read.ts
│   │   ├── loc-fetch.ts
│   │   └── tool-result.ts
│   ├── packaging/
│   │   └── clean-mcpb.test.ts
│   ├── prompts/
│   ├── resources/
│   │   └── libofcongress-item.resource.test.ts
│   ├── services/
│   │   ├── date-range.test.ts
│   │   ├── http.test.ts
│   │   ├── lc-linked-data-service.test.ts
│   │   ├── loc-api-pacing-budget.test.ts
│   │   ├── loc-api-service.test.ts
│   │   ├── loc-text.test.ts
│   │   ├── loc-urls.test.ts
│   │   ├── page-text-match.test.ts
│   │   ├── subject-terms.test.ts
│   │   └── tei-text.test.ts
│   └── tools/
│       ├── libofcongress-browse-collections.tool.test.ts
│       ├── libofcongress-get-item.tool.test.ts
│       ├── libofcongress-get-newspaper-page.tool.test.ts
│       ├── libofcongress-input.test.ts
│       ├── libofcongress-search-items.tool.test.ts
│       ├── libofcongress-search-newspapers.tool.test.ts
│       ├── libofcongress-search-routing.test.ts
│       ├── libofcongress-search-subjects.tool.test.ts
│       ├── loc-upstream-failure-reasons.test.ts
│       ├── notices.test.ts
│       ├── page-limits.test.ts
│       └── render-text.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CITATION.cff
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
