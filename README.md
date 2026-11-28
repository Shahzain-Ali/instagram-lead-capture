# Instagram Real Estate Lead Capture

An event-driven system that turns Instagram comments and DMs into qualified, stored leads — with a
grounded AI agent that answers from a database and hands off to a human before it can invent
anything.

Built on self-hosted n8n. Deployed on an always-on VM behind TLS for a demonstration business
(see [the note on the data](#a-note-on-the-data)), with webhook signature verification and
automatic token refresh.

---

## The problem

A comment on an Instagram post is **attention**, not a lead. It belongs to Instagram, it expires with
the post, and it tells the business nothing it can act on.

```
Public comment  ──►  Private conversation  ──►  Stored record
(Instagram's)        (shared)                   (the business's — permanent)
```

Three platform constraints shape every decision here:

| Constraint | Consequence |
|---|---|
| Property decisions take weeks | The buyer will not decide inside a chat session |
| A bot may send free-form DMs for **24 hours** only | The bot cannot wait for that decision |
| The 7-day `HUMAN_AGENT` window is for **humans only** | Only a person can follow up later |

So the success metric is not conversations held. It is **phone numbers captured inside the 24-hour
window**, with budget and intent recorded alongside.

---

## Architecture

![The complete workflow — 44 nodes in four sections](docs/workflow-overview.png)

Four sections, each labelled on the canvas itself so the diagram explains its own structure:
**ingress** → **comment branch** / **DM branch** → **shared tail**.

```
Instagram  ──►  Webhook (HMAC X-Hub-Signature-256 verified on raw bytes)
                  │
                  ▼  respond 200 immediately, then work
                Route Event ──┬── comment ──► listing lookup by media_id
                              │                 ├─ public reply
                              │                 └─ private reply DM (one per comment, enforced by Meta)
                              │
                              ├── DM ──────► lead + history + listing  ──►  AI Agent (grounded)
                              │                                               │
                              │                                               └─ handoff? → mute + Slack
                              └── other ───► logged, no action

Storage: Postgres — listings · leads · messages · app_meta
```

### Grounded generation — the rule the whole design turns on

> **The model owns the words. The data owns the facts.**

Prices, availability, sizes and agent names are injected from a fresh database read on every reply
and are never held by the model. The system prompt forbids stating any number or status absent from
the injected context.

In real estate a wrong answer is not poor UX — it is misrepresentation. *"Yes, it's still available"*
about a property sold two days ago damages the agency, not just the conversation.

Templates still win in four places, deliberately: the private reply (one shot, non-repeatable), the
handoff confirmation (it is a promise, so it must read identically every time), error fallbacks (the
AI may be the thing that failed), and anything legal.

### Guarantees live in code, not in the prompt

The model once returned `handoff_reason: "phone number captured"` with **no phone number** — which
muted the bot and lost the lead. The fix was not another prompt rule. It was a workflow guard that
refuses that write, plus a digit-count check that rejects anything under 10 digits.

A guarantee cannot live in a paragraph the model may skim.

### Why there are no tools and no vector memory

The AI Agent node has exactly three connections — a language model, a structured output parser, and
the assembled context. **No `ai_memory`. No `ai_tool`.** That is a decision, not an omission.

**Retrieval here is deterministic.** A comment arrives carrying `media.id`, which is an exact key
into the `listings` table. There is no judgement call for a model to make — so handing it a lookup
tool would add latency and cost, and introduce a failure mode that does not otherwise exist: *the
model decides not to call the tool and answers from memory instead.* In this domain that failure is
a fabricated price. Injecting the facts before inference makes it structurally impossible.

**Memory is the `messages` table, not an in-process buffer.** Every turn reads the last 10 messages
for that `igsid` and writes both sides back. That memory survives container restarts, host
migrations and version upgrades — this system was moved between hosts mid-project and every
conversation survived intact. An in-memory buffer would not have.

The right label for this is **grounded generation with structured output**, not an autonomous agent —
and the distinction is worth stating plainly rather than blurring.

> Tool-calling is the correct pattern when the model must *decide* what to fetch. That case exists in
> this project's roadmap — RAG over society guides, transfer process and financing rules, which
> `solution-design.md` §9 specifies as a tool the agent calls when needed. It is deliberately not
> used for structured data that an exact key already resolves.

---

## Data model

Four tables. Three reach the model; one never does.

| Table | Holds | Reaches the model? |
|---|---|---|
| `listings` | The inventory — price, size, floor, possession, instalment terms. Keyed by `listing_id` (ours, e.g. `BE-002`) and `media_id` (Instagram's post id) | ✅ as `SELECTED LISTING` and `LISTINGS` |
| `leads` | One row per person — state, qualification (budget, purpose, timeline, financing, phone), `turn_count`, handoff status | ✅ as `LEAD` |
| `messages` | Append-only conversation log — direction, text, intent | ✅ as `HISTORY`, last 10 |
| `app_meta` | Operational facts — the date the token clock started. **Never secrets** | ❌ used only by the token-refresh workflow |

The two keys on `listings` do different jobs: `media_id` answers *"which post was this comment on?"*,
and `listing_id` is the human-readable identifier that appears in the lead row and in Slack alerts.
A lead stores the second, never the first.

### How context is assembled

```
Get Lead ─────────────► leads      "who is this, and what do we already know?"
Get Selected Listing ─► listings   the one portion under discussion
Get Catalog ──────────► listings   the full inventory, capped at 10
Get History ──────────► messages   the last 10 turns, re-ordered oldest-first
                                    │
                          Build Context ──► AI Agent
```

This runs on the **DM branch only**. A comment is answered from a fixed template — calling a model
to produce a sentence that never varies would spend money and latency for nothing.

⚠️ Every Postgres read node sets **Always Output Data**. Postgres returns *zero items* where a
spreadsheet returns an empty one, and zero items end a branch silently — which would drop the first
message from every new customer, with no error anywhere.

---

## The four sections, close up

### 1 · Ingress — verify before anything costs anything

![Ingress section](docs/section-1-ingress.png)

The 200 goes out **before** any work happens. Meta retries a failed delivery for up to 36 hours, and
that backlog is indistinguishable from a runaway loop while you are debugging one.

Signature verification runs first, on the **raw bytes** — hashing re-serialised JSON never matches. A
forged request is rejected here, before it can reach OpenAI, send a DM, or create a lead.

### 2 · Comment branch — one shot, no retry

![Comment branch](docs/section-2-comment.png)

`media.id` resolves the listing by exact key. Then the branch splits three ways: the listing is sold
(public reply only), a human already owns the conversation (public reply only, different text), or
the normal path (public reply **and** a private reply DM).

**Meta allows exactly one private reply per comment.** There is no retry and no second chance — which
is why that message is a template with injected values, never model output.

### 3 · DM branch — grounded AI

![DM branch](docs/section-3-dm-ai.png)

Four database reads assemble CONTEXT before inference. The AI Agent has three connections: a model, a
structured output parser, and that context. No memory node, no tools — the reasoning is in
[Why there are no tools and no vector memory](#why-there-are-no-tools-and-no-vector-memory).

`Handed Off?` is the first gate: once a human owns the thread, the bot stops answering DMs entirely.

### 4 · Shared tail — one write path

![Shared tail](docs/section-4-tail.png)

Both branches converge on a single upsert, so a comment and a DM from the same person can never
overwrite each other's data. `Needs a Human?` decides whether a person is alerted.

The guards that matter live here in code, not in the prompt: a handoff claiming a captured phone
number is refused when no number exists, and anything under 10 digits is not treated as a number.

---

## What's in this repository

| File | What it is |
|---|---|
| `solution-design.md` | The engineering design — scope, data model, API contracts, security, deployment, and 42 numbered decisions with their reasons |
| `debugging-log.md` | **21 incidents** from the real build: the wrong diagnosis, the payload that settled it, and the transferable lesson |
| `meta-undocumented-findings.md` | 12 behaviours measured on Meta's API that its documentation does not state — each labelled by confidence |
| `domain-knowledge.md` | What a Pakistani property listing actually carries, sourced from the market's dominant portal |
| `workflow.sanitized.json` | The deployed workflow, 44 nodes, with every secret and instance id replaced by a placeholder |
| `.env.example` | Environment variables, with notes on what each one breaks if wrong |
| `self-hosted/` | Development compose (laptop) |
| `self-hosted/oracle/` | Production compose + Caddyfile (VM) |
| `node-configs/` | Copy-paste sources for the SQL and Code nodes |

---

## Running it

### Requirements

- A host that is **always on**. n8n is a long-running stateful process — it listens for webhooks, runs
  cron, and owns a database. Serverless platforms (Vercel, Netlify) cannot host it.
- Docker + Docker Compose
- A Postgres database, an OpenAI key, a Slack workspace, and a Meta app with Instagram Login

### Setup

```bash
cp .env.example .env && chmod 600 .env    # then fill it in
docker compose up -d
```

Import `workflow.sanitized.json` into n8n, then replace every `<<PLACEHOLDER>>`:

| Placeholder | Where it comes from |
|---|---|
| `<<META_VERIFY_TOKEN>>` | Any string you choose — it must match what you enter in Meta's dashboard |
| `<<WEBHOOK_PATH>>`, `<<WEBHOOK_ID>>` | Generated by n8n when you re-create the webhook node |
| `<<INSTAGRAM_ACCOUNT_ID>>` | Your Instagram professional account id |
| `<<SLACK_CHANNEL_ID>>` | The channel id (**not** the name — a name would additionally require `channels:read`) |
| `<<*_CREDENTIAL_ID>>` | Created in n8n. **Keep the credential names unchanged** — the nodes resolve them by name |

Finally, register the callback URL in Meta's dashboard **and** make the `subscribed_apps` call. Both
are required; the dashboard's field list alone does not subscribe anything.

### Credentials belong to whoever owns the accounts

Credentials are created in n8n by the account owner. This repository contains none, and the
placeholders are not an inconvenience to work around — they are the boundary.

---

## Production deployment

| Layer | Choice | Why not the obvious alternative |
|---|---|---|
| Host | Oracle Cloud Always Free VM (Ubuntu 24.04) | Free PaaS tiers sleep on inactivity, and a webhook that must answer whenever Meta calls cannot sleep |
| Edge | **Caddy** reverse proxy | Issues and renews the Let's Encrypt certificate itself — no certbot, no renewal cron, no reload hook to fail silently |
| Exposure | n8n bound to `127.0.0.1` | The editor and API are never publicly reachable. Caddy is the only public listener |
| Firewall | Ubuntu iptables **and** the cloud Security List | Two layers exist; opening one and not the other is the classic mistake |
| Monitoring | External uptime check + a global n8n error workflow | The error workflow only fires while n8n is alive. An external check is what catches the host being down |

### Honest limits

- The VM has **954 MB RAM** against n8n's documented 2 GB minimum; a 4 GB swap file covers the gap.
  Swap trades a crash for slowness — fine for a demo, not what should be promised to a client.
- No edge rate limiting yet.
- The n8n image is `:latest`, so a deploy can upgrade the version as a side effect. A client system
  should pin it.

---

## Things measured here that vendor documentation does not state

Each is labelled by confidence in `meta-undocumented-findings.md`. A few:

- **Instagram Login webhooks are signed with the Instagram app secret, not the Facebook App Secret.**
  Both are 32 characters and both live in the same dashboard; Meta's pages say only *"your app's App
  Secret"*. Measured on one account — so the verifier checks **both** and reports which matched.
- `/refresh_access_token` **rejects** the `Authorization` header and requires the token in the query
  string, unlike every other endpoint used here.
- Refreshing a token **does not appear to invalidate the previous one** — measured, undocumented, and
  explicitly **not** designed against.
- Meta sends both `x-hub-signature` (SHA1) and `x-hub-signature-256`.
- DM payloads carry **no username**; only comment payloads do.

The discipline matters more than the list: a measured behaviour is recorded as measured, never
promoted to fact because it was convenient.

---

## A note on the data

Bangash Residency is a demonstration business created for this project. The listings, prices and
conversations are fictional, and no property is offered for sale. No real society or development is
named anywhere — attaching invented prices to a real place would make every one of them a false
claim about somewhere that exists.

---

## License and author

Released under the [MIT License](LICENSE).

Built by **Shahzain Ali**, AI Automation Engineer · Founder, Agentive Solutions.
[Portfolio](https://shahzainaliportfolio-website-vert.vercel.app/) · [LinkedIn](https://www.linkedin.com/in/shahzain-ali1) · [YouTube](https://youtube.com/@SolutionsWithShahzain)
