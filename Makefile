# Measurements for task 5 (tasks/task5/spec.md). Nothing here runs in CI or in the
# git hooks: the targets need Docker, a browser and minutes of time.
#
# Every target runs in the `perf` dev shell (flake.nix), which adds k6 and make to
# the default one, so `make <target>` works from any shell with Nix.
#
#   make prices      fetch real prices into perf/.cache/prices/ (once; Yahoo via pricehist)
#   make journal     generate the large journal from them (JOURNAL=10y by default)
#   make image       build the Docker image the measurements run, tagged with HEAD
#   make load        load scenarios L1–L6 -> perf/results/<sha>-<journal>-load.md
#   make profile     CPU profiles of the same scenarios -> perf/results/<sha>-<journal>-profile.md
#   make explain     EXPLAIN ANALYZE of the widget queries -> perf/results/<sha>-<journal>-explain.md
#   make lighthouse  Lighthouse and web vitals of the page -> perf/results/<sha>-<journal>-web.md
#   make baseline    all of the above on the test journal and the large one
#
# Knobs: JOURNAL=test|10y|<N>y, REPEATS, ITERATIONS, USERS, PERF_CPUS, PERF_MEMORY.

JOURNAL    ?= 10y
REPEATS    ?= 5
ITERATIONS ?= 20
USERS      ?= 4
YEARS      := $(patsubst %y,%,$(JOURNAL))

# Already inside the perf shell (k6 on PATH): run directly; otherwise enter it.
RUN := $(if $(shell command -v k6 2>/dev/null),,nix develop .\#perf --command)

.PHONY: prices journal image load profile explain lighthouse baseline

prices:
	$(RUN) node perf/journal/prices.ts

journal: prices
	$(RUN) node perf/journal/generate.ts --years $(YEARS)

image:
	docker build --build-arg GIT_SHA=$$(git rev-parse HEAD) -t hledger-dashboard:perf .

load:
	$(RUN) node perf/load.ts --journal $(JOURNAL) --repeats $(REPEATS) --iterations $(ITERATIONS) --users $(USERS)

profile:
	$(RUN) node perf/profile.ts --journal $(JOURNAL)

explain:
	$(RUN) node perf/explain.ts --journal $(JOURNAL) --repeats $(REPEATS)

lighthouse:
	$(RUN) node perf/web.ts --journal $(JOURNAL)

baseline: image journal
	$(MAKE) load profile explain lighthouse JOURNAL=test
	$(MAKE) load profile explain lighthouse JOURNAL=$(JOURNAL)
