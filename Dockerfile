# The whole app in one image (ADR 0030): the API, the built web app on the same
# port, and the binaries the server shells out to.
#
#   docker build -t hledger-dashboard .
#   docker run -p 8787:8787 -v dashboard-data:/data \
#     -e JOURNAL_REMOTE=https://… hledger-dashboard
#
# Without JOURNAL_REMOTE the server seeds a local remote from the test journal.
# The variables are listed in README.md.

# hledger publishes no Linux arm64 binary and distribution packages lag behind, so
# hledger, pricehist and git come from the project's flake (packages.runtime-tools),
# the same versions as the dev shell. Their Nix store closure is copied as a whole.
FROM nixos/nix:2.31.2 AS tools
WORKDIR /flake
COPY flake.nix flake.lock ./
RUN nix --extra-experimental-features "nix-command flakes" build .#runtime-tools \
      --out-link /result \
 && mkdir -p /out/nix/store \
 && cp -a $(nix-store --query --requisites /result) /out/nix/store/ \
 && ln -s "$(readlink /result)" /out/tools

FROM node:24-slim AS build
WORKDIR /src
RUN npm install --global pnpm@12.9.0
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.base.json ./
COPY server server
COPY web web
RUN pnpm build \
 && pnpm --filter @hledger-dashboard/server deploy --prod --legacy /out/server \
 && cp -r server/dist /out/server/dist

FROM node:24-slim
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
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://localhost:8787/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server/dist/main.js"]
