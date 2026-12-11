> 🤖 Drafted by AI from [tasks/task2/ai/41-feedback-guide-every-widget-kind.md](/tasks/task2/ai/41-feedback-guide-every-widget-kind.md); reviewed by the author.

# 0029. The assistant reads tested examples and ECharts' documentation

- Status: accepted
- Date: 2026-12-10
- Assignment: task2

## Context

The assistant ([ADR 0020](/adr/0020-ai-widget-assistant.md)) writes a widget as a
query and an ECharts option. The prompt carries the JSON schema of the widget
definition, but in it `view.echarts` is any object: everything inside the ECharts
option comes from what the model already knows about ECharts, plus about ten lines
of the guide (axes, `encode` for a grid and a pie, formatters, templates, the shapes
the view builds from rows).

The checks of [ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md)
catch a widget that does not draw, so nothing broken is saved. What they cannot do
is tell the model what to write instead. In trace 41, `openai/gpt-oss-120b` was asked
for a calendar of transactions. It wrote `calendar.range: ["$from", "$to"]` (a query
parameter, which the view does not fill) and `encode {x, y}` on a calendar heatmap,
which takes `{time, value}`. The draw rejected it twice with ECharts' own message,
"Cannot read properties of undefined (reading 'slice')", and the prompt failed after
three proposals. Haiku made a different calendar mistake in the eval the same day,
and declined a sankey because the guide did not say one could be fed from rows.

So far each such failure became a line in the guide or a named check for one chart
kind. That does not scale to the 23 series types and 27 components of ECharts, and
the guide is sent with every prompt.

