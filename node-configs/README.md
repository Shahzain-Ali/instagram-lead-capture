# Node Configs — copy-paste sources

These files exist because copying a query out of a chat window adds stray leading
spaces, and an n8n expression with the wrong whitespace fails silently.

Each file is the exact value from a working export
(`self-hosted/backup-20260821-192731.json`). Open the file, select all, copy.

| File | Goes into |
|---|---|
| `save-lead.query.sql` | **Save Lead** → Query |
| `save-lead.query-parameters.txt` | **Save Lead** → Options → Query Parameters |
| `needs-a-human.condition.txt` | **Needs a Human?** → condition, left value |
| `verify-signature.code.js` | **Verify Signature** → JS Code |

## Save Lead

| Setting | Value |
|---|---|
| Node type | Postgres |
| Credential | `Postgres account` |
| Operation | Execute Query |
| Options → Output Large-Format Numbers As | Numbers |

Wiring: `Merge Lead Data` → `Save Lead` → `Needs a Human?`

## Needs a Human?

| Setting | Value |
|---|---|
| Node type | If |
| Left value | see `needs-a-human.condition.txt` |
| Operator | String → is equal to |
| Right value | `handed_off` |

Wiring: `Save Lead` → `Needs a Human?` → *(true branch)* → `Alert Team`.
The false branch stays empty.

> This node used to be called `Handoff?`, which sat one letter away from
> `Handed Off?` — a different node, in a different place, doing a different job.
> Two nodes at the same canvas coordinates and near-identical names cost a
> deleted connection and a silenced alert. The name is deliberate now.
