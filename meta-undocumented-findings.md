# Meta Undocumented Findings — Instagram Platform API

**Created:** 2026-08-22
**Scope:** Only findings about **Meta's own platform** that its documentation does not state, or states
incompletely. n8n, Supabase and OpenAI findings live in [`debugging-log.md`](./debugging-log.md).
**Platform:** Instagram Platform API v25.0 · *Instagram API with Instagram Login* (`graph.instagram.com`)

---

> **Why this file exists.** Every item below cost hours, and none of them could have been avoided by
> reading the documentation more carefully — the documentation does not contain them. They were found
> by sending a real request on a real account and reading what came back.
>
> **The pattern behind all of them:** Meta never wrote anything false. Every page describes what
> *works*. What is missing is what *does not* work, and which of two similar things is the right one.
> That gap is where the whole project's debugging time went.

---

## How to read the status column

| Status | Meaning |
|---|---|
| **Measured** | Observed on this account, with the evidence recorded. Not stated by Meta. **May change.** |
| **Absent** | The documentation simply does not cover it |
| **Incomplete** | Documented, but missing the detail that matters in practice |

⚠️ **A Measured finding is not a fact about Meta's platform.** It is a fact about one account, on one
date. Nothing here may be spoken on camera or written into client work as "Meta says" — only as
"measured on 2026-08-XX".

---

## Index

