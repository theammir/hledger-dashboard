# Task 2 · 12 · Author's answers on stage B: price sources and webhooks

The author's messages, verbatim (2026-12-08, jcode session), after ADR 0016 was
implemented.

## Asking for stage B

> Ignoring certain UI design issues and nitpicks, i'm fine with how it works. Phase B next?

The agent proposed a stage B outline and asked about the journal remote, a
`server/config/prices.json` with pricehist pairs, the webhook (GitHub HMAC or a
shared token), tests without network, and whether the configuration needs an ADR.

## Answer on prices and webhooks

> In my previous implementation, I used to require a separate settings file which picks a pricehist source for a commodity, with its ticker for this source. Then prices.journal is parsed to find the date of the latest P-record for this commodity, and request only prices from the next day onward. After appending the new P-records, the file is formatted; the records for every day are sorted, and every day is separated by a blank line on each side. I do think that instead of keeping a settings file, we should incorporate this in the dashboard itself, and streamline it so that using new commodities in the journal works with minimum effort from the user. For the webhook - I want to support forgejo as well as github. For now at least these two. Would it work?

The agent proposed price sources in a `state.duckdb` table with suggestions for
new commodities, a fetch range starting the day after the latest known `P`
record, one webhook route checking Forgejo's signature before GitHub's, and an
ADR 0017 amending 0008. It asked whether sources go in the table or in journal
tags, and whether to draft ADR 0017 and start the parts that don't depend on it.

> I agree

## Accepting ADR 0017

After the state store, the persistent cache, the git working copy and the webhook
were done, the agent asked the author to accept ADR 0017 before building the price
part.

> i accept 0017