ECharts has no JSON schema. Its option reference is published as JSON by its
website (`option-outline.json` and one `option.<part>.json` per component or series),
versioned in `apache/echarts-website` (branch `asf-site`) under Apache-2.0. The parts
are large (the heatmap's is 1.2 MB, 2,538 paths), mostly because label and style
sections repeat under every series. Reduced to plain text with repeated texts stored
once, all parts hold 57,036 paths and 1,988 distinct texts: 4.0 MB of JSON, 0.42 MB
gzipped.

## Decision Drivers

- The model writes a working option for a chart kind it has not drawn on this
  dashboard before, on the first or second proposal, with cheaper models too.
- The help covers every chart kind without a rule or a guide line per kind.
- The prompt sent with every request does not grow with the number of kinds.
- What the model is shown is correct for this dashboard and this version of ECharts,
  and a test keeps it so.
- A draw failure tells the model which part of its option to change.
- No network call is needed to answer a prompt, other than the model's.

## Considered Options

### Option A: More guide lines and named checks, per failure

What ADR 0027 does today.

- Pro: each line and check is small and tested.
- Pro: no new tools or data.
- Con: covers only kinds that already failed; the next kind fails first.
- Con: the guide grows for every prompt, for kinds most prompts never use.

### Option B: Tested examples, one per chart kind, fetched on demand

A catalog of small, working widget definitions on the journal's tables, one per
chart kind. The guide lists the kinds; a tool returns one example.

- Pro: the model starts from an option that draws, in this dashboard's format
  (encode, templates, formatters), instead of from memory.
- Pro: a test runs every example through every check, so an example cannot go stale.
- Pro: a new kind is one example, with no prose.
- Con: an example shows one way to draw a kind, not the option's other keys.
- Con: the catalog is code to maintain, about 16 definitions.

### Option C: ECharts' option reference on demand, from a pinned snapshot

A script downloads the reference at a pinned commit of `apache/echarts-website` and
writes a reduced, gzipped index into the repository. A tool returns the docs of one
path, by level.

- Pro: covers every key of every component and series, with ECharts' own examples
  (`calendar.range` lists `2017`, `'2017-02'` and `['2017-01-02', '2017-02-23']`).
- Pro: works offline; changes only when the snapshot is refreshed on purpose.
- Con: 0.42 MB of generated data in the repository, refreshed with every ECharts
  upgrade.
- Con: written for people using JavaScript: it mentions callback functions, which a
  JSON definition cannot hold.

### Option D: ECharts' option reference fetched at runtime

The same tool, fetching from `echarts.apache.org` and caching in `DATA_DIR`.

- Pro: no data in the repository.
- Con: the website documents the latest release, not the installed version.
- Con: a prompt depends on a second network service; the tool fails when the site
  is down or changes its paths.

### Option E: A JSON schema generated from ECharts' TypeScript types

- Pro: exact types for every key.
- Con: hundreds of kilobytes, far too large to send with every prompt, and still too
  large to send per kind.
- Con: types without meaning: it says `range` is `number | string | array`, not that
  it is required or what it does.

### Option F: Draw rejections that find their cause

When the draw fails, the runner narrows down which key caused it, and checks that
apply to every chart kind explain the common causes.

- Pro: turns any crash into a path the model can fix, with no rule per kind.
- Pro: the existing draw already has everything it needs.
- Con: a failed draw costs further draws.
- Con: a key that only fails together with another is found only as the first of
  the two.

## Decision

Chosen: **Options B, C and F together.** B gives the model a working start for every
kind (the first driver), C gives it the rest of the option when the example does not
cover what was asked (the second), and F tells it what to change when both were not
enough (the fifth). None of them adds to the prompt sent with every request beyond a
list of kinds. Option A stays for failures that are specific to this dashboard's
format; D and E fail the version and size drivers.

**Examples** (Option B).

- `server/src/presets/examples.ts` holds the catalog. Each entry has a kind, one line
  on when to use it, a widget definition on the journal's tables, and the reference
  parts it uses (`["series-heatmap", "calendar", "visualMap-continuous"]`).
- The first kinds: line and area over time, bars (vertical, horizontal, stacked),
  scatter, pie, heatmap on a grid, calendar heatmap, sankey, graph, treemap,
  sunburst, radar, gauge, funnel, boxplot, and a big number drawn with `graphic`.
- The guide lists the kinds, one line each, generated from the catalog.
- A test runs each example through every check on the test journal, under the
  `editor` condition: no rejection and no warning. It also checks that every part an
  example names is in the snapshot.

**Documentation** (Option C).

- `pnpm echarts-docs` (`server/scripts/echarts-docs.ts`) downloads the reference at a
  pinned `asf-site` commit, strips the HTML, stores each distinct text once, joins the
  types and defaults from the outline, and writes
  `server/vendor/echarts-docs/option-docs.json.gz` with the commit, the ECharts version
  installed when it ran, and the Apache-2.0 license and notice.
- It is read through a port (`ports/option-docs.ts`) and an adapter
  (`adapters/echarts-docs/`), like the draw.
- A test fails when the installed ECharts version differs from the one the snapshot
  recorded, so an upgrade refreshes the docs in the same change.

**Tools**, next to `get_widget` and `propose_changes`.

- `get_example(kind)`: the example's definition, and for each part it names, the
  part's direct keys with type, default and the first sentence of each description.
  One call gives a working option and the docs of what it uses.
- `echarts_docs(path)`: the full description of one path (`calendar.range`,
  `series-heatmap.encode`), and its direct keys with their first sentences. An
  unknown path returns the closest keys of its parent.
- Both answer with a note that functions cannot be written in JSON and that the
  dashboard's formatters and templates replace them.
- Lookups can be sent together in one round, and the guide says to. The limits of
  ADR 0020 stay; the eval shows whether the rounds need to grow.

**Draw feedback** (Option F), as checks of ADR 0027 that know no chart kind.

- `draw.threw` finds its key. When the draw throws, the runner draws again without
  each top-level key of the option, then without each key of the one that mattered,
  two levels deep. The finding names the path and adds that path's description from
  the docs.
- `draw.encode-dimension`: an `encode` key that the drawn series does not have as a
  dimension is rejected, naming the ones it has. ECharts reports them per coordinate
  system (`x`/`y`, `time`/`value`, `radius`/`angle`, `lng`/`lat`); keys every series
  takes, such as `itemName`, `seriesName` and `tooltip`, are accepted everywhere.
- `definition.query-parameter`: a string in the view that names a query parameter
  (`"$from"`) is rejected: the view does not fill them; `{{params.from}}` does.

**Eval.** The request from trace 41 joins `server/evals/requests.json`. The set runs
through the seat and through `openai/gpt-oss-120b` before and after, so the change is
measured on the model that failed.

## Consequences

- Positive: a chart kind the dashboard has never drawn starts from an option that
  draws, for every model.
- Positive: a new kind needs one example and no guide text; its test keeps it
  working.
- Positive: a draw failure names the key to change and what ECharts expects there,
  for any kind.
- Positive: the guide stops growing with each kind's failure; named checks are left
  for this dashboard's own format.
- Negative / trade-off: a prompt that uses a new kind costs one or two lookups. A
  calendar heatmap's example with the top-level docs of `series-heatmap`, `calendar`
  and `visualMap-continuous` is about 9,000 characters (some 2,500 tokens); a line
  chart's, with `series-line` and the axes, about 15,000. They are sent again in
  every later round of that prompt, and may cost a round. Prompts that only change
  existing widgets do not use them.
- Negative / trade-off: a 0.42 MB generated file in the repository, and an ECharts
  upgrade now includes running `pnpm echarts-docs`; the version test enforces it.
- Negative / trade-off: the reference is ECharts' latest documentation at the pinned
  commit; a key added after the installed version would be described but not work.
  The draw still catches it.
- Negative / trade-off: finding the key behind a throw costs up to a few dozen more
  draws, only for a proposal that already failed. Each takes milliseconds.
- Negative / trade-off: about 16 examples to keep correct when the journal's tables
  or the widget format change; the example test fails first.
- Follow-up: ADR 0027's Option E (showing the drawn chart to a model) and a
  description of what a passing draw produced stay for later.
- Follow-up: `tasks/task2/domain.md` describes the tools and the snapshot.