| # | Finding | Status | Cost |
|---|---|---|---|
| 1 | [Which app secret signs an Instagram Login webhook](#1--which-app-secret-signs-an-instagram-login-webhook) | Measured | 🔴 Hours |
| 2 | [`refresh_access_token` rejects the Authorization header](#2--refresh_access_token-rejects-the-authorization-header) | Absent | 🔴 Hours |
| 3 | [Refreshing does not invalidate the previous token](#3--refreshing-does-not-invalidate-the-previous-token) | Measured | 🟢 Saved us |
| 4 | [The signature covers raw bytes](#4--the-signature-covers-raw-bytes) | Incomplete | 🟠 |
| 5 | [Two signature headers arrive, not one](#5--two-signature-headers-arrive-not-one) | Absent | 🟡 |
| 6 | [Read receipts come from `messaging_seen`](#6--read-receipts-come-from-messaging_seen) | Measured | 🔴 Hours |
| 7 | [DM payloads carry no username](#7--dm-payloads-carry-no-username) | Absent | 🟡 |
| 8 | [Dashboard subscription is not subscription](#8--dashboard-subscription-is-not-subscription) | Incomplete | 🟠 |
| 9 | [Development mode delivers nothing, silently](#9--development-mode-delivers-nothing-silently) | Absent | 🔴 Hours |
| 10 | [No webhook response timeout is documented](#10--no-webhook-response-timeout-is-documented) | Absent | 🟡 |
| 11 | [No webhook IP ranges are published](#11--no-webhook-ip-ranges-are-published) | Absent | 🟡 |
| 12 | [The error on a second private reply](#12--the-error-on-a-second-private-reply) | Absent | 🟡 |

---

## 1 · Which app secret signs an Instagram Login webhook

**Status:** 📌 Measured · **Recorded in:** `debugging-log.md` Incident 11

An app using **Instagram Login** has two secrets, both 32 characters, both in the same App Dashboard:

| Secret | Where |
|---|---|
| App Secret | App settings → Basic |
| **Instagram App Secret** | Instagram → API setup with Instagram business login |

**The webhook is signed with the Instagram app secret.**

Both of Meta's webhook pages say only *"Generate a SHA256 signature using the payload and your app's
App Secret"* and never distinguish the two.

**How it was found.** Every genuine Meta request was being rejected. Rather than keep re-copying the
secret, the verifier was made to sign the same body with **both** secrets and report which matched:

```json
{ "valid": true, "matchedWith": "instagram" }
```

**What to do with it.** Do not hard-code the winner. Check both and report which one matched — if
Meta changes this, a verifier that names its own answer will say so.

---

## 2 · `refresh_access_token` rejects the Authorization header

**Status:** 🚫 Absent · **Recorded in:** `debugging-log.md` Incident 15

The same token, the same host, two endpoints, two different rules:

| Endpoint | `Authorization: Bearer …` | `?access_token=…` |
|---|---|---|
| `/v25.0/me` | ✅ accepted | ✅ accepted |
| `/refresh_access_token` | ❌ **rejected** | ✅ **required** |

Sending the header returns:

```json
{"error":{"message":"The parameter access_token is required.",
          "type":"IGApiException","code":100}}
```

Meta's docs show only the query form. They never say the header will not work — and every other call
in this project uses the header successfully, which makes the mistake feel natural.

**Consequence.** One token has to live in two n8n credentials: Header Auth for normal calls, Query
Auth for the refresh. Both must be written in the same run or they drift apart.

---

## 3 · Refreshing does not invalidate the previous token

**Status:** 📌 Measured · **Recorded in:** `debugging-log.md` Incident 18

Meta documents the refresh request, its conditions, and its response. **It says nothing about what
happens to the old token.**

Building the refresh chain took several failed attempts. In four or five of them Meta issued a fresh
token and the workflow failed to store it — the new token was lost. Every run begins with a health
check on the token still held in the credential:

```
exec 358 (after two refreshes): {"id":"<IG_USER_ID>","username":"bangash_residency"}
exec 357: same    exec 356: same    exec 355: same
```

**The previous token kept working.** The bot never stopped replying.

⚠️ **Do not design against this.** Measured on one account, over minutes. It is written down because
it explains why a broken refresh chain did not take the integration down — not as permission to rely
on it.

---

## 4 · The signature covers raw bytes

**Status:** ⚠️ Incomplete · **Recorded in:** `debugging-log.md` Incident 11

Meta says the signature is generated "using the payload". It does not say **which bytes** — and that
is the entire difficulty.

Parsing JSON and re-serialising it changes whitespace and key order without changing meaning. The
hash changes completely, and **genuine Meta requests get rejected as forgeries.**

**The method that settled it.** With both the secret and the body under suspicion, six candidate
bodies were hashed in a single request:

```
Meta's signature : 01d01ca6cee7...
raw / utf8 / latin1 / trimmed / reserialised : 032e4562aae6...   ← all five identical
plusNewline      : 3cfe439f8e79...
```

Five variants producing an identical hash proved the body had no formatting ambiguity at all. That
eliminated the body in one test and left only the secret — which led to finding #1.

---

## 5 · Two signature headers arrive, not one

**Status:** 🚫 Absent

Every webhook request carries **both**:

```
x-hub-signature      : sha1=f4ee8ae309fa1b9d0d79f3e60b86fb880f53adc4
x-hub-signature-256  : sha256=77b5ff59d0bec7880d10ccb7a2507740d42316c4...
```

The documentation describes the SHA256 one. The SHA1 header's presence was observed in live request
headers. **Use the 256.**

---

## 6 · Read receipts come from `messaging_seen`

**Status:** 📌 Measured · **Recorded in:** `debugging-log.md` Incident 1

Which webhook field delivers which event is not clearly documented. One inbound DM was producing
**eight executions** and four identical replies.

**How it was proved.** The `messaging_seen` field was unsubscribed. Read receipts stopped
immediately, and one DM then produced exactly **two** executions — the message, and its echo.

Also established in the same investigation:

- **Echoes arrive on the `messages` field**, marked `is_echo: true`
- **There is no `message_deliveries` field for Instagram.** An earlier assumption that it existed came
  from Messenger, a sibling product — a mistake worth naming, because it is the easy one to make

---

## 7 · DM payloads carry no username

**Status:** 🚫 Absent

| Event | `username` present? |
|---|---|
| Comment | ✅ `changes[0].value.from.username` |
| Direct message | ❌ only `sender.id` |

A lead that arrives by DM has no name attached. The Slack alert for such a lead shows `@unknown`,
which looks like a bug and is not one — the field is simply not in Meta's payload.

**Consequence.** `igsid` is the only reliable identity for a DM-only lead. Any design that assumes a
username will have a hole in it.

---

## 8 · Dashboard subscription is not subscription

**Status:** ⚠️ Incomplete · **Recorded in:** `debugging-log.md` Incident 4

Ticking webhook fields in the App Dashboard looks like it completes the subscription. It does not.
The `POST .../subscribed_apps` call is **mandatory**, and until it is made no events arrive — with no
error and nothing in the dashboard to suggest a step is missing.

---

## 9 · Development mode delivers nothing, silently

**Status:** 🚫 Absent · **Recorded in:** `debugging-log.md` Incident 2

While the app is in Development mode, webhooks deliver **nothing**. The subscription looks correct,
the verification handshake succeeds, the dashboard shows green — and no event ever arrives.

There is no error, no warning, and no indication anywhere that mode is the reason.

---

## 10 · No webhook response timeout is documented

**Status:** 🚫 Absent

Meta documents the retry behaviour precisely:

> *"If any update sent to your server fails, we will retry immediately, then try a few more times with
> decreasing frequency over the next 36 hours."*

It does **not** document how long your endpoint may take before a delivery counts as failed.

⚠️ The **"20 seconds"** figure that circulates in blog posts and tutorials is **not Meta's**. It has
no official source and must not be repeated as fact.

**Consequence worth knowing.** Because a rejected request is retried for 36 hours, a misconfigured
signature check makes the backlog grow, and the pile-up looks exactly like a runaway loop. It is not
a loop — it is Meta doing what it documents.

---

## 11 · No webhook IP ranges are published

**Status:** 🚫 Absent

The webhooks documentation does not publish IP ranges, an AS number, or any lookup method for
restricting traffic to Meta's own servers.

**Consequence.** IP allowlisting is not a defence you can rely on here. Signature verification is the
control that actually works, and rate limiting belongs at the edge — a reverse proxy or CDN in front
of the application.

---

## 12 · The error on a second private reply

**Status:** 🚫 Absent

Meta states the limit plainly:

> *"Only one message can be sent to the commenter"*

It does **not** say what happens if you try a second time — no error code, no error type, nothing.

### Why this one is here

An earlier draft of `solution-design.md` recorded the code **`2534014`** and marked it **Official**.
Re-reading Meta's private replies page on 2026-08-24 showed the page says no such thing, and this
build never triggered a duplicate reply either. The claim had been inherited from somewhere and
promoted to a fact by being written down.

That is exactly the failure the repo's own rule was written for: **a claim copied from an earlier
draft is not verified because it is already written down.**

### What to do instead

Treat **any** error on a repeat private reply as "already sent" and drop it quietly. Do not match on
a specific code — the outcome you care about (the customer got their one message) has already
happened either way.

⚠️ Nothing in this project should teach a specific error code here until one has been observed on a
live account.

---

## What Meta documents correctly, and we verified

Worth recording, because it is what makes the gaps visible:

| Claim | Verified |
|---|---|
| `changes[0].value.media.id` arrives with every comment event | ✅ live payload, 2026-08-14 |
| `expires_in: 5184000` = exactly 60 days | ✅ live response, 2026-08-21 |
| Refresh conditions: ≥24 h old, valid, `instagram_business_basic` | ✅ behaved as documented |
| Retry over 36 hours with decreasing frequency | ✅ observed as a backlog during a broken signature check |
| Private reply: `POST /<version>/<ig-id>/messages` with `recipient.comment_id` | ✅ live, `message_id` returned |
| Private reply needs `instagram_business_manage_comments`, not the messages scope | ✅ re-checked 2026-08-24 |
| One private reply per comment, within 7 days **of the comment** | ✅ Meta's own wording, re-checked 2026-08-24 |

---

## Sources

| Source | Checked |
|---|---|
| [Webhooks — Getting Started](https://developers.facebook.com/docs/graph-api/webhooks/getting-started) | 2026-08-21 |
| [Instagram Platform — Webhooks](https://developers.facebook.com/docs/instagram-platform/webhooks) | 2026-08-21 |
| [Instagram Business Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login) | 2026-08-21 |
| [Instagram Platform — `/me` reference](https://developers.facebook.com/docs/instagram-platform/reference/me) | 2026-08-21 |
| [Ice Breakers — Instagram Platform](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api/ice-breakers/) | 2026-08-19 |

---

*Every finding here came from a live request on a real account, with the payload or error quoted.
Nothing is reconstructed from memory, and nothing is inferred from a sibling product.*
