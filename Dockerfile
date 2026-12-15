# The whole app in one image (ADR 0030): the API, the built web app on the same
# port, and the binaries the server shells out to.
#
#   docker build -t hledger-dashboard .
#   docker run -p 8787:8787 -v dashboard-data:/data \
#     -e JOURNAL_REMOTE=https://… hledger-dashboard
#
# Without JOURNAL_REMOTE the server seeds a local remote from the test journal.
# The variables are listed in README.md.

# Every tool comes from the project's flake, the same versions as the dev shell
# (ADR 0030, amended by ADR 0032): hledger publishes no Linux arm64 binary and
# distribution packages lag behind, and a Node base image would bring whichever 24.x
# its tag points to on the day of the build.
ARG NIX_IMAGE=nixos/nix:2.31.2

# The run-time tools (packages.runtime-tools): Node, hledger, pricehist and git.
# Their Nix store closure is copied into the last stage as a whole.
FROM ${NIX_IMAGE} AS tools
ENV NIX_CONFIG="experimental-features = nix-command flakes"
WORKDIR /flake
COPY flake.nix flake.lock ./
RUN nix build .#runtime-tools --out-link /result \
 && mkdir -p /out/nix/store \
 && cp -a $(nix-store --query --requisites /result) /out/nix/store/ \
 && ln -s "$(readlink /result)" /out/tools

# The build runs in the dev shell itself, so pnpm and Node are the ones the author
# and CI use. The first RUN only fetches the shell, so that layer stays cached until
# the flake changes.
FROM ${NIX_IMAGE} AS build
ENV NIX_CONFIG="experimental-features = nix-command flakes"
WORKDIR /src
COPY flake.nix flake.lock ./
RUN nix develop --command true
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY server/package.json server/
COPY packages/rates/package.json packages/rates/
COPY web/package.json web/
RUN nix develop --command pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.base.json ./
COPY server server
COPY packages packages
COPY web web
RUN nix develop --command sh -c '\
      pnpm build \
   && pnpm --filter @hledger-dashboard/server deploy --prod --legacy /out/server \
   && cp -r server/dist /out/server/dist'

# Debian only for a shell and `docker exec` when something goes wrong; nothing the
# app runs comes from it.
FROM debian:bookworm-slim
COPY --from=tools /out/ /
# GHC programs such as hledger read the journal in the locale's encoding.
ENV PATH=/tools/bin:$PATH \
    LANG=C.UTF-8 \
    NODE_ENV=production \
    DATA_DIR=/data \
    WEB_DIR=/app/web \
    PORT=8787
WORKDIR /app
COPY --from=build /out/server server
COPY --from=build /src/web/dist web
RUN groupadd --gid 1000 node \
 && useradd --uid 1000 --gid node --create-home node \
 && mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
# Ready, not just alive: the server listens before its first ingest is done
# (ADR 0034), and the deploy waits for this.
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://localhost:8787/api/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# Links the package in GHCR to the repository (ADR 0033).
LABEL org.opencontainers.image.source=https://github.com/theammir/hledger-dashboard
# The commit, for /version (ADR 0033). Last, so that a build of the same tree with
# another commit reuses every layer above from the cache.
ARG GIT_SHA=""
ENV GIT_SHA=${GIT_SHA}
# `compiled` makes workspace libraries resolve to their built dist/ (ADR 0035): Node
# does not strip TypeScript types inside node_modules.
CMD ["node", "--conditions=compiled", "server/dist/main.js"]
