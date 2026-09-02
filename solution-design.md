# Solution Design — Instagram Real Estate Lead Capture

**Status:** v2 complete · deployed to production 2026-08-31 · **Last updated:** 2026-09-01
**Author:** Shahzain Ali Bangash
**Created:** 2026-08-14
**Domain:** Real Estate (locked)
**Platform:** Meta Instagram Platform API — *Instagram API with Instagram Login* (`graph.instagram.com`)
**Runtime:** n8n **self-hosted** (Docker) on an **Oracle Cloud VM**, behind a Caddy reverse proxy with a Let's Encrypt certificate — see the runtime history below.
**Document type:** Internal engineering design. This is a planning artifact, not course
documentation — it deliberately does not follow the lesson blueprint in `documents-standard.md`.

### Runtime history

Two moves got here, and both are kept on the record because each was forced by a different limit:

| Date | Runtime | Why it moved |
|---|---|---|
| → 2026-08-18 | n8n **Cloud** | 14-day trial ended — execution blocked entirely |
| 2026-08-18 → 08-31 | **Laptop**, Docker + static **ngrok** domain | Free, no execution cap. Good enough to build and test on; **not** production — the webhook only existed while the laptop was awake |
| 2026-08-31 → | **Oracle Cloud VM**, Docker + Caddy + DuckDNS | Always-on. See §11b |

The laptop setup is not obsolete: it is still the development environment, and its compose file lives
at `self-hosted/docker-compose.yml` alongside the production one in `self-hosted/oracle/`.

> **Purpose of this document.** It fixes scope before code. Every idea that arrives mid-build gets
> checked against §2 — if it is in the OUT list, it does not get built. This is the control that was
> missing on the Aviation project.

---

## Table of Contents

