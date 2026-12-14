# Task 4 · 04 · Blue-green out of scope; the VPS

The agent had explained how `state.duckdb` would migrate in steps (structure, seed,
data, indexes), offered blue-green as a proxy over two containers where the old one
refuses writes during the switch, and proposed CD as an image in GHCR pulled by a
timer on the VPS.

## 🧑 Human (author), 2026-12-14 09:11 UTC

> I don't know, we'd better make blue-green out of scope if otherwise it would mean calling an instance that refuses writes "operational". We didn't build for multiple writes and multiple instances clearly. For CD: that's a nice approach, and I think we don't need explicit sync on the VPS. Though we could use a webhook for an instant sync i suppose? 1. it's an arm vps, docker is installed, let's use a non-important 5-digit port. One-time setup will be manual, i will tell you to do it. you may turn branch protection. And don't seed from the current temp journal, use the test journal from the repo, the one we used before.
