# ECharts option reference (snapshot)

`option-docs.json.gz` is a reduced copy of the
[Apache ECharts](https://echarts.apache.org/) option reference, as the ECharts
website builds it from [apache/echarts-doc](https://github.com/apache/echarts-doc).
The assistant reads it through its `get_example` and `echarts_docs` tools
([adr/0029-assistant-reads-examples-and-echarts-docs.md](/adr/0029-assistant-reads-examples-and-echarts-docs.md)).

- Source: the commit of `apache/echarts-website` named in
  `server/scripts/echarts-docs.ts`, files `en/documents/option-parts/*.json`.
- Changes: HTML stripped to plain text, each distinct text stored once, types and
  defaults joined from `option-outline.json`.
- License: Apache License 2.0, in [LICENSE](/server/vendor/echarts-docs/LICENSE).
  Copyright The Apache Software Foundation.
- Refresh: `pnpm echarts-docs` in `server/`, after every ECharts upgrade.
  `server/test/option-docs.test.ts` fails while the snapshot describes another version.
