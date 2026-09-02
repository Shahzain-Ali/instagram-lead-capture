# v2 Implementation Plan — Instagram Real Estate Lead Capture

**Status:** Superseded by execution, kept as historical record. Every task below was built and tested,
but two things changed along the way that this file still describes the old way — flagged inline
rather than silently rewritten. **`solution-design.md` is the canonical current state; this file is
the plan as it stood on 2026-08-18.**
**Created:** 2026-08-18
**Parent document:** [`solution-design.md`](./solution-design.md) — scope, data model and API contracts live there
**Incident record:** [`debugging-log.md`](./debugging-log.md)

> This plan covers the work between "v1 is done" and "v2 is done". It does not restate the solution
> design — where a decision already exists there, this file points at it instead of copying it.

> ⚠️ **Synced 2026-08-24 against `solution-design.md`.** Two design changes happened after this plan
> was written and are **not** reflected in the task descriptions below: (1) the data store moved from
> Google Sheets to Supabase Postgres (`solution-design.md` §4, Decision 23) — every "Sheets" reference
> below describes the pre-migration design; (2) the handoff mute became **per-channel**, not global
> (`solution-design.md` §8, Decision 35) — Task 13a below describes the earlier, incorrect global
> version. Do not build against either as written here.

---

## Table of Contents

