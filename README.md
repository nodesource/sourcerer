# sourcerer

A production-readiness checklist for Node.js applications — 259 items across 18 sections plus 5 appendices — with a companion symptom-first troubleshooting guide and a glossary. Built as a NodeSource tool: every item follows a three-layer verification model (a one-time check, a persistent observability hook to catch drift, and a way to programmatically confirm that hook is still alive), with N|Solid's MCP server as the flagship example of the last layer throughout.

This checklist is general engineering guidance, not legal advice. For what a law or standard requires of you, read its text or ask counsel.

## Use it

The checklist is published as [`@nodesource/checklist`](https://www.npmjs.com/package/@nodesource/checklist). It needs Node.js 22.13 or later.

```bash
npx @nodesource/checklist browse     # the checklist, troubleshooting guide and glossary in your browser
npx @nodesource/checklist get <id>   # one item in full, as JSON
```

The package's README lists every command.

## What's in here

- **`checklist.yaml`** — canonical source for the checklist. 259 items, each with `verify_once` / `observe` / `verify_hook`, plus `compliance`, `owasp_top_10`, `regulatory_frameworks`, and `facets` (topics/roles/patterns/node-specific) for filtering and cross-referencing.
- **`troubleshooting.yaml`** — canonical source for the troubleshooting guide, 26 symptoms cross-referencing checklist item ids.
- **`glossary.yaml`** — canonical source for the glossary, 93 terms (GDPR, Event Loop, ADR, SBOM, ...) reusing the checklist's own topic vocabulary for categorization.
- **`CHECKLIST.md`, `TROUBLESHOOTING.md`, `GLOSSARY.md`** — generated Markdown, rendered from the three files above. **Never hand-edit these** — each carries a `<!-- GENERATED FILE -->` banner for exactly that reason.
- **`adr-pack/`** — generated decision pack: the scope profiles first (which laws and frameworks apply, as a table to fill in), then the checklist items tagged `decision-record` (decisions every production Node.js team should record), one open question each with its options and checkable confirmation rules, in JSON-ADR v1 (`pack.json`) plus MADR previews. Import with `adrctl import` (the `adr` agent plugin, [nodesource/ai-adr](https://github.com/nodesource/ai-adr)) or `adrs import json`; see `adr-pack/README.md`.
- **`web/`** — a local Vite + React audit console for browsing all three interactively (search/filter, cross-links, auto-linked glossary terms). See `web/README.md`.

## Getting started

```bash
npm install
npm run build   # validates facets + glossary, then regenerates all three .md files
```

Other scripts: `npm run validate:facets`, `npm run validate:glossary`, `npm run build:checklist`, `npm run build:troubleshooting`, `npm run build:glossary`, `npm run build:adr-pack`, `npm run build:module` (the checklist module as one file in `dist/`; `node dist/checklist.mjs get <id>...` prints items in full, `node dist/checklist.mjs symptom [<query>]` finds troubleshooting symptoms, and `node dist/checklist.mjs score --facts <file> --results <file or dir>` scores an audit's verdicts, described by `schema/verdict-file.schema.json`), `npm run build:package` (see below), and `npm test` — see `package.json`.

`score` follows scoring model 2: a priority-weighted score per evidence tier (live, static, self-attested), each item `pass`, `partial`, `fail`, `needs-execution` or `self-attested`. A `partial` item, whose rule holds in part, earns half its weight and is never a critical gap; only a critical `fail` is one, and it caps its tier at 49%.

## Contributing

1. Edit `checklist.yaml`, `troubleshooting.yaml`, or `glossary.yaml` directly — never the generated `.md` files.
2. Run `npm run build` (or the specific `build:*` script) to regenerate the corresponding Markdown and validate against the controlled vocabularies in `scripts/facets.js`.
3. Commit the `.yaml` change and its regenerated `.md` output together, in the same commit.

`scripts/generate-troubleshooting.js` cross-references every `checklist_items` id in `troubleshooting.yaml` against `checklist.yaml` live at build time and fails the build on anything that doesn't resolve — if you rename or move a checklist item, fix its references there rather than working around the check.

## The web console

```bash
cd web
pnpm install
pnpm dev
```

The `web/` app is pnpm-only (independent of this root project, which is npm) — see `web/README.md` for why and for how it's structured.

## The checklist package

`npm run build:package` builds `@nodesource/checklist`, the package that nsolid-plugin uses. It runs the web build, writes the package to `dist/package/` and packs it to `dist/nodesource-checklist-<version>.tgz`. It doesn't publish anything. Install the web app's dependencies first, with `pnpm --dir web install --frozen-lockfile`.

```bash
npm run build:package                            # the version in package.json
npm run build:package -- --version 0.1.0-dev.7   # a dev build; package.json stays as it is
```

The package holds the checklist module (`checklist.mjs`), the checklist as JSON (`checklist.json`), the decision pack (`pack.json`), the verdict schema, the web console (`web/dist/`), the three licenses and a README. To browse the checklist from it, run the module's `browse` command. It serves the web console on 127.0.0.1 and prints the URL as JSON:

```bash
node dist/package/checklist.mjs browse            # http://127.0.0.1:4717/
node dist/package/checklist.mjs browse --port 8080
```

The default port is fixed at 4717 because the console keeps ADR drafts in the browser's localStorage, which is per address: the same port finds the same drafts next time. If 4717 is taken, `browse` serves on a free port instead and adds a `warning` to its JSON output saying so. `--port` always wins and never falls back; `--port 0` picks any free port.

`browse` needs the `web/dist/` folder next to the module, so `node dist/checklist.mjs browse` (from `npm run build:module`) fails with `WEB_NOT_FOUND`.

The web build writes `web/dist/THIRD-PARTY-LICENSES.md`, the licenses of the packages it bundles (React), and the package build refuses a web build without it.

### Releasing

Set `version` in `package.json`, merge to `main`, and push the tag `v<version>` (`v1.0.0`). The `publish` workflow tests and builds the package, then stages it on npm through npm's trusted publishing, with no token and with a provenance attestation. The version is installable once a maintainer of `@nodesource` approves it with 2FA, under Staged Packages on npmjs.com or with `npm stage approve`: the trusted publisher may only stage, so nothing reaches npm without that approval. The tag must match `package.json`. The same tag deploys the web console to GitHub Pages (the `pages` workflow), at https://nodesource.github.io/sourcerer/. The `publish` workflow keeps the tarball as the run's `package` artifact, so if npm refuses it, a maintainer of `@nodesource` can publish that file by hand, with 2FA: `npm publish ./nodesource-checklist-<version>.tgz --access public`.

## License

The checklist's content, its decision pack and its code have different licenses. Together they are `MIT AND CC-BY-ND-4.0 AND CC-BY-4.0`.

- **Content**: [CC BY-ND 4.0](LICENSE-CONTENT) (`CC-BY-ND-4.0`). This covers `checklist.yaml`, `troubleshooting.yaml`, `glossary.yaml`, `id-renames.yaml` and `nodesource-capabilities.yaml`, the generated `CHECKLIST.md`, `TROUBLESHOOTING.md` and `GLOSSARY.md`, and the other documents in this repository.
- **Decision pack**: [CC BY 4.0](LICENSE-DECISION-PACK) (`CC-BY-4.0`). This covers the generated `adr-pack/`, the package's `pack.json`, and what the web console's decision forms produce from the same entries (Download ADR, Preview ADR and Copy for your agent), so teams may adapt the entries they import into their own ADRs.
- **Code**: [MIT](LICENSE). This covers `scripts/`, `schema/` and `web/`, and the code of the built module and web console.

The built module and the web console carry the checklist's content inside them. That content stays under CC BY-ND 4.0, except the ADRs and agent handoffs the decision forms produce, which are decision-pack content under CC BY 4.0.
