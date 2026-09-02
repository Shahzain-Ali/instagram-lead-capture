# Debugging Log — Instagram Real Estate Lead Capture

**Purpose:** every real failure encountered while building this system, with the evidence that
identified it and the fix that resolved it.

**Why this file exists separately from `solution-design.md`:** the design document says what is being
built. This one says what broke. It is the source material for the YouTube episodes, the LinkedIn
post, the GitHub README's troubleshooting section, and interview answers — all of which need the
failure, not the finished diagram.

**Rule for this file:** nothing goes in unless it actually happened on a live account, and the
evidence is quoted. Wrong diagnoses are recorded alongside the correct one — the wrong turn is
usually the more useful half of the story.

---

## Index

| # | Incident | Date | Severity | Status |
|---|---|---|---|---|
| 1 | [Infinite DM reply loop caused by read receipts](#incident-1--infinite-dm-reply-loop-caused-by-read-receipts) | 2026-08-14 | 🔴 Critical | ✅ Fixed |
| 2 | [Webhooks silently deliver nothing in Development mode](#incident-2--webhooks-silently-deliver-nothing-in-development-mode) | 2026-08-03 | 🔴 Critical | ✅ Fixed |
| 3 | [POST events landed on an unconnected webhook output](#incident-3--post-events-landed-on-an-unconnected-webhook-output) | 2026-08-03 | 🟠 High | ✅ Fixed |
| 4 | [Dashboard field subscription is not enough — the subscribe call is mandatory](#incident-4--dashboard-field-subscription-is-not-enough) | 2026-08-03 | 🟠 High | ✅ Fixed |
| 5 | [A saved workflow is not a running workflow](#incident-5--a-saved-workflow-is-not-a-running-workflow) | 2026-08-14 | 🟠 High | ✅ Fixed |
| 6 | [Evidence lost to execution pruning](#incident-6--evidence-lost-to-execution-pruning) | 2026-08-13 | 🟡 Medium | ⚠️ Process change |
| 7 | [`me/accounts` returned empty](#incident-7--meaccounts-returned-empty) | 2026-04 | 🟡 Medium | ✅ Fixed |
| 8 | [Supabase connects in the browser but not from n8n](#incident-8--supabase-connects-in-the-browser-but-not-from-n8n) | 2026-08-19 | 🟠 High | ✅ Fixed |
| 9 | [A failure that reported itself as a success](#incident-9--a-failure-that-reported-itself-as-a-success) | 2026-08-19 | 🔴 Critical | ✅ Fixed |
| 10 | [A green credential tick that proved nothing](#incident-10--a-green-credential-tick-that-proved-nothing) | 2026-08-21 | 🟠 High | ✅ Fixed |
| 11 | [Instagram webhooks are not signed with the app secret you expect](#incident-11--instagram-webhooks-are-not-signed-with-the-app-secret-you-expect) | 2026-08-21 | 🔴 Critical | ✅ Fixed |
| 12 | [Two nodes stacked on the same spot, and the alert died](#incident-12--two-nodes-stacked-on-the-same-spot) | 2026-08-21 | 🟠 High | ✅ Fixed |
| 13 | [Verified before the write instead of after it](#incident-13--verified-before-the-write-instead-of-after-it) | 2026-08-20 | 🟡 Medium | ✅ Fixed |
| 14 | [A change that was saved, restarted, and still did not run](#incident-14--a-change-that-was-saved-restarted-and-still-did-not-run) | 2026-08-21 | 🟠 High | ✅ Fixed |
| 15 | [One API, two endpoints, two different ways to pass the same token](#incident-15--one-api-two-endpoints-two-different-ways-to-pass-the-same-token) | 2026-08-21 | 🟠 High | ✅ Fixed |
| 16 | [The setting that hides a secret also stops the workflow finishing](#incident-16--the-setting-that-hides-a-secret-also-stops-the-workflow-finishing) | 2026-08-21 | 🟠 High | ✅ Worked around |
| 17 | [401 and 403 are different answers, and the difference is the diagnosis](#incident-17--401-and-403-are-different-answers) | 2026-08-21 | 🟠 High | ✅ Fixed |
| 18 | [Refreshing an Instagram token does not kill the old one](#incident-18--refreshing-an-instagram-token-does-not-kill-the-old-one) | 2026-08-21 | 🟢 Finding | 📌 Measured |

---

## Incident 1 — Infinite DM reply loop caused by read receipts

**Date:** 2026-08-14 · **Severity:** 🔴 Critical · **Status:** ✅ Fixed

### Symptom

One inbound DM produced four identical replies in a row:

```
Shukriya message karne ka! 🙏 Hum jald jawab denge.
Shukriya message karne ka! 🙏 Hum jald jawab denge.
Shukriya message karne ka! 🙏 Hum jald jawab denge.
Shukriya message karne ka! 🙏 Hum jald jawab denge.
```

The workflow had to be unpublished manually to stop it.

### Wrong diagnoses (recorded because they cost time)

| Guess | Why it was wrong |
|---|---|
| Missing `instagram_business_manage_messages` scope | The reply was being *sent successfully* — a scope failure would return 403, not four successes |
| `messages` field not subscribed in the dashboard | Events were arriving; that was never the problem |
| Workflow was never published | True at one point, but unrelated to the loop |
| The echo guard (`is_echo`) had failed | **The echo guard was working perfectly.** This was the most misleading assumption |

An earlier draft of the playlist plan attributed a similar 2026-08-04 loop to `entry[0].id` and
`from.id` being "different ID spaces". Live payload data disproved that — on the account's own
comment both read `<IG_ACCOUNT_ID>`. That explanation was fabricated, not observed.

### Root cause

The `messaging_seen` webhook field was subscribed. It delivers a **read receipt** to the same
callback URL as messages, and a read receipt has a `messaging[]` array but **no `message` object**:

```json
{
  "object": "instagram",
  "entry": [{
    "time": 1786697987819,
    "id": "<IG_ACCOUNT_ID>",
    "messaging": [{
      "sender":    { "id": "<TEST_IGSID>" },
      "recipient": { "id": "<IG_ACCOUNT_ID>" },
      "timestamp": 1786697987215,
      "read": { "mid": "aWdfZ…" }
    }]
  }]
}
```

The extraction logic assumed any `messaging[]` array meant an actual message:

```js
event_type: {{ $json.body.entry[0].messaging ? 'message' : … }}
//                                  ↑ present on read receipts too → 'message'

is_echo:    {{ …messaging?.[0]?.message?.is_echo === true }}
//                          ↑ undefined on read receipts → undefined === true → false
```

Every condition on the DM routing rule therefore passed:

| Condition | Read receipt | Result |
|---|---|---|
| `event_type = "message"` | ✅ (wrongly) | pass |
| `is_echo = false` | ✅ (wrongly) | pass |
| `from_id ≠ account_id` | ✅ (sender really is the user) | pass |

The bot replied to a read receipt. That reply was delivered and read, generating another read
receipt, which the bot replied to, and so on.

### Evidence

Execution trace, 2026-08-14 08:59 UTC — the alternation is the signature of the bug:

| Exec | Event | `text` | `is_echo` | Outcome |
|---|---|---|---|---|
| 49 | Real message | `"Hi"` | `false` | ✅ Reply — correct |
| 50 | Echo of the bot's reply | `"Shukriya…"` | **`true`** | ✅ Dropped — guard worked |
| 51 | **Read receipt** | `""` | `false` | ❌ **Replied — bug** |
| 52 | Echo | `"Shukriya…"` | `true` | ✅ Dropped |
| 53 | **Read receipt** | `""` | `false` | ❌ **Replied — bug** |
| 54–56 | … same cycle | | | 🔁 |

Execution 50 is the proof that the echo guard was never the problem: `Route Event` output was
`[[], []]` — the echo was correctly dropped.

### Fix — two layers

**Layer 1** — `event_type` is only `message` when a `message` object actually exists:

```js
{{ $json.body.entry[0].messaging?.[0]?.message
     ? 'message'
     : ($json.body.entry[0].messaging
          ? 'messaging_other'
          : ($json.body.entry[0].changes?.[0]?.field ?? 'unknown')) }}
```

Any `messaging[]` event without a `message` object — a read receipt, and anything else Meta adds
later — becomes `messaging_other`.

**Layer 2** — the DM routing rule additionally requires `text` to be non-empty.

Two layers because an event type nobody anticipated will eventually arrive; the second layer catches
it without a code change.

**Supporting change** — the Switch node now has a fallback output wired to a no-op `Ignored Event`
node. Previously, unmatched events vanished with no trace. Now they are visible in Executions.

**The cheaper fix, found later — 2026-08-17.** Read receipts arrive only because `messaging_seen` is
subscribed. Unsubscribing it stops them at the source:

```
messaging_seen unsubscribed  →  one DM now produces 2 executions (86: reply, 87: echo dropped)
                                previously 8 executions and 4 replies
```

Both fixes were kept. The code guards protect against a field being re-enabled — on a client's app
the subscription list is not something you control or can see at a glance. But the ordering matters
and is worth stating plainly: **the first question on an unexpected event is not "which guard do I
write", it is "why am I subscribed to this at all".**

### Verification

| Exec | Event | Outcome |
|---|---|---|
| 58 | DM `"Hi"` | ✅ One reply, `message_id` returned |
| 59, 60 | Read receipt + echo | ✅ Routed to `Ignored Event` |
| 61 | Comment | ✅ One reply, comment id `17968525842133604` |
| 62 | Echo | ✅ Routed to `Ignored Event` |

Two events produced two replies. Before the fix, one DM produced eight executions and four replies.

### Transferable lessons

1. **Several event shapes arrive at one callback URL.** Observed on this account: comment, comment
   reply, DM, echo, read receipt. They are told apart by which object sits inside `messaging[]` —
   `message` for a DM or an echo, `read` for a read receipt. Never infer the event type from the
   presence of the container array; check for the specific object you need.
   *(Meta documents `message_echoes`, `messaging_seen` and `message_reactions` as separate
   subscribable fields — [Instagram Platform webhooks](https://developers.facebook.com/docs/instagram-platform/webhooks),
   Official, 2026-08-16. Which field delivered each event on this account is **not yet confirmed**;
   there is no `message_deliveries` field for Instagram.)*
2. **A guard that passes silently is worse than one that throws.** `undefined === true` returns
   `false` without complaint. Optional chaining converts a missing field into a confident wrong
   answer.
3. **The component that looks guilty usually is not.** Four identical replies looked exactly like an
   echo loop. The echo guard was working the whole time. Reading the actual payload took ten
   minutes; guessing had already taken hours.
4. **Do not invent a mechanism to explain a failure.** The earlier "different ID spaces" explanation
   was plausible and completely wrong. "Cause undetermined" is an acceptable state; a fabricated
   cause is not.
5. **Subscription hygiene beats defensive code.** Six webhook fields were subscribed; two were
   actually used. Every unused field is another event shape arriving, and every unfamiliar shape is
   a bug waiting for the right moment. Ask what you are subscribed to before you ask what guard to
   write — the answer is often that you should not be receiving the event at all.

---

## Incident 2 — Webhooks silently deliver nothing in Development mode

**Date:** 2026-08-03 · **Severity:** 🔴 Critical · **Status:** ✅ Fixed

### Symptom

The verification handshake succeeded, the callback URL showed a green tick in the App Dashboard, the
fields were subscribed — and not a single comment or DM ever arrived. No error anywhere.

### Root cause

Meta sends **zero** webhook notifications while an app is in Development mode.

> *"Your app must be set to Live in the App Dashboard for Meta to send webhook notifications."*
> — Meta Instagram Platform documentation

### Fix

App Dashboard → App Mode → **Live**. Requires a Privacy Policy URL. Does **not** require App Review
or Business Verification when the target account is your own or an added Instagram Tester.

### Transferable lesson

A green verification tick proves Meta could *reach* the endpoint. It proves nothing about whether
Meta will ever *send* to it. These are two separate systems and only one of them reports success.

---

## Incident 3 — POST events landed on an unconnected webhook output

**Date:** 2026-08-03 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

Verification (GET) worked. Real events (POST) arrived at n8n — visible in the execution list — but
nothing downstream ran.

### Root cause

The n8n Webhook node's `multipleMethods: true` option creates **one output per HTTP method**, not one
combined output:

```
output 0 → GET
output 1 → POST
```

Only output 0 was wired. Every POST landed on an output connected to nothing.

### Fix

Wire output 1 to the event-handling branch.

### Transferable lesson

An execution appearing in the list means the trigger fired, not that the workflow did anything. Open
the execution and confirm which output carried the data.

---

## Incident 4 — Dashboard field subscription is not enough

**Date:** 2026-08-03 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

`comments` and `messages` were ticked in the App Dashboard. No events arrived.

### Root cause

Meta requires **two** separate subscriptions:

| Step | What it subscribes | Where |
|---|---|---|
| 1 | The **app** to the fields | App Dashboard → Webhooks |
| 2 | The **account** to the app | `POST /me/subscribed_apps` |

Only step 1 had been done.

### Fix

```bash
curl -X POST "https://graph.instagram.com/v25.0/me/subscribed_apps" \
  -d "subscribed_fields=comments,messages" \
  -d "access_token=<IG_TOKEN>"
```

Expected: `{"success": true}`

### Transferable lesson

Two configuration surfaces that both look like "subscribe" are two different subscriptions. Neither
one warns you that the other is missing.

---

## Incident 5 — A saved workflow is not a running workflow

**Date:** 2026-08-14 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

Workflow inspection showed correct nodes and correct guards, yet live behaviour did not match.

### Root cause

```json
"active": false,
"activeVersionId": null
```

n8n separates the **draft** (what the editor shows) from the **published version** (what actually
runs). Saving updates the draft only. This workflow had never been published, so no version of it
was ever live.

### Fix

Publish explicitly. `activeVersionId` must be non-null.

### Transferable lesson

Writing a guard is not shipping a guard. Verify against the published version, and treat
`activeVersionId: null` as "this workflow does not exist yet" regardless of how correct the canvas
looks.

---

## Incident 6 — Evidence lost to execution pruning

**Date:** 2026-08-13 · **Severity:** 🟡 Medium · **Status:** ⚠️ Process change, not a fix

### Symptom

Investigating a DM failure from 3–5 August on 13 August returned zero executions.

### Root cause

n8n Cloud prunes execution data by plan. On Start/Starter: **7 days retention, 2,500 executions max**
([n8n Cloud data management docs](https://docs.n8n.io/manage-cloud/cloud-data-management/) —
Official). The evidence had already been deleted.

### Process change

- Investigate failures the same day, or reproduce them before analysing
- Copy the raw payload out of the execution into this file at the time of the incident
- Annotated executions are never pruned — tag anything worth keeping

### Transferable lesson

Observability has a retention window. A bug that is not investigated inside it must be reproduced
from scratch, and reproduction is far more expensive than reading.

---

## Incident 7 — `me/accounts` returned empty

**Date:** ~2026-04 (original Facebook/Instagram Graph API guide) · **Severity:** 🟡 Medium · **Status:** ✅ Fixed

### Symptom

`GET /me/accounts` returned an empty array despite the Instagram account being linked to a Facebook
Page.

### Wrong diagnosis

It was assumed a Business Portfolio had to be created first. That was incorrect, and it sent the work
down a long unnecessary path.

### Actual cause

Two things, both in the token generation step:

1. The Page was not selected in the token permission dialog
2. `pages_show_list` was not granted

### Fix

Regenerate the token, select the Page explicitly in the dialog, and include `pages_show_list`.
Verify with the Access Token Debugger rather than assuming.

### Transferable lesson

An empty array is not an authorisation failure and not an account-structure problem. It is usually a
scope or a selection that was skipped in a dialog. Check the token's actual granted scopes before
theorising about account architecture.

---

## Incident 8 — Supabase connects in the browser but not from n8n

**Date:** 2026-08-19 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

The n8n Postgres credential refused to save:

```
Couldn't connect with these settings
```

Two separate failures were hiding behind that one message. Each had to be cleared in turn.

### Failure A — the host the dashboard offers first is unreachable

Supabase's Connect dialog presents **Direct connection** first, with the host
`db.<project-ref>.supabase.co`. Measured from the machine running n8n:

```
getent ahostsv4 db.<ref>.supabase.co   →  (nothing)
getent ahostsv6 db.<ref>.supabase.co   →  2406:da14:18fe:3100:...
docker exec n8n-instagram nc -z -w 6 db.<ref>.supabase.co 5432
                                       →  port 5432 NOT reachable
```

IPv6 only. Supabase's own documentation lists the **Session pooler** as the option for
*"IPv4-only networks requiring persistent connections"* ([Official](https://supabase.com/docs/guides/database/connecting-to-postgres)).

**The network was ruled out before the config was blamed.** From inside the same container, both
pooler hosts answered on both ports:

```
aws-0-ap-south-1.pooler.supabase.com      :5432 ✅   :6543 ✅
aws-0-ap-southeast-1.pooler.supabase.com  :5432 ✅   :6543 ✅
```

Outbound Postgres traffic worked. The failure was configuration, not connectivity.

### Failure B — the pooler host then failed on TLS

```
self-signed certificate in certificate chain
```

The handshake reached the server; n8n could not verify the certificate chain.

### Fix

| Field | Value |
|---|---|
| Host | `aws-0-<region>.pooler.supabase.com` — **not** `db.<ref>.supabase.co` |
| User | `postgres.<project-ref>` — **not** bare `postgres` |
| Port | `5432` (Session pooler) |
| Database | `postgres` |
| Ignore SSL Issues | **ON** |

> ⚠️ **Ignore SSL Issues keeps the traffic encrypted but stops n8n verifying that the certificate
> belongs to Supabase.** Acceptable for development. The production fix is to mount Supabase's CA
> certificate into the container and use `verify-full` — carried in Still Unverified below.

### Where the Session pooler host actually is in the UI

Not where the wording suggests. **Connect** button → several sub-options appear → **Direct
connection string** → and *inside that panel*, **Session pooler**. The host, user and port are
there. A reader who takes the first host the dialog shows will get the IPv6-only one.

### Transferable lesson

**A vendor dashboard shows the connection its own network can make. It says nothing about the
network the client sits on.** Reachability has to be measured from inside the container that will
open the connection — not from the browser, and not from the host machine. Two commands (`getent`
for the address family, `nc -z` from inside the container) separated "wrong host" from "no
internet" before a single setting was changed.

---

## Incident 9 — A failure that reported itself as a success

**Date:** 2026-08-19 · **Severity:** 🔴 Critical · **Status:** ✅ Fixed

### Symptom

A customer sent a DM and never got a reply. The execution list showed **`status: success`**. No Slack
alert arrived. Nothing looked wrong anywhere.

### Root cause

The machine lost DNS for about two minutes. Execution 145 (111 seconds long) carried both failures
as ordinary output data:

```
AI Agent      → {"error": "Connection error."}
Send DM Reply → getaddrinfo EAI_AGAIN graph.instagram.com   (code: EAI_AGAIN)
```

`Send DM Reply` had `onError: continueRegularOutput` so that one failed reply could never destroy a
lead capture that had already succeeded. That setting is correct. Its side effect is not: the node
swallowed the error, passed it on as data, and **n8n recorded the execution as successful**.

The Error Trigger workflow only fires when an execution *fails*. It had nothing to fire on.

### Fix

Two layers, in this order:

1. **Retry first** — `retryOnFail` with 3 tries, 5 seconds apart, on all four outbound Instagram
   calls. A DNS blip recovers by itself and needs no human at all.
2. **Then alert** — a `Delivery Failed?` branch off `Send DM Reply` that checks whether either the
   AI Agent or the send returned an error object, and posts ⚠️ *Reply not delivered* to Slack.

It caught its first real failure the same day — an unrelated one, `Model output doesn't fit required
format`, where the structured output parser gave up after autoFix retried twice.

### Transferable lesson

**Catching an error is not the same as handling it.** Every `continueRegularOutput` creates a path
where something failed and nobody is told. The alarm has to be wired onto that path deliberately,
because the platform's own error handling can no longer see it.

---

## Incident 10 — A green credential tick that proved nothing

**Date:** 2026-08-21 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

Slack credential saved with **"Connection tested successfully"**. Every alert still failed:

```
Alert Team → {"error": "Your Slack credential is missing required Oauth Scopes"}
```

### Root cause — two separate causes, one after the other

**First:** the Slack node addressed the channel by **name** (`#leads`). n8n has to resolve a name to
an id through a lookup, and that lookup needs the `channels:read` scope, which the app did not have.

**Second, after that was cleared:** `chat.postMessage` itself still returned `missing_scope`,
because adding a scope in the Slack dashboard does nothing until the app is **reinstalled** — the
old token keeps working, without the new scope, and nothing warns you.

### Fix

The channel is now addressed by **id** (`<SLACK_CHANNEL_ID>`, `mode: "id"`) rather than by name. That
removes the lookup entirely, so `channels:read` is no longer needed and the app runs on `chat:write`
alone — fewer permissions, one less thing to break. The app was also reinstalled so the token
carries the scopes actually listed for it.

### Transferable lesson

**A connection test proves the credential is valid, not that it is permitted.** n8n's tick means the
token authenticates; it says nothing about what that token is allowed to do. The only proof of a
scope is the real call succeeding.

Second lesson: **prefer an id to a name.** A name is convenient for humans and expensive for
machines — it turns one API call into two and drags a whole permission along with it.

---

## Incident 11 — Instagram webhooks are not signed with the app secret you expect

**Date:** 2026-08-21 · **Severity:** 🔴 Critical · **Status:** ✅ Fixed

### Symptom

HMAC verification was added and **every genuine Meta request was rejected**:

```
Verify Signature → { valid: false, reason: "signature mismatch" }
Reject 401
```

Self-signed test requests passed, so the mechanism worked. Only real Instagram traffic failed.

### Wrong diagnosis

The first conclusion was "the app secret is wrong — re-copy it." It was re-copied, from the right
app, more than once. Nothing changed. That conclusion was wrong twice over, and both mistakes were
ours.

### The measurement that ended the guessing

Instead of arguing about the secret, the Code node was made to sign **six different candidate
bodies** and report all six:

```
Meta's signature : 01d01ca6cee7...
raw              : 032e4562aae6...
utf8             : 032e4562aae6...
latin1           : 032e4562aae6...
trimmed          : 032e4562aae6...
reserialised     : 032e4562aae6...
plusNewline      : 3cfe439f8e79...
```

Five variants produced an **identical** hash — proof that the body had no formatting ambiguity at
all, and that our bytes were exactly right. None matched Meta. That eliminated the body completely
and left only the secret.

### Two real causes

**1. `docker restart` does not re-read `.env`.** Every time the secret was corrected, the container
was restarted rather than recreated, so it kept serving the original value. The fix was
`docker compose up -d --force-recreate`. Until that was done, no amount of correcting the file could
have changed the result.

**2. The signing secret is the Instagram app secret, not the Facebook app secret.** Both are 32
characters, both live in the same App Dashboard. Rather than guess, the verifier was made to try
both and report which one matched:

```
{ "valid": true, "matchedWith": "instagram" }
```

⚠️ **Meta's documentation does not state this.** Both the [Graph API webhooks
page](https://developers.facebook.com/docs/graph-api/webhooks/getting-started) and the [Instagram
Platform webhooks page](https://developers.facebook.com/docs/instagram-platform/webhooks) say only
*"Generate a SHA256 signature using the payload and your app's App Secret"*, and neither
distinguishes the two secrets. This finding is **measured on this account**, not quoted from Meta.

### Also learned along the way

- Meta sends **both** `x-hub-signature` (SHA1) and `x-hub-signature-256` (SHA256). Use the 256.
- Meta retries a failed delivery *"immediately, then a few more times with decreasing frequency over
  the next 36 hours"* ([Official](https://developers.facebook.com/docs/graph-api/webhooks/getting-started)).
  While every request was being rejected, those retries piled up on top of new traffic and looked
  exactly like a runaway loop. It was not a loop — it was Meta doing what it documents.
- The verifier keeps **both** secrets and reports `matchedWith`, rather than hard-coding the one that
  won. Undocumented behaviour can change; a check that names its own answer will say so.

### Transferable lesson

**When two things could be wrong, measure one of them out of the argument.** Six candidate bodies
cost one extra webhook and settled in a single test what re-copying a secret had failed to settle in
five attempts.

And the operational one: **restarting a container is not the same as recreating it.** `restart`
keeps the environment it was born with. Anything read from `.env` needs `up -d`.

---

## Incident 12 — Two nodes stacked on the same spot

**Date:** 2026-08-21 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

The instructor reported that `Save Lead` appeared to be wired into `Signature Valid?` — two nodes
that have nothing to do with each other — and that `Signature Valid?` seemed to have two inputs.
Three separate exports of the workflow said otherwise: one input, from `Verify Signature`.

### Root cause

The canvas coordinates:

```
Signature Valid?   x = -2768,  y = 624
Handoff?           x = -2784,  y = 624      ← 16 pixels apart
```

`Handoff?` was sitting **on top of** `Signature Valid?`. Both are IF nodes, so they render
identically. What looked like one node with two inputs was two nodes in one place, and the line
arriving from `Save Lead` genuinely did end there — at the hidden node.

### What it cost

Acting on what the canvas showed, the connection was deleted. That did not remove a phantom line; it
removed `Save Lead → Handoff?`, leaving `Handoff?` orphaned and the 🔥 lead alert permanently
silent — with no error anywhere, because a missing connection is not a failure.

### Fix

`Handoff?` and `Alert Team` were moved back beside `Save Lead` (x 1440 and 1712), and the connection
was restored from the export.

### Transferable lesson

**The canvas is a rendering, not the workflow.** Two nodes at the same coordinates are
indistinguishable on screen and perfectly distinct in the file. When the picture and the export
disagree, the export is right — and deleting something on the strength of the picture removes
whatever is actually underneath.

Corollary: a **deleted connection raises no error, ever.** Everything downstream simply stops
happening. Of all the failures in this log, this is the only one that would never have announced
itself.

---

## Incident 13 — Verified before the write instead of after it

**Date:** 2026-08-20 · **Severity:** 🟡 Medium · **Status:** ✅ Fixed

### Symptom

The model was changed from `gpt-5-nano` to `gpt-5-mini`, confirmed, and reported as live. A day of
poor replies was then blamed on the prompt. A backup taken the next day showed the model actually
running was **`gpt-4o-mini`**, with no `reasoningEffort` set at all.

### Root cause

The patch script printed the model value **after editing the JSON in memory and before importing
it**. That output proved only that the script had done its job — not that n8n had accepted it. A
later patch, built from an export taken at the wrong moment, quietly carried the old value back.

Every conclusion drawn about prompt quality that day was drawn against the wrong model.

### Fix

Verification now always runs **after** the import and restart, by re-exporting from n8n and reading
the value back out of the live workflow — never from the file that was about to be sent.

### Transferable lesson

**Verify the system, not your intention.** Reading back the value you just wrote, from the same
variable you wrote it into, proves nothing. The check has to cross the boundary the change had to
cross.

---

## Incident 14 — A change that was saved, restarted, and still did not run

**Date:** 2026-08-21 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

The signature verifier was repaired through MCP `update_workflow`. The export confirmed it:

```
DATABASE  Verify Signature -> both secrets: true | matchedWith: true
nodes 42 | active true
```

The container was restarted. The next real webhook still failed — and its output carried **no
`debug` block at all**, which only the *old* version of the code could produce. The database held
one version; production was running another.

### Root cause

n8n keeps a **draft** and a **published** version of a workflow. `update_workflow` writes the draft.
Production traffic keeps running the published version until it is replaced, and **a container
restart does not promote a draft** — it simply reloads whatever was already published.

Every earlier change had gone through the CLI:

```
n8n import:workflow ... && n8n update:workflow --id ... --active=true
```

That path publishes as a side effect, so the gap never showed. The first change made purely through
MCP exposed it.

### Fix

```
mcp__n8n-local__publish_workflow  →  { success: true, activeVersionId: "11617127-…" }
```

### Why it cost so much

This one masqueraded as three different bugs. The signature check "still failed" after being fixed,
so the secret looked wrong again. The canvas showed nodes in positions the executions did not agree
with, so the editor looked stale. Each symptom pointed somewhere else, and all three had the same
cause: **the thing being inspected and the thing being executed were different versions.**

### Transferable lesson

**"Saved" and "running" are two different states, and a restart does not bridge them.** Incident 13
was the same mistake one layer up — verifying the intention instead of the system. Here the export
was the system, and it was still not the running one. The only proof that a change is live is a real
execution behaving differently.

---

## Incident 15 — One API, two endpoints, two different ways to pass the same token

**Date:** 2026-08-21 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

The Instagram token lives in an n8n **Header Auth** credential and has worked for every call in this
project. The token-refresh call, using the same credential, was rejected:

```
400 - {"error":{"message":"The parameter access_token is required.",
       "type":"IGApiException","code":100}}
```

In the same execution, moments earlier:

```
Is Token Alive → {"id":"<IG_USER_ID>","username":"bangash_residency"}
```

The same token, the same credential, the same host — one endpoint accepted it, the other did not.

### Root cause

`graph.instagram.com` does not treat its own endpoints alike:

| Endpoint | `Authorization: Bearer …` | `?access_token=…` |
|---|---|---|
| `/v25.0/me` | ✅ works | ✅ works |
| `/refresh_access_token` | ❌ rejected | ✅ required |

Meta's documentation shows only the query form for `refresh_access_token`. It never says the header
will not work — and every other call in this project proves the header normally does.

### Fix

A second credential, holding the same token in the other shape:

| Credential | Type | Holds |
|---|---|---|
| `Instagram Token` | Header Auth | `Authorization: Bearer <token>` |
| `Instagram Token (query)` | Query Auth | `access_token: <token>` |

The refresh node uses the query one; everything else keeps the header one. Both are written in the
same run when a refresh succeeds, so they cannot drift apart.

### Transferable lesson

**One API is not one contract.** Auth style can vary endpoint by endpoint inside the same host, and
the docs only show what works — never what does not. When a call is refused for a missing parameter
that is plainly present, check *where* the API expects it, not whether it is there.

---

## Incident 16 — The setting that hides a secret also stops the workflow finishing

**Date:** 2026-08-21 · **Severity:** 🟠 High · **Status:** ✅ Worked around

### Symptom

The refresh workflow ran every minute and every execution stayed **`running`** forever:

```
(354, 'running', 19:00:20, None)
(353, 'running', 18:59:20, None)
(352, 'running', 18:58:20, None)      ← five in a row, none ever finished
```

Opening one showed `runData: []` — **not a single node had executed.**

### Why the setting was there

A refreshed token passes through this workflow, and n8n's execution history is plain text on disk.
Saving it would move the secret straight back out of the encrypted credential store this whole design
exists to protect. So the workflow was configured with:

```json
"saveDataSuccessExecution": "none",
"saveDataErrorExecution": "none"
```

### Root cause

That setting is what stopped them. Nothing else was changed; flipping both back to `all` made the
very next execution complete in three seconds and run all its nodes.

### Fix

Saving is left on, and the workflow deletes its own old executions instead — a branch off the trigger
that lists this workflow's executions and deletes them through the public API. The token is exposed
in history for at most one day, then removed by the next daily run.

The cleanup branch hangs off the trigger **independently** of the refresh path, so if the API key
ever loses its execution scopes, cleanup fails quietly and the refresh still runs.

### Transferable lesson

**A privacy setting is still a setting, and it can have bugs.** This one produced no error, no log
line, and no failed execution — only work that never started. Five identical hangs looked like an
infrastructure problem; the cause was one line of configuration meant to protect a secret.

---

## Incident 17 — 401 and 403 are different answers

**Date:** 2026-08-21 · **Severity:** 🟠 High · **Status:** ✅ Fixed

### Symptom

Writing the refreshed token back through `PATCH /credentials/{id}` failed:

```
401 - {"message":"unauthorized"}
```

### First round — the request carried no usable key at all

A control test settled what `401` meant here:

```
bogus key    → 401
no key       → 401
our workflow → 401      ← indistinguishable from sending nothing
```

The n8n dashboard confirmed it from the other side: **every API key showed `Last used: Never`.** Two
keys existed, and one of them was *labelled* `X-N8N-API-KEY` — the header name had been entered as the
key's label, and inside the credential the two fields had been filled the wrong way round:

```
❌  Name: <the key>            ✅  Name: X-N8N-API-KEY
    Value: X-N8N-API-KEY           Value: <the key>
```

n8n was sending a header whose *name* was the secret and whose *value* was the header name.

### Second round — the error changed, and that was the finding

After the credential was rebuilt, the same call returned:

```
403 - {"message":"Forbidden"}
```

**That change is the whole diagnosis.** `401` means the key was never recognised; `403` means it was
recognised and is not allowed to do this. Authentication was fixed; authorisation was missing.

Proof arrived in the same execution — the cleanup branch worked:

```
Delete Execution → {"id": 362, "status": "crashed", ...}
```

So `execution:read` and `execution:delete` were present and only `credential:update` was missing.

### Fix

`credential:update` added to the API key. The next run completed the whole chain, and `app_meta`
recorded the new date — which only happens after both credential writes return the credential object.

### Transferable lesson

**Read the status code as a sentence, not as "it failed."** `401` and `403` point at two different
people: one at whoever issued the key, one at whoever granted its scopes. Treating both as "auth
broken" costs a round of guessing every time.

Second lesson: **`Last used: Never` is a fact worth going to look for.** It proved, from the server's
own records, that the key was never reaching n8n — which ruled out scopes, expiry and the endpoint in
one glance.

---

## Incident 18 — Refreshing an Instagram token does not kill the old one

**Date:** 2026-08-21 · **Severity:** 🟢 Finding · **Status:** 📌 Measured, not documented by Meta

### What happened

Building the refresh chain took several failed attempts. In four or five of them Meta issued a fresh
long-lived token and n8n failed to store it — the new token was simply lost.

Meta's documentation does not say what happens to the previous token when a refresh succeeds. If the
old one died the moment a new one was issued, every one of those failures would have taken the whole
Instagram integration down until a token was pasted in by hand.

### What was measured

Every run begins with a health check on the token still held in the credential. Across the failed
attempts:

```
exec 358 (after two refreshes): {"id":"<IG_USER_ID>","username":"bangash_residency"}
exec 357: same
exec 356: same
exec 355: same
```

**The previous token kept working.** The bot never stopped replying, through every failed attempt.

### Why it is written down

Meta's refresh response is documented — `{ access_token, token_type, expires_in: 5183944 }` — and the
conditions for refreshing are documented. **The fate of the old token is not.** This is measured on
one account, over minutes, and it is exactly the kind of claim that should not be taught as fact.

⚠️ **Do not rely on it.** It is recorded so the next person understands why a broken refresh chain
did not take the system down, not as permission to build something that depends on it.

### Transferable lesson

**Write down the disasters that did not happen.** The reason five failed refreshes cost nothing is a
fact about Meta's behaviour, and without it the next reader would conclude the design was safer than
it is.

---

## Incident 19 — The VM that was created was not the VM that was ordered

**Date:** 2026-08-31 · **Severity:** 🟡 Design constraint · **Status:** ✅ Mitigated, risk carried

### What happened

The plan was an Oracle `VM.Standard.A1.Flex` — ARM, 1 OCPU, **6 GB RAM**, because n8n's documented
minimum is 2 GB. Every attempt returned:

```
Out of capacity for shape VM.Standard.A1.Flex in availability domain AD-2.
```

A VM was eventually created and reported `Running`. Only after connecting did what it actually was
become visible:

```
$ ssh ubuntu@<VM_PUBLIC_IP> 'uname -m; free -h'
x86_64            <- not ARM
954Mi             <- not 6 GB
```

The console said "Running", which was true, and said nothing about the thing that mattered.

### Why it matters

n8n idles around 300-500 MB but spikes to 1-2 GB while an execution runs — and this workflow runs an
AI Agent, the heaviest step there is. A 1 GB box does not fail at startup; **it fails during the
execution that matters**, which is the worst possible time and the hardest to reproduce.

### The fix, and its honest limits

A 4 GB swap file, made permanent in `/etc/fstab`. Measured the next day under real load:

```
Mem:   725Mi used / 954Mi
Swap:  462Mi used / 4.0Gi
```

462 MB of live process memory is sitting on disk. Without swap that would have been an OOM kill.

⚠️ **Swap is not RAM.** Disk is orders of magnitude slower, so this trades a crash for slowness. It
is the right call for a demo and a portfolio; it is not what should be sold to a client as
production capacity.

### Transferable lesson

**Verify what was provisioned, not what was requested.** A cloud console reporting `Running` confirms
a machine exists — not that it is the machine you asked for. Two commands (`uname -m`, `free -h`)
would have caught this before an hour of setup went onto the wrong shape.

---

## Incident 20 — The database went to sleep and nothing said so

**Date:** 2026-08-31 · **Severity:** 🔴 Silent data loss · **Status:** ✅ Root cause found, structurally fixed

### What happened

Immediately after the production migration the bot was answering, executions were green, and the
system looked healthy. One execution had failed, and the global error workflow had fired — both easy
to dismiss as migration noise.

The n8n log said:

```
error: (ENOTFOUND) tenant/user postgres.<SUPABASE_PROJECT_REF> not found
```

The first theory was a broken connection string — the natural suspicion right after a host move.
That theory was wrong. A query sent from a completely different path (the Supabase MCP, not the VM)
failed too:

```
Failed to run sql query: Connection terminated due to connection timeout
```

**Two independent paths failing the same way means the problem is not in either path.** The database
itself was down — Supabase had paused the project.

### What it cost

The damage was visible in one query:

```sql
select count(*), max(last_message_at) from leads;
-- 1 | 2026-08-24 06:59:51
```

Executions had run on 2026-08-31 and **not one of them wrote a row.** The bot replied; the lead was
never recorded. A conversation happened and left no trace.

### Root cause

Supabase pauses Free Plan projects that show low activity over a 7-day period
([Official](https://supabase.com/docs/guides/platform/free-project-pausing)). The project's only
daily traffic came from the Token Refresh workflow — which lived on a **laptop that had been closed
for a week.** The pause was a downstream effect of the host, not of anything in the database.

### The structural fix

Moving to an always-on VM fixed it without a new component: the daily Token Refresh workflow reads
`app_meta` every morning, and that alone satisfies the activity requirement.

⚠️ **The gap that remains:** if that workflow ever fails quietly, the daily query stops, and seven
days later the database pauses again — with the same silent symptom. The dependency is real and is
recorded in §11b risk 3.

### Transferable lesson

**When two independent paths fail identically, stop debugging the paths.** The connection string was
the obvious suspect and was innocent; testing from outside the suspected system was what settled it
in one query.

And the older lesson, again: **an execution marked `success` is not proof that anything was stored.**
The only proof of a write is reading it back.

---

## Incident 21 — A restored instance that offered to create an owner account

**Date:** 2026-08-31 · **Severity:** 🟡 Near miss · **Status:** ✅ Avoided

### What happened

With the containers running and TLS working, the new n8n was opened in a browser. It showed:

```
Set up owner account
Email * First Name * Last Name * Password *
```

That screen means an **empty instance**. The compose file, certificates and `.env` had all been
copied — but n8n's own data lives in a Docker **named volume**, and a new volume had been created
empty on the VM. The workflows and all seven credentials were still only on the laptop.

Filling that form would have initialised a fresh instance, and the migration would have had to be
undone before it could be done.

### What the migration actually required

```bash
# on the laptop - the whole volume, not the database alone
docker run --rm -v self-hosted_n8n_data:/data:ro -v "$PWD":/backup alpine \
  tar czf /backup/n8n_data.tar.gz -C /data .
```

The tarball contained `database.sqlite` **and `config`** — and `config` holds the instance's
encryption key. Copying only the database would have restored five workflows whose credentials could
not be decrypted: no clear error, just nodes that fail at run time.

Verified after restore, by reading the database rather than trusting the UI:

```
9mDS7iW1Qh1JOaZO|1|Instagram lead generation (Webhook Setup)
InstaErrorAlerts01|1|Instagram — Error Alerts
InstaTokenRefresh1|1|Instagram — Token Refresh
credentials: 7
```

### A second thing the logs revealed

```
Recorded version change: 2.32.5 -> 2.36.9
```

The compose file pins `:latest`, so the VM pulled a newer n8n and migrated the database forward —
**one way.** Nothing broke, but the upgrade was a side effect of deploying, not a decision. For a
client system the image should be pinned to a version.

### Transferable lesson

**A setup screen on a migrated system is a warning, not a step.** It says the data did not arrive.

And: **the encryption key is part of the data.** Any n8n migration that copies the database without
`config` moves the credentials while leaving behind the only thing that can read them.

---

## Patterns Across All Twenty-One

| Pattern | Incidents |
|---|---|
| **Success signals that prove less than they appear to** — a green tick, a saved workflow, an execution in the list, a "connected" MCP server | 2, 3, 5 |
| **Two-step configuration where only one step announces itself** | 4, 5 |
| **Silent falsy values** — `undefined === true`, an empty array, an unconnected output | 1, 3, 7 |
| **Diagnosis by assumption instead of by payload** | 1, 7 |
| **A default the vendor offers first that does not fit our environment** | 8 |
| **Success that is not success** — a green tick, an execution marked success, a printed value that never reached the system, a saved version that is not the running one | 9, 10, 13, 14 |
| **Undocumented vendor behaviour** — the docs describe a simpler world than the one you are in | 11, 15, 18 |
| **The error message names the layer** — 400 vs 401 vs 403 each point at a different person to go and talk to | 15, 17 |
| **Failures that raise nothing at all** — a caught error, a deleted connection | 9, 12 |
| **The console reports the thing it was asked, not the thing that matters** — "Running" is not "the shape you ordered"; "success" is not "a row was written" | 19, 20 |
| **Free-tier services that sleep** — and say nothing when they do | 20 |
| **Data that lives somewhere other than where you looked** — a named volume, an encryption key | 21 |

> The single highest-value habit across all of these: **read the actual payload before forming a
> theory.** In every incident where a wrong diagnosis was recorded, the correct answer was already
> present in data that had not been opened.

---

## Still Unverified

| # | Item | Blocks |
|---|---|---|
| 1 | Are the two NAR statistics accurate on NAR's own site? Currently sourced from blogs citing NAR | Video script |
| 2 | ~~Supabase TLS trusted without verification~~ | ✅ **Resolved 2026-08-24** — CA mounted via `NODE_EXTRA_CA_CERTS`, Ignore SSL Issues off, handshake verified. ⚠️ Note: n8n has **no** `verify-full` mode; the wording in this row was wrong |
| 3 | That Instagram Login webhooks are signed with the **Instagram** app secret is measured on this account, not documented by Meta. It could change, and it may not hold for Facebook Login apps | Anything taught on camera about signature verification |
| 4 | A rejected webhook currently answers 401, which Meta retries for 36 hours. Whether answering 200 to a forged request (accepting nothing, but stopping the retries) is the better behaviour is undecided | Production traffic under abuse |
| 5 | Whether 954 MB + 4 GB swap holds under **concurrent** AI executions. Measured only under single-conversation load | A client promise. Not a demo blocker |
| 6 | Whether the daily Token Refresh workflow is reliable enough to be the sole thing keeping Supabase awake | Silent pause recurring — Incident 20 |

### Resolved

| # | Item | Resolution |
|---|---|---|
| 1 | Is the `media` object present in real comment payloads? | ✅ **Confirmed 2026-08-14**, execution 61: `"media": { "id": "<MEDIA_ID>", "media_product_type": "FEED" }`. Previously only a third-party example — now measured on this account |
| 2 | Why did the DM reply fail / loop? | ✅ Incident 1 |
| 3 | What caused the 2026-08-04 loop, previously recorded as "undetermined"? | ✅ Almost certainly Incident 1 — read receipts. Same account, same guards, same signature |
| 4 | Does the private reply need `me/messages` or the explicit `{IG_ID}`? | ✅ **Bypassed 2026-08-14** — `{{ $json.account_id }}` from the payload is the documented form and requires no hardcoding. Verified live, execution 63 |
| 5 | Does the token carry the scope private replies need? | ✅ **Confirmed 2026-08-14** — `instagram_business_manage_comments` is present; a missing scope would have returned 403 rather than a `message_id` |

---

*Every payload, error message and execution ID in this file was captured from a live run. None are
reconstructed from memory.*