1. [Blocking Context](#1-blocking-context)
2. [Phase 0 — Migration to Self-Hosted](#2-phase-0--migration-to-self-hosted)
3. [Phase 1 — Error Workflow](#3-phase-1--error-workflow)
4. [Phase 2 — v2 Intelligence Layer](#4-phase-2--v2-intelligence-layer)
5. [Data Model Changes](#5-data-model-changes)
6. [Credentials Required](#6-credentials-required)
7. [Test Plan](#7-test-plan)
8. [Definition of Done](#8-definition-of-done)
9. [Open Questions](#9-open-questions)
10. [Decision Log — 2026-08-18](#10-decision-log--2026-08-18)

---

## 1. Blocking Context

The n8n Cloud 14-day trial has ended. This is not a soft limit — it stops execution entirely.

**Evidence — execution 91, 2026-08-18:**

```
status: error
lastNodeExecuted: "Instagram Webhook"
error: "Your trial has ended. Upgrade now to keep automating"
```

The trigger fires and the execution is created, but n8n blocks the run at its pre-execute hook. Every
node after the trigger is skipped.

**What still works on the expired trial** (all verified 2026-08-18):

| Capability | State |
|---|---|
| MCP read and write | ✅ |
| Publish / activate a workflow | ✅ |
| Webhook receives requests (HTTP 200, execution created) | ✅ |
| Workflow export | ✅ |
| **Workflow execution** | ❌ **Blocked** |

Every v2 task requires live execution, so **Phase 0 blocks everything else.**

---

## 2. Phase 0 — Migration to Self-Hosted

**Goal:** the same two workflows running on self-hosted n8n, reachable by Meta, with the official MCP
connected to Claude Code — at zero cost.

### Why self-hosted and not a paid plan

| Option | Cost | Chosen |
|---|---|---|
| n8n Cloud Starter | €20/month, 2,500 executions ([n8n pricing](https://n8n.io/pricing/), Official, 2026-08-18) | ❌ |
| **Self-hosted Community Edition + ngrok** | **Free**, no execution limit | ✅ |

Three reasons beyond cost:

1. **It is already planned content.** `n8n-webhooks-and-mcp-plan.md` reserves Lesson 03 for
   self-hosted Docker. This work becomes a video.
2. **It adds a resume line that does not exist yet** — self-hosted deployment with tunnelled webhook
   ingress is infrastructure work, and the current resume has none.
3. **It answers the security concern about MCP.** See below.

### The MCP security position

The third-party `n8n-mcp` server has been removed from the Claude Code config (2026-08-18). Only the
official server remains.

| | Third-party MCP | Official instance-level MCP |
|---|---|---|
| Whose code | A community npm package | n8n's own |
| API key handling | Passed to that package | None — OAuth |
| Where it runs | Locally, but calls out | Inside the n8n instance itself |
| On self-hosted | — | Data never leaves the machine |

> *"On self-hosted instances, you can also manage MCP settings using environment variables"* — and it
> can be switched off with `N8N_DISABLED_MODULES=mcp`, which shows it is a built-in module rather than
> an add-on. [n8n docs](https://docs.n8n.io/connect/connect-to-n8n-mcp-server/) — **Official**, 2026-08-18.

⚠️ Some blogs state a minimum of "v2.18.4+". That number is **not** in n8n's docs. Pulling the latest
Docker image makes the question moot — do not quote the number.

### Steps

| # | Step | Verification |
|---|---|---|
| 0.1 | Install / verify Docker on the machine | `docker --version` returns a version |
| 0.2 | Run n8n container with a **named volume** for persistence | Editor opens at `localhost:5678` |
| 0.3 | Claim the **ngrok static domain** and point it at port 5678 | The `*.ngrok-free.app` URL opens the n8n editor |
| 0.4 | Enable **instance-level MCP** in n8n settings | Connection panel shows the server URL |
| 0.5 | Register that URL with Claude Code, complete OAuth | `List my n8n workflows` returns the real list |
| 0.6 | Export both workflows from Cloud, import into local | Both appear on the local instance |
| 0.7 | Recreate credentials — Header Auth, Google Sheets OAuth, OpenAI | Each node shows a credential attached |
| 0.8 | Update Meta **Callback URL** to the ngrok domain, re-verify | Green tick in the Meta dashboard |
| 0.9 | Re-run the subscribe call | `{"success": true}` |
| 0.10 | End-to-end test — one comment, one DM | Correct replies · Leads row written · `Ignored Event` hits present |

### Known constraints of this setup

| Constraint | Consequence |
|---|---|
| Webhook only works while the laptop is on | Fine for development and recording; not a 24/7 client system |
| ngrok free: 20k requests/month, 1GB transfer, 3 endpoints ([ngrok pricing](https://ngrok.com/pricing), Official, 2026-08-18) | Far above testing volume |
| ngrok free static domain: **1 per account**, fixed across restarts ([ngrok blog](https://ngrok.com/blog/free-static-domains-ngrok-users), Official) | Meta's callback URL is set once and never changes again |
| Credentials do not transfer with a workflow export | Step 0.7 is manual and cannot be skipped |

> ⚠️ **Lesson 01 and Lesson 02 both describe n8n Cloud.** After this migration the author's own setup
> differs from what those lessons teach. The lessons stay as they are — the Cloud path is still what
> most viewers use — but Lesson 03 of the `n8n Webhooks & MCP` book must cover the self-hosted path,
> and the difference should be named on camera rather than glossed over.

---

## 3. Phase 1 — Error Workflow

**Solution Design task 17.** Built before v2 deliberately, not after.

**Why first:** v2 introduces an AI call, a second Sheets read, and a state machine. Each can fail
quietly. Without a global error handler, every v2 debugging session starts with "did it even run?"
This node pays for itself in the first week.

### Design

A **separate** workflow containing an **Error Trigger** node, set as the `errorWorkflow` in the main
workflow's settings.

```
Error Trigger  ──►  Format message  ──►  Slack alert
                    workflow name · node name · error message
                    · execution URL · timestamp
```

n8n offers two patterns — a shared error workflow, or an Error Trigger inside the same workflow. A
**separate** workflow is chosen so the same handler can serve every future workflow, and so an error
in the main flow cannot take the handler down with it.

| Verification | Expected |
|---|---|
| Break the Instagram token, send a DM | Slack message naming `Send DM Reply` and the error |

---

## 4. Phase 2 — v2 Intelligence Layer

Five tasks, in dependency order. Each is verified before the next begins.

### Build order and why

```
10. Conversation state  ─────►  everything else reads it
     │
     ├─► 13a. Handoff mute      (cheap, needs only state)
     │
     └─► 11. Grounded AI  ─────►  12. Qualification  ─────►  13b. Handoff triggers
                                                                   │
                                                                   └─► 14. Slack alerts
```

---

### Task 10 — Conversation State (read-before-write)

> ⚠️ **Superseded.** This task is written against Google Sheets (`Get Sheet` / `appendOrUpdate`).
> The store actually used is Supabase Postgres — `Get Lead` (SQL read) → `Merge Lead Data` (Set,
> same preserve-if-empty logic) → `Save Lead` (atomic SQL upsert). The read-before-write *principle*
> below is what was built; the Sheets mechanics are not. See `solution-design.md` §4, Decision 23.

**Fixes Known Limitations #1, #2 and #4** in `solution-design.md` §14b.

**The bug being fixed:** `Save Lead` uses `appendOrUpdate`, which writes every mapped column. On the
DM path `listing_id` is empty, so it erases the value written by the comment path.

Observed live: execution 67 wrote `listing_id: BT-A5-5M-002`; execution 73 replaced it with `""`.

**Design — insert a read before the write:**

```
… ──►  Get Lead (Sheets read, filter igsid)  ──►  Merge Lead Data (Set)  ──►  Save Lead
              alwaysOutputData: true                preserve-if-empty logic
```

Merge rule, applied per field:

```
new value is empty  →  keep the existing value
new value is present →  overwrite
first_seen           →  write only when the row did not exist
```

| Verification | Expected |
|---|---|
| Comment on a listing, then send a DM as the same user | `listing_id` survives · `first_seen` unchanged · `last_message_at` updated |

---

### Task 13a — Handoff Mute

> ⚠️ **Superseded.** The design below mutes **everything** for a handed-off `igsid`, including the
> public comment reply. That shipped, then was found wrong: a public comment left unanswered is
> visible to everyone reading the post. The mute was corrected to be **per-channel** — DM silent,
> private reply skipped, but the public reply still sends, with its text changed to *"Our team is
> already in touch with you."* See `solution-design.md` §8 and Decision 35.

Cheap, and it belongs immediately after state exists.

```
DM branch  ──►  Get Lead  ──►  Handed Off?  ──┬── true  ──►  Bot Silent (NoOp)
                                              └── false ──►  continue
```

| Verification | Expected |
|---|---|
| Set a row's `status` to `handed_off` by hand, then send a DM | No reply · execution ends at `Bot Silent` |

---

### Task 11 — Grounded AI Agent

**The rule is in `solution-design.md` §7 and does not change:** the model owns the words, the data
owns the facts.

**Design:**

```
Build CONTEXT (Set)  ──►  AI Agent  ──►  Send DM Reply
       │
       ├── LISTING      ← Find Listing row (fresh, never cached)
       ├── LEAD         ← Get Lead row: what is already known
       ├── HISTORY      ← last N messages from the Messages tab
       └── RULES        ← static system prompt
```

**System prompt must carry, at minimum:**

1. Never state a number, price, status or commitment absent from the CONTEXT block
2. Never negotiate price — hand off instead
3. Ask for the phone number by roughly turn 5
4. Keep replies short — this is an Instagram DM, not an email
5. When unsure, say the team will check, and hand off

**Model:** a small, cheap model is sufficient — this is classification and short replies, not
reasoning. ⚠️ Confirm the current model name and price at build time rather than trusting a name
written here weeks earlier.

| Verification | Expected |
|---|---|
| 20 real messages, mixed | The model never states a number or status that is not in CONTEXT |
| Ask "what's the price?" on a listing whose row was edited | The new price is used, with no workflow change |

---

### Task 12 — Qualification Extraction

Six fields, from `solution-design.md` §1: `budget` · `purpose` · `area_pref` · `timeline` ·
`financing` · `phone`.

**Design:** a structured output parser on the agent, returning both the reply and the extracted
fields in one call — not a second model call.

```json
{
  "reply": "…",
  "intent": "price | booking | location | info | complaint | other",
  "extracted": { "budget": null, "purpose": "buy", "phone": null },
  "handoff": false,
  "handoff_reason": null
}
```

Extracted fields flow into the same **preserve-if-empty** merge from Task 10, so a later message can
never blank an earlier answer.

| Verification | Expected |
|---|---|
| "I'm looking to buy, budget around 3 crore" | `purpose: buy` · `budget` captured · other fields untouched |
| A later message with no budget mentioned | `budget` still holds the earlier value |

---

### Task 13b — Handoff Triggers

All 8 triggers are already specified in `solution-design.md` §8 — they are not redesigned here.

**Design:** the agent returns `handoff: true` with a reason; the workflow then writes
`status = handed_off`, sends the Slack alert, and sends the customer the fixed handoff template.

> The handoff confirmation stays a **template**, never AI-written. It is a promise, and a promise must
> read identically every time.

| Verification | Expected |
|---|---|
| "Can you reduce the price?" | Handoff fires · bot does not negotiate · Slack alert · bot then silent |
| Give a phone number | Handoff fires · `phone` saved · Slack alert |

---

### Task 14 — Slack Alerts

Two alert types, deliberately separated so one cannot drown the other.

| Alert | Trigger | Contents |
|---|---|---|
| 🔥 **Hot lead** | Handoff fired | Username · listing · what is known · what they said · Sheet link |
| 🚨 **System** | Error workflow (Phase 1) | Workflow · node · error · execution link |

> ⚠️ **Do not alert on every lead.** 50 notifications a day and the client mutes the channel — then
> the hot lead is missed too. This is why qualification (Task 12) comes before alerting.

**Why Slack over Telegram/WhatsApp:** Slack is what teams actually use for lead alerts; WhatsApp and
Telegram are customer-facing channels ([Pabbly](https://www.pabbly.com/notify-your-team-about-new-instagram-leads-on-slack/) ·
[OrbitForms](https://orbitforms.ai/blog/instant-lead-alerts-to-slack) — **Directional**, vendor blogs;
no independent survey found). It is also one node, and swappable.

---

## 5. Data Model Changes

> ⚠️ **Superseded.** This section describes new spreadsheet tabs. The store is Supabase Postgres —
> the canonical schema (`listings`, `leads`, `messages`, `app_meta` tables) is `solution-design.md`
> §4. Kept below only as the record of what was originally planned.

Additions to the existing spreadsheet — nothing is removed.

### New tab — `Messages`

Required by Task 11 for conversation history.

```
timestamp | igsid | direction (in/out) | text | intent
```

Append-only. The agent reads the last N rows for that `igsid`.

### `Leads` tab — columns now actually written

| Column | v1 | v2 |
|---|---|---|
| `igsid` · `username` · `source` · `listing_id` · `status` | ✅ written | preserved correctly |
| `first_seen` | ⚠️ overwritten every time | written once |
| `intent` · `budget` · `purpose` · `area_pref` · `timeline` · `financing` · `phone` | headers only | **written by Task 12** |
| `turn_count` | header only | incremented per inbound message |
| `handed_off_at` · `agent` | headers only | **written by Task 13b** |

---

## 6. Credentials Required

> ⚠️ **Superseded** — Google Sheets OAuth2 was never used past this planning stage; Postgres replaced
> it before Task 10 was built. Slack also ended up using a bot token + channel id, not an Incoming
> Webhook URL (Decision 29). Current credential list: `solution-design.md` §11.

| Credential | Purpose | Status |
|---|---|---|
| Header Auth — Instagram token | All Graph API calls | Exists; must be recreated on the local instance |
| Google Sheets OAuth2 | Listings, Leads, Messages | Exists; must be recreated |
| **OpenAI API** | Task 11 | Key held by the author — to be added |
| **Slack** — Incoming Webhook URL | Task 14 | ⬜ Not created yet |

---

## 7. Test Plan

Extends `solution-design.md` §12. v1 tests are re-run after migration; v2 adds its own.

| # | Test | Phase |
|---|---|---|
| T1–T8 | Re-run all v1 tests on the local instance | 0 |
| T12 | Break the token, send a DM | 1 — Slack system alert |
| T13 | Comment then DM as the same user | 10 — `listing_id` survives |
| T14 | Manually set `handed_off`, then DM | 13a — bot silent |
| T15 | 20 mixed messages | 11 — no ungrounded facts |
| T16 | Edit a price in the sheet, then ask about it | 11 — new price used |
| T17 | "Budget 3 crore, looking to buy" | 12 — fields extracted |
| T18 | A later message with no budget | 12 — earlier value preserved |
| T19 | "Can you reduce the price?" | 13b — handoff, no negotiation |
| T20 | Give a phone number | 13b + 14 — handoff, saved, alerted |

---

## 8. Definition of Done

| Phase | Done means |
|---|---|
| **0** | Both workflows run locally · Meta callback verified on the ngrok domain · official MCP connected · T1–T8 re-pass |
| **1** | T12 passes — a broken token produces a Slack message naming the node |
| **2** | T13–T20 all pass · across 20 real messages the agent never states an ungrounded fact · handoff mutes the bot |

---

## 9. Open Questions

| # | Question | Blocks | Status |
|---|---|---|---|
| 1 | Which OpenAI model, at what current price? | Task 11 | ⬜ Confirm at build time — do not trust a name written here in advance |
| 2 | How many history messages should CONTEXT carry? | Task 11 | ⬜ Start at 10, tune from real transcripts |
| 3 | Are the two NAR figures accurate on NAR's own site? | Video script | ⬜ Carried over from `solution-design.md` §15 |
| 4 | Does the Meta app's "Webhook Subscription" column replace the `subscribed_apps` call? | Lesson 01 accuracy | ✅ **Resolved.** No — the `subscribed_apps` call is mandatory regardless of dashboard field state. See `meta-undocumented-findings.md` finding #8 |

---

## 10. Decision Log — 2026-08-18

| # | Decision | Rationale |
|---|---|---|
| 14 | Migrate to self-hosted Docker rather than pay for n8n Cloud | Free, no execution cap, already planned as Lesson 03 content, and adds infrastructure work to the resume |
| 15 | ngrok with its free static domain for webhook ingress | One fixed URL, free; Meta's callback is configured once. No domain purchase needed |
| 16 | Third-party `n8n-mcp` server removed; official instance-level MCP only | On self-hosted, data never leaves the machine and the code is n8n's own |
| 17 | v2 before production hardening | The target role is AI-focused; without the AI layer the project is a template-sending webhook. HMAC and token refresh are small and bolt on later without rework |
| 18 | The error workflow is built **before** v2, not with production | v2 introduces three new silent-failure surfaces. This is debugging infrastructure, not polish |
| 19 | Error handling lives in a **separate** workflow | Reusable across every future workflow, and it cannot be taken down by the failure it is meant to report |
| 20 | Slack for alerts, not Telegram or WhatsApp | Slack is the team-alert channel in practice; the others are customer-facing. One node, swappable |
| 21 | Qualification (Task 12) ships before alerting (Task 14) | Alerting on unqualified leads trains the client to mute the channel |

---

*Scope changes are made in `solution-design.md` §2 first, then here, then built.*