1. [Problem Statement](#1-problem-statement)
2. [Scope](#2-scope)
3. [Version Split](#3-version-split)
4. [Data Model](#4-data-model)
5. [Event Flow](#5-event-flow)
6. [API Contracts](#6-api-contracts)
7. [Grounded Generation — the Anti-Hallucination Rule](#7-grounded-generation--the-anti-hallucination-rule)
8. [Human Handoff](#8-human-handoff)
9. [RAG — Where It Belongs](#9-rag--where-it-belongs)
10. [Error Matrix](#10-error-matrix)
11. [Security](#11-security)
11b. [Production Deployment](#11b-production-deployment)
12. [Test Plan](#12-test-plan)
13. [Definition of Done](#13-definition-of-done)
14. [Instagram Account Setup](#14-instagram-account-setup)
14b. [Known v1 Limitations](#14b-known-v1-limitations)
15. [Open Questions](#15-open-questions)
16. [Decision Log](#16-decision-log)
17. [Sources](#17-sources)

---

## 1. Problem Statement

A comment on an Instagram post is **attention**, not a lead. It belongs to Instagram, it expires with
the post's relevance, and it tells the business nothing actionable.

A **lead** is attention plus identity plus intent, stored somewhere the business owns.

The single job of this system:

```
Public comment  ──►  Private conversation  ──►  Stored record
(Instagram's)        (shared)                   (the business's — permanent)
```

### The constraint that drives every design decision

| Fact | Consequence |
|---|---|
| Property decisions take weeks | The buyer will not decide inside a chat session |
| The bot can send free-form DMs for only **24 hours** | The bot cannot wait for that decision |
| A human agent gets **7 days** via the `HUMAN_AGENT` tag — humans only, not bots | Only a human can follow up later |

**Therefore the system's success metric is not conversations held. It is phone numbers captured
inside the 24-hour window.** Every message the bot sends must move toward that.

```
BAD:  "the bot answered 50 questions"
GOOD: "the bot captured 12 phone numbers with budget and area recorded"
```

### Why real estate

| Signal | Value | Confidence |
|---|---|---|
| Social media is agents' #1 source of quality leads | 39% (vs CRM 23%, MLS 17%) — NAR 2025 Technology Survey | **Measured, secondary citation** — not yet confirmed on NAR's own site |
| Agents using Instagram for lead generation | 65% (Facebook 89%, YouTube 32%) — NAR *Real Estate in a Digital Age* 2025 | **Measured, secondary citation** |
| Pakistan — cost per click targeting DHA Lahore investors | PKR 40+ | **Directional** (agency blog) |

> The PKR 40+ CPC is the commercial argument: dealers are already spending money per click. Capturing
> someone who *already commented* costs nothing by comparison.
>
> ⚠️ **Before any of these figures is spoken on camera**, the two NAR numbers must be confirmed on
> NAR's own site. They are currently sourced from blogs citing NAR.

---

## 2. Scope

### IN

| # | Item |
|---|---|
| 1 | Webhook receive + `hub.challenge` verification handshake |
| 2 | Public reply to a comment |
| 3 | Private reply DM to a commenter |
| 4 | Reply to an inbound direct DM |
| 5 | Loop guard — `parent_id` (comments) and `is_echo` (DMs) |
| 6 | Listing resolution — `media.id` → listing record |
| 7 | Grounded AI conversation (v2) |
| 8 | Lead qualification — 6 fields (v2) |
| 9 | Human handoff with bot mute (v2) |
| 10 | Slack alerts — hot lead and system failure (v2) |
| 11 | HMAC `X-Hub-Signature-256` verification (prod) |
| 12 | Token auto-refresh (prod) |
| 13 | Global error workflow (prod) |
| 14 | RAG over unstructured area/process knowledge (Phase 5, optional) |

### OUT — these will not be built in this project

| # | Item | Reason |
|---|---|---|
| 1 | Publishing posts/reels to Instagram | Different product surface and permissions |
| 2 | Story replies and mentions | Different webhook fields — a later version |
| 3 | Multi-account / multi-client dashboard | Requires Tier 3 App Review + Business Verification |
| 4 | Payments or booking transactions | Separate system |
| 5 | Voice or image message handling | Text is sufficient |
| 6 | Meta App Review submission | Tier 2 (Instagram Testers) covers the demo and first clients |
| 7 | Automated follow-up after 24 hours | Adds Wait nodes and scheduling state for ~30% more build; also disallowed for bots outside the window. Human handoff covers it |
| 8 | Price negotiation by the bot | Deliberate — this is the agent's job and the bot must never do it |

---

## 3. Version Split

### v1 — Transport Layer (no AI at all)

**Goal:** an event arrives, the correct reply goes out, a lead row is written.

| # | Task |
|---|---|
| 1 | Publish the workflow (it currently has `activeVersionId: null`) |
| 2 | Reproduce and identify the real DM failure |
| 3 | Add a fallback output to `Route Event` |
| 4 | `media.id` → Listings sheet lookup |
| 5 | Public comment reply (template) |
| 6 | **Private reply DM** (template + injected listing) — this node does not exist yet |
| 7 | DM reply (template) — proves the 24-hour path |
| 8 | Write lead row to Sheets |
| 9 | Error output on every HTTP node |

> **Why no AI in v1.** If AI is introduced before the transport layer is proven, a failure cannot be
> attributed — API problem or model problem? Fix the pipe first, then put water through it.

### v2 — Intelligence Layer

| # | Task |
|---|---|
| 10 | Conversation state in the Leads sheet |
| 11 | Grounded AI agent — facts injected, never memorised |
| 12 | Qualification extraction — 6 fields |
| 13 | Handoff triggers + bot mute |
| 14 | Slack alerts (hot lead, system error) |

### Production — Hardening

| # | Task |
|---|---|
| 15 | HMAC `X-Hub-Signature-256` verification |
| 16 | Token auto-refresh via n8n Data Table |
| 17 | Global error workflow |
| 18 | Rate-limit backoff and retries |
| 19 | Sanitize and publish to GitHub |
| 20 | Resume update |

### Phase 5 — Optional

| # | Task |
|---|---|
| 21 | RAG over society guides, transfer process, financing policy, FAQs — as an agent tool |

---

## 4. Data Model

Storage: **Supabase (Postgres)** — three tables in the `public` schema.

> ⚠️ **Changed 2026-08-19.** This started on Google Sheets, because the client can open a sheet and
> it *is* part of the deliverable. Two things ended that: `appendOrUpdate` is read-then-write, so two
> DMs arriving together could overwrite one another, and every turn cost four separate Sheets reads.
> Postgres fixes both — the upsert is atomic, and the reads collapse into two queries.
> The client-visibility argument still stands and is unresolved: a sheet is readable by the business,
> a database is not. That is a real loss, taken deliberately.

### Table `listings` — reference data, maintained by hand

| Column | Type | Note |
|---|---|---|
| `listing_id` | text 🔑 | Human-readable key, e.g. `BE-001` |
| `media_id` | text, unique, nullable | The Instagram post. **NULL, never `''`** — two empty strings collide on a unique index, two NULLs do not |
| `title` | text | |
| `type` | text | `portion`, `house` |
| `area` | text | City / locality |
| `location_detail` | text | Project + floor, e.g. `Bangash Residency - 1st Floor` |
| `size` | text | Carries its unit inline — `"5 Marla"` |
| `beds` / `baths` | integer | |
| `price` | bigint | PKR, whole rupees. **The bot states this number** |
| `possession` | text | `Ready to Move` / `Under Construction` |
| `status` | text | `available` \| `sold`. Gates the private reply |
| `features` / `agent` | text | |
| `down_payment` / `installment_monthly` | bigint | NULL = instalments not offered on this portion |
| `installment_months` | integer | |

### Table `leads` — one row per person; state and qualification together

| Column | Written when |
|---|---|
| `igsid` | 🔑 primary key — first contact |
| `username` | From the comment payload — **absent on DM payloads**, so DM-only leads stay unnamed |
| `first_seen` / `last_message_at` | timestamptz, every event |
| `source` | `comment` \| `dm` |
| `listing_id` | FK → `listings`, `on delete set null`. From the media lookup, or from the floor the customer names in a DM |
| `intent` | AI |
| `budget` / `purpose` / `area_pref` / `timeline` / `financing` | AI extraction. `purpose` holds exactly one value, `buy` |
| `phone` | ⭐ the win condition |
| `turn_count` | integer |
| `status` | `active` \| `handed_off` |
| `handoff_reason` | Why a human is needed |

> Leads and conversation state are deliberately **one table**, not two. Splitting them would add a
> second lookup on every event with no benefit.

### Table `messages` — append-only log

`id (bigserial) | igsid | direction (in/out) | text | intent | created_at`

### Table `app_meta` — operational facts, never secrets

`key (text) | value (text) | updated_at (timestamptz)`

One row today: `instagram_token_refreshed_at`. It holds the **date** the 60-day token clock started —
nothing more. The token itself stays in n8n's encrypted credential store; a date is not a secret, and
keeping only the date is what makes the automated refresh possible without downgrading where the
secret lives. RLS on, no policies, like the rest.

### Indexes

| Index | Serves |
|---|---|
| `listings (media_id)` | `Find Listing`, on every comment |
| `listings (status)` | the catalogue read |
| `messages (igsid, created_at desc)` | `Get History` — the newest 10 of one conversation |
| `leads (status)` | leads that need a human |

### Row Level Security

RLS is **enabled on all three tables with no policies at all.**

Supabase exposes every table through PostgREST using the project's public anon key. `leads` holds
customer phone numbers, so without RLS anyone holding that key could read them. With RLS on and no
policy written, anon and authenticated roles get nothing. n8n connects over Postgres as the
`postgres` role, which bypasses RLS, so the workflow is unaffected.

### Connecting n8n to Supabase

| Setting | Value |
|---|---|
| Host | `aws-0-<region>.pooler.supabase.com` — **Session pooler**, not the direct host |
| User | `postgres.<project-ref>` |
| Port | `5432` |
| Ignore SSL Issues | ON |

⚠️ The direct host `db.<ref>.supabase.co` resolves to **IPv6 only** and is unreachable from a
typical Pakistani home connection. Supabase's own docs list the Session pooler as the option for
*"IPv4-only networks requiring persistent connections"*
([Official](https://supabase.com/docs/guides/database/connecting-to-postgres)).

✅ **Certificate verification is on as of 2026-08-24.** Supabase's CA (`prod-ca-2021.crt`) is mounted
read-only at `/certs` and pointed at with `NODE_EXTRA_CA_CERTS`, and **Ignore SSL Issues is off**.

⚠️ **Corrected 2026-08-24.** This section previously said the fix was to use `verify-full`. **n8n's
Postgres credential has no such mode** — its SSL field offers only Allow, Disable and Require, and
there is no field for a CA certificate at all. The CA therefore goes one level down, to Node itself.

What that buys is TLS with **certificate-chain and hostname verification**, which is what
`verify-full` means in practice — but it is not that Postgres mode, and calling it that would be
wrong. Measured from inside the container:

```
TLS handshake  : succeeded with rejectUnauthorized: true
server cert CN : *.pooler.supabase.com
issuer CN      : Supabase Intermediate 2021 CA
```

---

## 5. Event Flow

```
POST /webhook/instagram-webhook
      │
      ▼  [prod] HMAC X-Hub-Signature-256 verify ── fail ─► drop, no response body
      │
Respond 200 "EVENT_RECEIVED"            ← immediately, before any work
      │
Extract Event Data
      │
Route Event ──┬── output 0  COMMENT   event_type=comments · comment_id ≠ '' · parent_id = ''
              ├── output 1  DM        event_type=message  · is_echo = false
              └── output 2  FALLBACK  everything else → log + Slack        [NEW in v1]

COMMENT branch
  media.id → Listings lookup
      │
      ├── listing not found ──────► generic public reply + Slack "unmapped post"
      │
      ├── status ≠ available ─────► public reply only, NO private reply
      │
      └── status = available
             │
             ├─► POST /{comment_id}/replies          public: "Sent you a DM 📩"
             │
             └─► POST /{IG_ID}/messages              private reply, listing injected
                     recipient: { comment_id }        (7-day window · ONE message only)
                     │
                     └─► Leads sheet: new row (source = comment)

DM branch
  igsid → Leads lookup
      │
      ├── status = handed_off ────► STOP — bot stays silent                 [v2]
      │
      ├── [v2] load listing + history → GROUNDED AI AGENT
      │            │
      │            └── handoff trigger? ── yes ─► mute + Slack + "our team will contact you"
      │
      └─► POST /me/messages   recipient: { id }       (24-hour window)
             │
             └─► Leads sheet: row update
```

---

## 6. API Contracts

All calls use `graph.instagram.com` (Instagram Login path), API version **v25.0**.

| # | Purpose | Method + Endpoint | Body |
|---|---|---|---|
| 1 | Public comment reply | `POST /v25.0/{comment-id}/replies` | `{ "message": "..." }` |
| 2 | Private reply (comment → DM) | `POST /v25.0/{IG_ID}/messages` | `{ "recipient": { "comment_id": "..." }, "message": { "text": "..." } }` |
| 3 | DM reply | `POST /v25.0/me/messages` | `{ "recipient": { "id": "<IGSID>" }, "message": { "text": "..." } }` |

Auth: `Authorization: Bearer <IG_TOKEN>` via an n8n Header Auth credential.

### Windows and limits

| Rule | Value | Source |
|---|---|---|
| Private reply window | 7 days from the comment | Meta Private Replies — **Official** |
| Private replies per comment | Exactly 1 — *"Only one message can be sent to the commenter"* | Meta Private Replies — **Official**, re-checked 2026-08-24 |
| Free-form DM window | 24 hours from the user's last message | Meta Messaging API — **Official** |
| `HUMAN_AGENT` tag | Extends to 7 days, **human-sent messages only** — not automated | Meta Messenger/IG policy — **Official** |
| Private replies rate limit | ~750/hour per professional account | Meta developer community thread — **Semi-official**, not in the docs |

### Scopes

| Capability | Required scopes |
|---|---|
| Public comment reply **and private reply** | `instagram_business_basic` + `instagram_business_manage_comments` |
| DM reply | `instagram_business_basic` + `instagram_business_manage_messages` |

> ⚠️ Counter-intuitive but documented: the private reply — which *sends a DM* — requires
> `manage_comments`, not `manage_messages`.

---

## 7. Grounded Generation — the Anti-Hallucination Rule

The design question is **not** "templates or AI". It is: who owns the fact, and who owns the words.

```
FACTS   price · availability · size · area · agent name
        → always injected from a retrieved record. Never held by the model.

WORDS   tone · phrasing · ordering · the next question · handling a tangent
        → the model, which is better at this than any template.
```

The system prompt carries a hard rule:

> *Never state a number, status, availability, or commitment that is not present in the CONTEXT
> block. If it is not there, say you will check and hand off to the team.*

### Why this matters more here than in other domains

In real estate a wrong answer is not poor UX — it is misrepresentation. Prices and availability
change daily. "Yes, it's still available" about a property sold two days ago damages the agency, not
just the conversation.

### Where a template still wins

| Situation | Choice | Reason |
|---|---|---|
| Private reply (the first message) | **Template + injected values** | One message only. No room to experiment |
| Handoff confirmation | **Template** | It is a promise; it must read identically every time |
| Error / fallback message | **Template** | The AI may be the thing that failed |
| Any price, availability, or legal statement | **Template, or strictly grounded AI** | Zero tolerance |
| The rest of the conversation | **Grounded AI** | Templates cannot do multi-turn |

### What the agent needs at inference time

```
1. THIS LISTING          → Sheets lookup by media_id. Fresh on every reply, never cached
2. THIS CONVERSATION     → Leads row + Messages log. Webhooks are stateless; without this
                           the bot greets the same person repeatedly
3. THE RULES             → system prompt: never negotiate, never commit, only CONTEXT numbers,
                           ask for the phone number by turn ~5
```

### Language

| Message | Language | Why |
|---|---|---|
| Public comment reply | **English** | A fixed template, visible to everyone on the post |
| Private reply — the first DM | **English** | A fixed template with injected values; one message only |
| The AI's own replies | **Mirrors the customer** | Roman Urdu in → Roman Urdu out. English in → English out |
| Handoff and error templates | **English** | A promise must read identically every time |
| The system prompt itself | **English** | A technical artifact, never seen by a customer |

**Changed 2026-08-18 — see Decision Log #22.** The earlier rule made every reply English no matter
what the customer wrote. Most property enquiries in Pakistan arrive in Roman Urdu, and answering
those in English reads as a bot. Templates stay English because they are fixed strings — only the
model's own words follow the customer.

---

## 8. Human Handoff

### Triggers

| # | Trigger | Reason |
|---|---|---|
| 1 | **Phone number provided** | This is the win. Hand off immediately |
| 2 | Site visit or meeting requested | Requires a human calendar |
| 3 | **Any negotiation attempt** ("can you reduce it?") | The bot must never negotiate — this is the agent's core value |
| 4 | Legal, documentation, or ownership question | Liability |
| 5 | Complaint or anger | A bot makes this worse |
| 6 | AI low confidence, or two consecutive "I don't know" | Handoff beats guessing |
| 7 | 6+ turns with no qualification progress | The bot is stuck |
| 8 | Listing `status ≠ available` | The bot should not be discussing it at all |

### The mute mechanism — mandatory, not optional

After handoff the bot **must fall silent for that user**.

Without it: the human writes "I'll call you at 5", the customer replies "ok", and the bot answers on
top of them. Two voices, contradicting each other, in front of the customer.

Implementation: every event begins by reading the lead row for that `igsid`. What the gate then
stops depends on **which channel** the event came from.

> ⚠️ **Corrected 2026-08-24.** The gate originally sat before routing, so it silenced **everything**
> for a handed-off lead — including the public reply to a comment. That was wrong. A public comment
> left unanswered is visible to everyone reading the post, and it says nothing about whose thread the
> DM belongs to. The mute is about **one conversation**, not the whole system.

| Channel | After handoff | Why |
|---|---|---|
| Inbound DM | ❌ bot silent | A human owns this thread. Two voices contradict each other |
| Comment → **private reply** | ❌ not sent | It lands in that same human-owned thread |
| Comment → **public reply** | ✅ still sent | Different channel, public audience. Its text changes to *"Our team is already in touch with you."* — which is true |

```
Route Event ├─ comments → Listing Available? → Human Handling? ─┬─ yes → public reply only
            │                                                   └─ no  → private reply + public reply
            └─ DM       → Handed Off? ─────────────────────────┬─ yes → Bot Silent
                                                               └─ no  → AI Agent
```

✅ **Live-verified 2026-08-24**, executions 389/390 on `9mDS7iW1Qh1JOaZO`: with the test `igsid` set to
`handed_off`, a new comment triggered `Human Handling?` → `Reply to Comment (Human Handling)` only —
no private-reply node ran. Actual outbound text: *"Thanks for your comment! Our team is already in
touch with you."* The bot's own reply then echoed back as a fresh webhook event (execution 390) and
was correctly dropped at `Ignored Event` by the loop guard.

**The gate is per person.** The lead is read by `igsid`, so muting one conversation never touches any
other customer.

```
igsid      listing      status       handed_off_at   agent
178…42     DHA-P6-10    active
178…91     BT-A5-5      handed_off   14:22           Shahzain    ← bot skips
```

> This — not de-duplication — is the real reason the system needs persistent state. Meta already
> enforces one private reply per comment, so duplicate protection is handled upstream.

---

## 9. RAG — Where It Belongs

### Not for listings

Listings are structured rows, and `media.id` is an exact key. Semantic search over a table is
strictly worse than a lookup.

| | Sheets lookup | Vector search |
|---|---|---|
| Correct listing | 100% — exact key | ~90% — semantic guess |
| Latency | ~200 ms | ~600 ms + embedding |
| Cost | 0 | Embedding + storage |
| Price returned | Exactly the current value | From a chunk, possibly stale |

### Yes for unstructured, slow-changing knowledge

- Society and area guides — schools, hospitals, markets near DHA Phase 6
- Transfer process — fees, required documents
- Bank financing policies
- Non-resident purchase rules
- Company policies and FAQs

Implemented as a **tool the agent calls when needed**, not an always-on retrieval prefix.

### Sequencing

**Phase 5, optional — after production hardening.** Two reasons:

1. The resume already carries a RAG project (*AI Tutor — Agentic RAG, Qdrant*). A second one repeats
   an existing strength instead of adding a new one.
2. This project's new strengths are elsewhere: event-driven webhook architecture, HMAC verification,
   OAuth token lifecycle, loop prevention in a feedback system, grounded generation, and a
   human-in-the-loop handoff state machine.

Build it when area-knowledge questions actually appear in the Messages log — not before.

---

## 10. Error Matrix

| Error | Meaning | Action |
|---|---|---|
| Any error on a repeat private reply | A private reply was already sent for this comment | **Drop silently** — not a failure. ⚠️ The specific code is **not documented by Meta** and has not been measured here; do not match on one |
| "outside of allowed window" | 24-hour window has closed | Log, set `status = expired`. No Slack |
| `190` | Token invalid or expired | 🚨 **Slack CRITICAL** — the system is down |
| `100` recipient required | Malformed body | Log + Slack — this is a bug |
| `4` / `613` | Rate limited | Exponential backoff, 3 attempts |
| Listing lookup empty | `media_id` not in the Listings tab | Generic reply + Slack "unmapped post" |
| AI timeout / error (v2) | Model unavailable | Fallback template + Slack |

**Silent failure is the worst outcome.** A bot that stops replying while the client believes it is
working loses leads invisibly. Every path either replies or alerts.

---

## 11. Security

| # | Control | State |
|---|---|---|
| 1 | **HMAC `X-Hub-Signature-256` verification** — the webhook URL is public; anyone who learns it can post forged events | ✅ **Built 2026-08-21** |
| 2 | **Raw Body ON** — the signature covers the raw bytes; hashing re-serialised JSON never matches | ✅ Built |
| 3 | Constant-time signature compare (`crypto.timingSafeEqual`) — a plain `===` leaks, through timing, how much of a guessed signature was correct | ✅ Built |
| 4 | Secrets in the container environment via a gitignored `.env`, never in node parameters | ✅ Built |
| 5 | Instagram token in an n8n credential; never in node parameters or a table | ✅ v1 |
| 6 | Slack posts with a bot token and a channel **id** — no `channels:read`, no webhook URL to leak | ✅ Built |
| 7 | Supabase RLS enabled, no policies — the anon key reads nothing | ✅ Built |
| 8 | Verify token is not printed in sticky notes or docs | ✅ v1 |
| 9 | **Token auto-refresh** — the long-lived Instagram token expires in ~60 days | ✅ **Built and tested 2026-08-21** |
| 10 | Supabase TLS — CA mounted, certificate and hostname verified, Ignore SSL Issues off | ✅ **Built 2026-08-24** |
| 11 | Rate limiting against a flood of forged requests | ⬜ **Not built.** Was *impossible* on the ngrok tunnel — there was no edge to configure. Since 2026-08-31 there is one (Caddy), so this is now merely unbuilt rather than blocked |

### What HMAC actually prevents

Verification runs **before anything costs anything**. A forged request never reaches OpenAI, never
sends a DM, and never creates a lead. The worst case it removes is not bad data — it is an attacker
setting `sender.id` to any Instagram user and making **your** account DM that person.

### The signing secret

**Instagram Login webhooks are signed with the Instagram app secret, not the Facebook app secret.**
Both are 32 characters and both live in the same App Dashboard.

⚠️ **Meta does not document this.** Both webhook pages say only *"your app's App Secret"*. This is
**measured on this account**, not quoted — see `debugging-log.md` Incident 11. The verifier therefore
checks **both** secrets and reports which one matched, rather than hard-coding the winner.

### How the token stays alive

`Instagram — Token Refresh` runs **daily at 09:00 PKT** and does two separate things in one run:

| Check | Catches |
|---|---|
| Call `/me` with the stored token | A token that died early — a revoked permission, a changed password. Without this the first sign would be a customer who got no reply |
| Read the install date from `app_meta` | Normal expiry. At 45 days it refreshes; the alert arrives before the token dies, not after |

```
Refresh Token  →  Save Header Credential  →  Save Query Credential
               →  Both Saved?  →  Record Refresh Date  →  Slack
```

**Why the token still lives in n8n's encrypted credential store.** The obvious way to automate a
refresh is to keep the token in a database table the workflow can write to. That was rejected: it
would move a live secret out of an encrypted store into plain text. Instead the workflow writes the
new token back through `PATCH /credentials/{id}` on n8n's own public API, so the token is never
stored anywhere but the credential store.

**What that costs.** It needs an n8n API key with `credential:update` — a key that can rewrite
credentials. It is scoped to `credential:update`, `execution:read` and `execution:delete` and nothing
else, and it lives in n8n's encrypted store like everything else. This is a smaller exposure than a
plaintext token in a table, but it is not zero: one powerful key replaced one recurring manual task.

**Two credentials, one token.** `refresh_access_token` will not accept an `Authorization` header — it
requires the token in the query string, unlike every other endpoint this project calls
(`debugging-log.md` Incident 15). So the same token lives in a Header Auth credential and a Query Auth
credential, and both are written in the same run so they cannot drift.

**Daily, not every 45 days.** n8n runs on a laptop that is not always on. A monthly schedule would
simply be missed if the machine were off that morning; a daily one catches up whenever it is running.

**Execution history is deleted, not disabled.** A refreshed token passes through this workflow, and
execution data is plain text on disk. n8n's own "do not save on success" setting cannot be used — it
leaves executions permanently stuck as `running` (Incident 16) — so a branch off the trigger deletes
this workflow's previous executions instead. Exposure is at most one day.

> ⚠️ **Refreshing does not appear to invalidate the previous token** — measured across several failed
> attempts on 2026-08-21, when Meta issued new tokens that were never stored and the old one kept
> working. Meta does not document this. It is recorded in Incident 18 and **must not be relied on.**

### A rejected request is retried

A forged request gets `401`. Meta retries a failed delivery *"immediately, then a few more times with
decreasing frequency over the next 36 hours"*
([Official](https://developers.facebook.com/docs/graph-api/webhooks/getting-started)). While the
signature check was misconfigured, that backlog piled up and looked exactly like a runaway loop.
Whether a forged request should instead be answered `200` — accepting nothing, but stopping the
retries — is still open.

### Before publishing to GitHub

n8n workflow exports are **not** safe to commit as-is. Strip:

- Credential IDs and names
- Webhook path and `webhookId` (they reveal the live production URL)
- The verify token, currently plain text in node parameters
- Instagram user IDs, comment IDs, usernames
- Any execution data

Ship `workflow.sanitized.json` with placeholders, plus `.env.example` and a setup README. The
original export is never committed.

---

## 11b. Production Deployment

Deployed 2026-08-31. Files: `self-hosted/oracle/docker-compose.yml` and `self-hosted/oracle/Caddyfile`.

### The stack

```
Meta  ──►  your-subdomain.duckdns.org  (DNS → <VM_PUBLIC_IP>)
             │
             ▼  :443  Caddy container — TLS terminated, Let's Encrypt, auto-renew
             │
             ▼  reverse_proxy n8n:5678   (Docker-internal network)
           n8n container — bound to 127.0.0.1 only, never published publicly
             │
             ▼
           Supabase Postgres (TLS verified) · OpenAI · Slack · Graph API
```

### What runs where

| Layer | Choice | Why this and not the obvious alternative |
|---|---|---|
| Host | Oracle Cloud **Always Free** VM, Ubuntu 24.04 | Genuinely free with no expiry ([Official](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)). Render/HF Spaces sleep on inactivity, which breaks a webhook that must always answer |
| Shape | `VM.Standard.E2.1.Micro` — 1 GB RAM | ⚠️ **Not the intended shape.** `VM.Standard.A1.Flex` (ARM, 6 GB) returned *"Out of capacity"* in every availability domain. See the risk note below |
| Container | Docker + Compose | n8n is a long-running stateful process — it listens for webhooks, runs cron, and owns a database. Serverless platforms (Vercel/Netlify) cannot host it at all |
| Edge | **Caddy** | Obtains and renews the certificate with no cron job and no certbot. Config is four lines |
| DNS | **DuckDNS** (free) | A paid domain would look better to a reader, but the work — DNS, proxy, TLS — is identical either way. Deliberately not paid for |
| Monitoring | UptimeRobot, 5 min, email | ⚠️ 5 minutes is the free tier's shortest interval, **not** a standard. It is adequate here because a 5-minute detection delay costs nothing on this system |

### Memory — the constraint that shapes this deployment

n8n's documented minimum is 2 GB; this VM has **954 MB**. A 4 GB swap file closes the gap:

```
Mem:   725Mi used / 954Mi
Swap:  462Mi used / 4.0Gi     ← measured 2026-09-01, live
```

That 462 MB is real: without swap the process would already have been OOM-killed.

> ⚠️ **Swap is a mitigation, not a fix.** Disk is far slower than RAM, so an AI Agent turn under load
> will be slower than it was on the laptop, and a heavy concurrent load could still exhaust it. This
> is acceptable for a demo and a portfolio, and it is **not** what should be promised to a client.
> The A1 (6 GB) migration remains the real answer.

### Hardening applied

| Control | Detail |
|---|---|
| n8n not publicly reachable | Published as `127.0.0.1:5678`, so only Caddy (and an SSH tunnel) can reach it |
| Two firewalls, both configured | Ubuntu's own iptables **and** Oracle's Security List. Opening one and not the other is the classic failure — the OS rule set here rejects everything except 22 by default |
| Ports open | 80 and 443 only. 80 stays open because Let's Encrypt's HTTP-01 challenge needs it |
| SSH | Dedicated ed25519 key for this host (`instagram-n8n.key`), separate from the key for the other VM. Password login is off by default on this image |
| Secrets | `.env` at mode `600`, never in the compose file, never committed |
| Certificate state | Stored in named Docker volumes — losing them would force re-issuance, which Let's Encrypt rate-limits |

### Migration method — and when it is the wrong method

The whole n8n **data volume** was copied (tarball → restore), not individual workflows. That carried
workflows, credentials, settings, execution history, and — critically — the **encryption key** in
`config`. Without that key the credentials would restore as undecryptable garbage, with no clear error.

> This is the right method for moving **one instance between hosts**, where owner, credentials and
> trust boundary are unchanged — as here. It is the **wrong** method for delivering work to a client:
> that would hand over your own credentials, your encryption key, and every other workflow on the
> instance. Client delivery is workflow JSON plus a credential runbook, with credentials created in
> the client's own accounts. See Decision 41.

### Known risks carried into production

| # | Risk | Status |
|---|---|---|
| 1 | **1 GB RAM.** Swap covers it today; a heavy load may not be covered | ⬜ Open — migrate to A1 (6 GB) when Oracle capacity frees |
| 2 | **Oracle idle-reclaim** — an Always Free VM under 20% utilisation for 7 days may be reclaimed ([Official](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)) | ✅ Mitigated — UptimeRobot polls every 5 minutes |
| 3 | **Supabase free-tier pausing** — projects with low activity over 7 days may be paused ([Official](https://supabase.com/docs/guides/platform/free-project-pausing)) | ✅ Structurally mitigated — the daily Token Refresh workflow reads `app_meta` every morning, and the VM is now always on. ⚠️ If that workflow ever fails silently, the pause returns |
| 4 | **n8n upgraded 2.32.5 → 2.36.9** during migration (the image is `:latest`). The DB migration is one-way | ⬜ Accepted. Pinning a version would be the disciplined choice for a client system |
| 5 | No rate limiting at the edge | ⬜ Open — see §11 row 11 |

---

## 12. Test Plan

Requires two Instagram accounts: the business account (bot) and a personal account (tester).

| # | Test | Expected |
|---|---|---|
| T1 | GET with the correct verify token | `hub.challenge` echoed as plain text |
| T2 | GET with a wrong token | Empty response, no challenge |
| T3 | Comment on a mapped, available listing | Public reply **and** private DM · one Leads row |
| T4 | Leave the bot's own reply alone | No second reply — loop guard holds |
| T5 | Trigger a private reply twice for one comment | An error, dropped silently. ⚠️ **Never run** — the exact code is still unverified |
| T6 | Send a direct DM | Reply received · Leads row updated |
| T7 | Comment on an unmapped post | Generic reply + Slack "unmapped post" |
| T8 | Comment on a `sold` listing | Public reply only, no private DM |
| T9 | Break the token, then send a DM | 🚨 Slack CRITICAL |
| T10 | (v2) Hand off, then send another message | Bot stays silent |
| T11 | (prod) POST with an invalid signature | Rejected before processing |

---

## 13. Definition of Done

| Version | Done means |
|---|---|
| **v1** | ✅ **Met 2026-08-14** — all 9 tasks built, workflow published, real rows in the Leads sheet. T3, T6, T8 verified against live events (executions 67, 71, 73). T1/T2 verified earlier; T5, T7, T9 deferred to v2, which adds the alerting they assert on |
| **v2** | Across 20 real messages the AI never stated a number or status absent from CONTEXT · T10 passes · handoff mutes the bot |
| **Production** | T11 passes · token refreshed automatically at least once · sanitized repo published · resume updated |

---

## 14. Instagram Account Setup

A dedicated demo account, separate from the personal one.

| # | Task | Status |
|---|---|---|
| 1 | Professional account | ✅ Done |
| 2 | Rename to a property-business name | ⬜ |
| 3 | Publish 5 listing posts (reels or carousels) | ⬜ |
| 4 | Record each post's `media_id` in the Listings tab | ⬜ |
| 5 | Add the account as an **Instagram Tester** on the Meta app | ⬜ |

**Name decided 2026-08-19: `Bangash Residency`** — the business carries the building’s name.
Earlier candidates (`Prime Estates Karachi`, `Skyline Properties PK`, `Bangash Estates`) are dropped.
See [`domain-knowledge.md`](./domain-knowledge.md) §1.

> ⚠️ Search Instagram and Google before committing to a name. It must not match a real firm —
> imitating an existing business is both wrong and a practical risk.

---

## 14b. Known v1 Limitations

Recorded, accepted, and scheduled — none of these are bugs to fix inside v1.

| # | Limitation | Why it is accepted | Fixed in |
|---|---|---|---|
| 1 | **The upsert overwrites `listing_id` and `source` on every event.** A person who comments on a listing and then sends a DM loses their listing association — observed live: execution 67 wrote `listing_id: BT-A5-5M-002`, execution 73 replaced it with `""` | Preserving existing fields requires reading the row before writing and merging. That is exactly the conversation-state work v2 does. Half-fixing it in v1 means rewriting it in v2 | v2 |
| 2 | `first_seen` is rewritten on every update | Same root cause as #1 — no read-before-write | v2 |
| 3 | An unmapped post produces no lead row, because the private reply is skipped and `Save Lead` sits downstream of it | v1 has no alerting; a silent skip is visible in Executions via `Skip Private Reply`. Test T7 asserts a Slack alert, which does not exist yet | v2 |
| 4 | No conversation history is loaded, so every event is handled statelessly | v1 sends templates only — there is nothing yet that needs history | v2 |
| 5 | Price is rendered as `PKR 14,000,000` rather than the local `1.4 Crore` convention | Correct and unambiguous; formatting is a copy decision, not an engineering one | Phase 3 |

> Limitation 1 is the one that matters commercially. In real estate, `listing_id` is the most valuable
> field on a lead — it is what says *which property this person wants*. Losing it on the second
> interaction would make the lead sheet far less useful, so this is the first thing v2 fixes.

---

## 15. Open Questions

| # | Question | Blocks | Status |
|---|---|---|---|
| 1 | Why did the DM reply loop? | v1 | ✅ **Resolved 2026-08-14** — Instagram read receipts arrive on the `messages` webhook with a `messaging[]` array but no `message` object, so `is_echo` evaluated to `false` and the DM rule matched. See `debugging-log.md` Incident 1 |
| 2 | Does the private reply accept `me/messages`, or does it require the explicit `{IG_ID}`? | v1 task 6 | ✅ **Bypassed 2026-08-14** — the node uses `{{ $json.account_id }}` from the payload, which is the documented `{IG_ID}` form and needs no hardcoding. Verified live, execution 63: `message_id` returned. `me/messages` remains untested and unneeded |
| 3 | Is the `media` object present in this account's real comment payload? | v1 task 4 | ✅ **Resolved 2026-08-14**, execution 61: `"media": { "id": "<MEDIA_ID>", "media_product_type": "FEED" }`. Now **measured**, no longer directional |
| 4 | Are the two NAR figures accurate on NAR's own site? | Video script | ⬜ Must be checked before recording |

> Every failure encountered during the build — with payloads, wrong diagnoses and fixes — is recorded
> in [`debugging-log.md`](./debugging-log.md). That file is the source material for the video
> episodes and the repository's troubleshooting section.

---

## 16. Decision Log

| # | Decision | Rationale |
|---|---|---|
| 1 | Two entry paths only: comment → private reply, and inbound DM → reply | Everything else is scope creep |
| 2 | Keep the public comment reply | Already built, zero cost, drives more comments |
| 3 | No keyword-matching layer | Real users do not type keywords; they type "how much", "kitne ka", typos, emoji |
| 4 | Grounded AI, not pure AI and not pure templates | AI owns the words, data owns the facts |
| 5 | First message stays a template | The private reply is a single, non-repeatable shot |
| 6 | Google Sheets only; no second store in v1 | Meta enforces one private reply per comment, so a de-dupe ledger is unnecessary |
| 7 | Persistent state exists for **handoff**, not de-duplication | Corrected an earlier over-engineered design |
| 8 | Slack for alerts | Professional, and clients can receive alerts in their own workspace. It is one node — swappable |
| 9 | Bot language is English | Decided 2026-08-14 |
| 10 | RAG deferred to Phase 5, for unstructured knowledge only | The resume already has a RAG project; this project's new value is elsewhere |
| 11 | 24-hour automated follow-up is out of scope | Adds Wait/state machinery; disallowed for bots outside the window anyway |
| 12 | The bot never negotiates price | That is the agent's job and the main handoff trigger |
| 13 | Domain: real estate | 65% of agents use Instagram for lead generation; PKR 40+ CPC in Pakistan shows real budget |
| 22 | AI replies mirror the customer's language; every template stays English | An English-only bot answering a Roman Urdu enquiry reads as a machine. Templates are fixed strings and carry promises, so they do not vary — see §7 Language |
| 23 | **Supabase Postgres replaces Google Sheets** (2026-08-19) | The Sheets `appendOrUpdate` is read-then-write, so two DMs arriving together could overwrite each other. The upsert is atomic. Four reads per turn became two. Cost: the client can no longer open the store and look — unresolved |
| 24 | Every Postgres read node has **Always Output Data** ON | A Sheets lookup that finds nothing returns an empty item; Postgres returns **zero items**, which stops the branch dead. Without this, a first-time customer's opening message goes nowhere |
| 25 | **`gpt-5`, medium reasoning** (2026-08-21) | `gpt-5-nano` at low effort kept only 3-4 of ~30 rules. The same prompt then produced a clean run and a broken one on `gpt-4o-mini`. Instruction-following, not prompt wording, was the variable |
| 26 | The system prompt was **rewritten to remove contradictions**, not extended | Three rules competed to decide the next question, and the simplest won every time - so the bot asked for a budget five times running. One rule now decides it. Adding rules had failed three times before this |
| 27 | Anything that must not fail is a **workflow guard, not a prompt rule** | The model wrote `handoff_reason: "phone number captured"` with no phone number, muting the bot and losing the lead. Code now refuses that write, and drops any number under 10 digits. A guarantee cannot live in a paragraph the model may skim |
| 28 | **HMAC verification before production hosting** | Anyone who learned the URL could forge a `sender.id` and make this Instagram account DM a stranger. That is an account risk, not a data-quality one - it could not wait for a hosting decision |
| 29 | Slack is addressed by **channel id**, not channel name | A name has to be resolved through `conversations.list`, which needs `channels:read`. An id needs `chat:write` alone - one API call fewer and one permission fewer |
| 30 | Workflow edits go through **MCP or the CLI**, never the browser canvas, while work is in progress | A stale editor tab overwrote the database three times, once deleting the `Save Lead` node outright. A deleted connection raises no error - see `debugging-log.md` Incident 12 |
| 31 | After an MCP `update_workflow`, the workflow is **published explicitly** | n8n keeps a draft and a published version. MCP edits the draft; production traffic keeps running the published one, so a change can look applied and have no effect - even across a container restart |
| 32 | Token refresh writes back through **`PATCH /credentials/{id}`**, not into a database table | Automating the refresh by parking the token in Postgres would have traded an encrypted store for plain text. The n8n API keeps the secret where it already is |
| 33 | The API key behind that call carries **three scopes**, not "all" | `credential:update`, `execution:read`, `execution:delete`. A key that can rewrite credentials is powerful enough without adding workflows, users and everything else to it |
| 34 | The refresh runs at **45 days**, checked **daily** | 45 leaves 15 days of daily alerts if every attempt fails. Daily, because the schedule would otherwise be missed whenever the laptop was off that morning |
| 35 | Handoff mutes **one conversation**, not the whole system | A public comment left unanswered is visible to everyone. The mute exists so a bot does not talk over a human in a DM thread - that reason does not extend to a public reply |
| 36 | Supabase's CA is added to **Node**, not to the n8n credential | n8n's Postgres credential has no CA field and no verify-ca/verify-full mode. `NODE_EXTRA_CA_CERTS` is the level where the trust store actually lives |
| 37 | Production runs on an **Oracle Always Free VM**, not a PaaS free tier | Render and Hugging Face Spaces sleep on inactivity. A webhook that must answer whenever Meta calls cannot sleep. Oracle's free tier is always-on with no expiry. (HF Spaces was also found to require a paid plan for Docker Spaces at all) |
| 38 | Shipped on the **1 GB Micro shape with 4 GB swap**, rather than waiting for the 6 GB ARM VM | `A1.Flex` was out of capacity in every availability domain, and that wait is open-ended. Swap makes 1 GB workable for demo traffic, and the migration to A1 later is a volume copy — cheap. Staying down while waiting bought nothing |
| 39 | **DuckDNS**, not a paid domain | The engineering work — DNS record, reverse proxy, certificate — is identical on a $1 domain. Only the name on screen differs, and the deliverable is the system, not the name |
| 40 | **Caddy**, not nginx + certbot | Caddy issues and renews the certificate itself. nginx needs certbot, a renewal cron, and a reload hook — three more things to fail silently |
| 41 | The whole **data volume** was migrated, not exported workflows | It carries the encryption key, without which credentials restore as undecryptable data and the failure is not obvious. ⚠️ This is correct only because owner and trust boundary did not change. Delivering to a client means workflow JSON + a credential runbook — never a cloned instance, which would hand over your own secrets and other clients' work |
| 42 | n8n is bound to **127.0.0.1**, with Caddy as the only public listener | One public door instead of two. n8n's editor and API are never exposed directly, and the port cannot be reached even if a firewall rule is later mis-edited |

---

## 17. Sources

| Source | Used for | Confidence | Checked |
|---|---|---|---|
| [Meta — Private Replies](https://developers.facebook.com/docs/instagram-platform/private-replies/) | Endpoint, body, 7-day window, one-per-comment, scopes | Official | 2026-08-13 |
| [Meta — Instagram Messaging API (Instagram Login)](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api) | `me/messages`, 24-hour window, scopes | Official | 2026-08-13 |
| [Meta — Messenger/IG Messaging policy](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy) | `HUMAN_AGENT` tag, 7 days, humans only | Official | 2026-08-13 |
| [Meta developer community thread](https://developers.facebook.com/community/threads/934737585036508/) | ~750 private replies/hour | Semi-official — staff reply, not in docs | 2026-08-13 |
| [n8n — Cloud data management](https://docs.n8n.io/manage-cloud/cloud-data-management/) | Execution retention: 7 days / 2,500 on Starter | Official | 2026-08-13 |
| Live comment payload, execution 61 on workflow `96mAwb6UMWbzBgMs` | Comments webhook payload shape — `media.id`, `media_product_type`, `parent_id`, `from.username` | **Measured** — captured from a real comment on this account | 2026-08-14 |
| [restfb issue #1202](https://github.com/restfb/restfb/issues/1202) | Original (pre-verification) source for the comments payload shape — superseded by the live capture above | Directional | 2026-08-13 |
| [Reel-E](https://www.reel-e.ai/blog/real-estate-marketing-statistics) · [Amplifiles](https://www.amplifiles.ai/blog/real-estate-social-media-statistics) | NAR 2025 figures (39% social media; 65% Instagram) | **Measured, secondary citation** — confirm on NAR's own site | 2026-08-14 |
| [Unboxed — Pakistan ad pricing 2026](https://unboxed.global/social-media-ads-cost-pakistan/) | PKR 40+ CPC, DHA Lahore | **Directional** — agency blog | 2026-08-14 |
| Live workflow `96mAwb6UMWbzBgMs` on the author's n8n Cloud instance | Current node state, `activeVersionId: null`, missing private-reply node | Measured — read directly | 2026-08-14 |

---

*Any change to scope is made in §2 of this document first, then built. Not the other way round.*
