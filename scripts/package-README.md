# @nodesource/checklist

NodeSource's production-readiness checklist for Node.js applications, as a package: the
checklist as JSON, a command-line module with the checklist built in, and a web console to
browse it locally. It needs Node.js 22.13 or later and has no dependencies.

This checklist is general engineering guidance, not legal advice. For what a law or standard
requires of you, read its text or ask counsel.

## What's in it

- `checklist.json`: the checklist document (sections, items, appendices and scope profiles).
  An item that applies only under a condition has the condition's sentence in `applies_if`
  and its id in `condition`, as the module's commands show them.
- `checklist.mjs`: one ES module with the checklist, its renamed ids and the troubleshooting
  guide built in. Run it with `node checklist.mjs <command>`, or as `nodesource-checklist
  <command>` once the package is installed.
- `pack.json`: the decision pack, in JSON-ADR v1, for `adrctl import`. Each entry's
  `source_uri` is `urn:nodesource:checklist-item:<id>` or `urn:nodesource:profile:<id>`.
- `schema/verdict-file.schema.json`: the JSON Schema of the results files that `score` reads.
- `web/dist/`: the web console, a static app that `browse` serves.

## Commands

Each command prints one JSON object on stdout, or writes it to the file that `--out <file>`
names. An error goes to stderr as one JSON object, `{ "error": { "code", "message" } }`.
The exit code is 0 on success, 1 when the input is rejected, 2 for a usage error and 3 for
an internal error.

- `version`: the checklist, schema, scoring-model and package versions.
- `applicability-questions`: one question for each condition that limits some items.
- `applicable --facts <file>`: the items in scope for the answers in the facts file. It also
  takes `--fields`, `--section` and `--nsolid-verifiable`.
- `score --facts <file> --results <file or directory>`: checks the verdicts and scores them.
- `changed --hashes <run.json>`: the items added, removed or changed since an earlier run.
- `get <id>...`: items in full. An old id resolves to the item's current id.
- `symptom [<query>]`: troubleshooting symptoms and the checklist items they draw on.
- `browse [--port <port>]`: serves the web console on 127.0.0.1 and prints its URL. The
  default port is 4717, so ADR drafts, which the console keeps in the browser per address,
  are there next time. When 4717 is taken, `browse` uses a free port and its output has a
  `warning` that says so. `--port` never falls back, and `--port 0` picks any free port.
  Ctrl-C stops it.

## License

The checklist's content, its decision pack and its code have different licenses, so the
package's license is `MIT AND CC-BY-ND-4.0 AND CC-BY-4.0`. All three are © NodeSource.

- Checklist content: [CC BY-ND 4.0](LICENSE-CONTENT) (`CC-BY-ND-4.0`). This covers
  `checklist.json`, and the checklist content that `checklist.mjs` and `web/dist/` carry
  inside them, except the decision-pack content below.
- Decision pack: [CC BY 4.0](LICENSE-DECISION-PACK) (`CC-BY-4.0`). This covers `pack.json`,
  and what the web console's decision forms produce from the same entries (Download ADR,
  Preview ADR and Copy for your agent): you may adapt its entries, as importing them into
  your own ADRs does, with credit to NodeSource.
- Code: [MIT](LICENSE). This covers the code in `checklist.mjs` and `web/dist/`, and
  `schema/verdict-file.schema.json`.
- Third-party code: the web console bundles React (`react`, `react-dom` and `scheduler`),
  under their own MIT licenses. Their notices are in `web/dist/THIRD-PARTY-LICENSES.md`.
