# Domain Knowledge — Instagram Real Estate Lead Capture

**Created:** 2026-08-19 · **Last verified against the running system:** 2026-09-01
**Purpose:** the factual base the assistant's behaviour is derived from — what a Pakistani property
listing actually carries, what buyers actually ask, and what is genuinely known about handling
property enquiries in Instagram DMs.
**Parent documents:** [`solution-design.md`](./solution-design.md) · [`v2-implementation-plan.md`](./v2-implementation-plan.md)

> **Why this document exists.** The schema, the qualification questions and the greeting were all
> designed before anyone checked what a property listing in this market actually contains. Those are
> domain claims, and a domain claim asserted confidently is the easiest way to sound correct while
> being wrong.
>
> **Every statement here carries a source and a confidence label** — Official, Measured, or
> Directional. Where no credible source could be found, that absence is recorded rather than filled
> in with something plausible. Sections marked Directional inform design decisions; they are never
> quoted as fact and never spoken on camera.

### How to read the confidence labels

| Label | Meaning |
|---|---|
| **Official** | The vendor's or platform's own product, documentation, or public statement |
| **Measured** | Observed directly in this system, with the observation recorded |
| **Directional** | A blog, vendor claim, or estimate. Usable for design, never as fact |

### Corrections made to this document

Both were found by reading the running system after this document had already been written, and both
are kept on the record because the failure mode matters more than the individual errors.

| Date | What was wrong | Corrected to |
|---|---|---|
| 2026-08-19 | Recorded `Bangash Estates` as the decided business name, while the live system had said `Bangash Residency` from the start | §1 |
| 2026-08-19 | The schema gap analysis was written against the column list in `solution-design.md` rather than the live table, proposing two columns that already existed | §3, §4 |

> **The rule both produced: a document is not the system. Read the system.**

---

## Table of Contents

1. [Business Scope — Decided](#1-business-scope--decided)
2. [What a Pakistani Property Listing Actually Carries](#2-what-a-pakistani-property-listing-actually-carries)
3. [Gap Analysis — the `listings` Table vs Reality](#3-gap-analysis--our-listings-table-vs-reality)
4. [Proposed Listings Schema](#4-proposed-listings-schema)
5. [Money and Payment Terms](#5-money-and-payment-terms)
6. [What Buyers Ask, and Which Field Answers It](#6-what-buyers-ask-and-which-field-answers-it)
7. [Instagram DM Practice — What Is Documented and What Is Not](#7-instagram-dm-practice--what-is-documented-and-what-is-not)
8. [What This Changes in the System Prompt](#8-what-this-changes-in-the-system-prompt)
9. [The BUSINESS Block](#9-the-business-block)
10. [Sources](#10-sources)
11. [Open Questions](#11-open-questions)

---

## 1. Business Scope — Decided

| | |
|---|---|
| **Business name** | **Bangash Residency** |
| **What it does** | **Sale only.** No rentals, no property management, no construction |
| **Where** | Karachi. **Bangash Residency** is one 6-floor building — one 3-bed portion per floor. The business carries the building’s name |
| **What is sold** | Residential **portions**, 5 Marla, 3 bed + drawing room, all under PKR 1 Crore |
| **Agent name** | Shahzain Bhai |
| **Channel** | Instagram — comments and DMs |

### On the business name — decided 2026-08-19

**`Bangash Residency` is the business name**, the same name as the building. The earlier proposal
`Bangash Estates` was dropped: a one-building operation carrying a separate agency name invites the
question *"which other projects do you have?"*, and the honest answer is none.

> ⚠️ This section previously recorded `Bangash Estates` as decided, while the live system had been
> saying `Bangash Residency` throughout — in the `Build Context` BUSINESS block and in the agent's
> system prompt. See *Corrections made to this document* above.

On the industry word: it is **estate**, not *state*. A *state* is a country or a province; an
*estate* is property. That distinction still governs any copy written for this business, even
though the name itself no longer carries the word.

### Sale-only has a consequence the assistant must handle

The assistant currently asks *"buy, rent, or invest?"* — that question offers something the business does
not sell. Two fixes, both required:

1. The qualification question drops **rent** and becomes *buy or invest*
2. When a customer asks about rent, the assistant says plainly that this business only handles sales.
   **This alone is not a handoff trigger** — it is an answer, and handing off every rent enquiry
   would flood the human with conversations that have no deal in them.

---

## 2. What a Pakistani Property Listing Actually Carries

Taken from Zameen.com — Pakistan's dominant property portal — by reading its own Karachi listing
pages. **Official** (the vendor's own product), fetched 2026-08-19.

### Per-listing attributes shown on a results page

| Attribute | Example seen | Note |
|---|---|---|
| Price | `PKR 1.45 Crore` | Displayed in Crore/Lakh, not raw digits |
| Area | `125 Sq. Yd.` | **Sq. Yd. is the primary display unit for Karachi** |
| Bedrooms | `3` | |
| Bathrooms | present as a filter and a listing attribute | |
| Location | `Bahria Town - Precinct 27, Bahria Town Karachi` | Two levels: society, then precinct/phase |
| Property type | Villa · Bungalow · House | Shown in the title and as a filter |
| Possession | `Ready To Move` | A badge, not a free-text field |
| Installments | `PKR 6.25 Lakh/month` | Shown **on the listing card itself** |
| Added / Updated | `Added: 29 minutes ago` | Freshness is displayed prominently |
| Verification | `Verified` badge, seller tier (`Titanium`) | Trust signalling |
| Views | `41` | |

### Property subtypes offered as filters

Flats/Apartments · Houses · Upper Portions · Lower Portions · Penthouse · Farm Houses

Plus the top-level split: **Homes · Plots · Commercial**.

> ⚠️ This is the list Zameen's Karachi *Homes* page exposes. It is not asserted to be every property
> type used in Pakistan — only what this page showed.

### Area units

`Sq. Yd.` is the display default on Karachi pages; `Marla` and `Kanal` are also supported (Zameen
ships a unit converter). **The unit matters:** "5 Marla" and "125 Sq. Yd." are different numbers for
overlapping sizes, and a listing that stores a bare number with no unit cannot be quoted safely.

### The one thing Zameen displays that we had not considered at all

**Installments, on the card.** Not buried in a detail page — on the search result itself. That
placement is the evidence that instalment terms are a first-order buying question in this market,
not an edge case.

---

## 3. Gap Analysis — Our `listings` Table vs Reality

Current columns: `listing_id` · `media_id` · `title` · `area` · `size` · `beds` · `price` · `status`

| Real attribute | In our table? | Consequence of the gap |
|---|---|---|
| Price | ✅ `price` | — |
| Bedrooms | ✅ `beds` | — |
| Size | ✅ `size` | Stores the unit inline — `"5 Marla"`. **Corrected 2026-08-19** — see the note below |
| Location | ⚠️ `area` | Flat. No floor or project, which is how a portion is actually identified |
| Bathrooms | ❌ | A filter dimension on Zameen's Homes page. The assistant cannot answer "washroom kitne hain?" |
| Property type | ✅ `type` | Already present — `house`, `portion`. **Corrected 2026-08-19** |
| Possession | ❌ | "Kab possession milega?" has no grounded answer |
| Installments | ❌ | The question Zameen puts on the card has no answer at all |
| Down payment | ❌ | Same |

> ⚠️ This analysis was first written against the column list in `solution-design.md` rather than the
> live table, which held three undocumented columns — `type`, `features` and `agent`. Two proposed
> additions were therefore redundant: `property_type` duplicated `type`, and `size_unit` was
> unnecessary because `size` already carries its unit inline. See *Corrections made to this document*.

**Purpose (sale vs rent) is deliberately not added** — §1 fixes the business to sale only. Adding a
column whose every row would read `sale` is noise. If rentals are ever introduced, this is the first
column to add.

---

## 4. Proposed Listings Schema

Existing columns stay unchanged; nothing is renamed, so no workflow expression breaks.

| New column | Type | Justification |
|---|---|---|
| ~~`property_type`~~ | — | **Withdrawn.** `type` already exists in the sheet |
| `baths` | number | Zameen filter dimension (Official) |
| ~~`size_unit`~~ | — | **Withdrawn.** `size` already stores `"5 Marla"` with its unit |
| `location_detail` | text — project + floor | Zameen shows `Society - Precinct N` (Official). Here it carries the floor, which is what separates one portion from the next |
| `possession` | text — `Ready to Move` / `Under Construction` | Zameen badge (Official) |
| `down_payment` | number (PKR) | Payment-plan structure is standard in this market — §5 (Directional) |
| `installment_monthly` | number (PKR) | Zameen shows a monthly instalment on the card (Official) |
| `installment_months` | number | Needed to make `installment_monthly` meaningful. **Our own addition** — no source shows this as a listed field |

⚠️ `installment_months` is the only proposed column with no external justification. It is included
because a monthly figure without a duration cannot be quoted honestly, and the bot must never state
a payment term it cannot complete.

### Rows that do not offer instalments

Leave `down_payment`, `installment_monthly` and `installment_months` **empty**. Empty means "not
offered", and the system prompt must say so — otherwise the model will treat a blank as "unknown"
and hand off, or worse, guess.

---

## 5. Money and Payment Terms

⚠️ **Everything in this section is Directional.** Every source found is an agency or portal blog
marketing its own services. No official regulator publication, and no independent study, was found.
**These numbers must not be quoted on camera or written into a listing.**

| Claim | Source | Confidence |
|---|---|---|
| **Karachi:** down payment ~**20%**, balance over **48 months**, monthly/quarterly/semi-annual | [Sohni Saiban](https://sohnisaiban.com/flats-for-sale-in-karachi-on-installments/) · [Alfatah Builders](https://www.alfatahbuilders.com/apartment-with-installments-in-karachi) | Directional |
| Instalment plans carry a markup hidden in the base price — one source claims ~29% | [Narkin's Builders](https://www.narkinsbuilders.com/blog/2026/01/apartment-installments-karachi-real-cost-january-2026) | Directional |
| Down payment commonly ~10–15% of the amount paid to the builder | [Graana](https://www.graana.com/blog/tips-for-investing-in-real-estate-on-installment-plans/) | Directional |
| Instalments run monthly, quarterly or biannually; some societies offer plans up to 60 months | [Graana](https://www.graana.com/blog/tips-for-investing-in-real-estate-on-installment-plans/) · [CDB Real Estate](https://cdbrealestate.com/houses-on-installment-guide-for-overseas-pakistanis-in-bahria-town-dha-lahore/) | Directional |
| Possession may transfer after a large share of payment is made | [CDB Real Estate](https://cdbrealestate.com/houses-on-installment-guide-for-overseas-pakistanis-in-bahria-town-dha-lahore/) | Directional |
| Transfer fee varies by location and property type | [Precise Group](https://precisegroup.pk/property-transfer-process-in-islamabad-fees-steps-2026/) | Directional |

**What this section is actually for:** it establishes that these *fields belong in the data model*.
It establishes nothing about what the numbers should be. Every number belongs to a specific listing
and comes from the seller, never from this document.

---

## 6. What Buyers Ask, and Which Field Answers It

| Question | Answered from | Status |
|---|---|---|
| "Price kya hai?" | `price` | ✅ works today |
| "Available hai?" | `status` | ✅ works today |
| "Kitne bed hain?" | `beds` | ✅ works today |
| "Kahan hai exactly?" | `area` + `location_detail` | ⚠️ partial — precinct missing |
| "Kitni jagah hai?" | `size` + `size_unit` | ⚠️ number without a unit |
| "Washroom kitne hain?" | `baths` | ❌ |
| "House hai ya portion?" | `property_type` | ❌ |
| "Possession kab milega?" | `possession` | ❌ |
| "Installment par milega?" | `installment_monthly` + `installment_months` | ❌ |
| "Down payment kitni?" | `down_payment` | ❌ |
| "Kya kya available hai?" | the catalogue read | ✅ added 2026-08-18 |
| "Rent par hai?" | — | Answer plainly: sale only |
| "Kam ho sakta hai?" | — | Handoff. The bot never negotiates (`solution-design.md` §8) |

**Six of thirteen common questions currently have no grounded answer.** Each one is a moment where
the bot says "the team will confirm" — and §8 trigger 6 turns two of those into a handoff. That is
the real cost of the schema gap: it does not just weaken answers, it manufactures handoffs.

---

## 7. Instagram DM Practice — What Is Documented and What Is Not

### What was found

| Claim | Source | Confidence |
|---|---|---|
| The assistant should know which post, reel or ad started the conversation, and the approved details for that property | [TailorTalk](https://tailortalk.ai/blogs/instagram-automation-for-real-estate-dms-site-visits) | Directional |
| Qualify on budget, location preference and property type before routing to an agent | [SetSmart](https://setsmart.io/blog/real-estate-chatbot) | Directional |
| The goal is a booked viewing or call, not the DM itself | [SetSmart](https://setsmart.io/blog/real-estate-marketing) | Directional |
| Collect only what is needed to answer, qualify, schedule or hand off | [SetSmart](https://setsmart.io/blog/real-estate-chatbot) | Directional |

### What was **not** found — stated plainly

**No official, academic, or independent source on handling property enquiries in Instagram DMs was
found.** Every result was a vendor blog selling an automation product. One of them cites "828K AI DM
conversations" and a "106% lift in booked calls" — that is the vendor's own unaudited number and it
is **deliberately not used anywhere in this project.**

**Consequence:** this section may inform design, and may not be quoted as fact in a video, a README,
or an interview. If a claim from here is ever spoken aloud, it must carry the words "according to
automation vendors".

### The one point that survives independent confirmation

*"The assistant should know which post started the conversation"* — this is not merely advice, it is
what Meta's payload makes possible: `changes[0].value.media.id` arrives with every comment event.
The design already uses it (`Find Listing`). Vendor blogs recommend it; the platform's own API is
what proves it is achievable.

### From the Agent Factory vertical guide

The [Panaversity Agent Factory](https://agentfactory.panaversity.org/docs/ecosystem/choosing-your-vertical)
scores real estate **7/10** on selling ease — *"Measurable work, few regulations"* — with the
weakness *"Buyers are small and scattered. Processes are informal."* It holds **longlist status**
there and has not been run through that framework's eight tests.

Two things follow, and both validate decisions already made:

1. **"Processes are informal"** is precisely why the `listings`/`leads`/`messages` tables are the
   system of record. There is no authoritative external API for a Pakistani agency's inventory. The
   table is the truth, and grounded generation (`solution-design.md` §7) is what makes that truth
   reach the customer intact.
2. That guide's own rule — **build the System of Record before selling** — is the order this project
   happened to follow: `listings`, `leads` and `messages` existed before the agent did. The AI sits
   on top of the record, not in place of it.

> ⚠️ **Updated 2026-08-24.** This section originally said "Sheets tabs" and named `Listings`/`Leads`/
> `Messages` — the store moved to Supabase Postgres on 2026-08-19 (`solution-design.md` §4, Decision
> 23), before this file was written. The point itself (system-of-record-first) is unchanged; only the
> storage technology named here was wrong.

---

## 8. What This Changes in the System Prompt

| # | Change | Driven by |
|---|---|---|
| 1 | Qualification asks **buy or invest**, never rent | §1 — sale only |
| 2 | A rent enquiry gets a plain answer, **not** a handoff | §1 |
| 3 | Never quote a size without its unit | §2 — `size_unit` |
| 4 | An empty `installment_monthly` means **instalments are not offered on this property** — say so; do not treat it as unknown and do not hand off | §4 |
| 5 | Location is stated as society **and** precinct when `location_detail` exists | §2 |
| 6 | The business introduces itself by name on a greeting | §9 |

---

## 9. The BUSINESS Block

A static section added to `Build Context`, so the assistant can introduce itself without inventing
anything. Rule 3 of the system prompt forbids inventing a business name — which means that until
this block exists, the assistant *cannot* introduce itself at all.

```
=== BUSINESS ===
name: Bangash Residency
describe it to customers as: a 6 floor building in Karachi where we sell 3 bed portions
internal guardrail, never quote these words: it is ONE building, not a chain and not a
    society, and there is no second Bangash Residency. This line exists to stop you
    claiming a business that operates across the city. Do not repeat the phrase
    "one building" to a customer - use the description above.
what we do: Sale only - no rentals, no property management, no construction.
the building: 6 floors, one 5 Marla 3 bed portion with drawing room on each floor
agent: Shahzain Bhai
```

**Verified 2026-09-01** by reading the `Build Context` node in the running production workflow.

### Why the block separates description from guardrail

The first version of this block stated the constraint and the sales copy in the same sentence. The
model, correctly following the instruction to use only what is in `BUSINESS`, then said this to a
customer:

> *"…3 bed portions **in one building**."*

Every word was true and grounded. It was still wrong copy — a phrase written to stop the model
*overclaiming* had been read as a phrase to *say*.

The fix was structural, not a new rule: the block now has one line the model may quote (`describe it
to customers as`) and one line it must obey but never repeat (`internal guardrail`).

> **Transferable point:** a constraint and a customer-facing description are different artefacts. If
> they share a field, the model will eventually read the constraint as copy — and it will be
> impossible to call the output a hallucination, because it came from the context you supplied.

No real society is named. Naming a real one — Bahria Town, DHA — would attach this fictional
inventory to an actual development, and every price in it would then be a false claim about a real
place. A project name of our own carries the location honestly.

A greeting then becomes possible and grounded:

System prompt rule 17 mirrors the customer’s language, so the greeting has two forms and the
customer’s own words pick which one is sent.

> Customer wrote **"Salam"** — Roman Urdu:
> *"Assalam o alaikum! Bangash Residency se — hum Karachi mein 3 bed residential portions sale
> karte hain. Aap kis tarah ki property dhoond rahe hain?"*
>
> Customer wrote **"Hi"** — English:
> *"Hello! This is Bangash Residency — we sell 3-bed residential portions in Karachi. What kind of
> property are you looking for?"*

> ⚠️ Nothing outside this block may be said about the business. No years in operation, no number of
> properties sold, no awards, no team size. Those are the easiest lies for a model to tell and the
> most damaging for a real agency.

---

## 10. Sources

| Source | Used for | Confidence | Checked |
|---|---|---|---|
| [Zameen — Houses for Sale in Karachi](https://www.zameen.com/Houses_Property/Karachi-2-1.html) | Per-listing attributes, price format, area unit | **Official** (vendor's own product) | 2026-08-19 |
| [Zameen — Homes in Karachi](https://www.zameen.com/Homes/Karachi-2-1.html) | Filter dimensions, property subtypes, unit options | **Official** | 2026-08-19 |
| [Graana — Installment Plans](https://www.graana.com/blog/tips-for-investing-in-real-estate-on-installment-plans/) | Down payment and instalment structure | **Directional** — agency blog | 2026-08-19 |
| [CDB Real Estate — Houses on Installment](https://cdbrealestate.com/houses-on-installment-guide-for-overseas-pakistanis-in-bahria-town-dha-lahore/) | Instalment duration, possession timing | **Directional** — agency blog | 2026-08-19 |
| [Precise Group — Property Transfer Process](https://precisegroup.pk/property-transfer-process-in-islamabad-fees-steps-2026/) | Transfer fee variability | **Directional** — agency blog | 2026-08-19 |
| [SetSmart — Real Estate Chatbot](https://setsmart.io/blog/real-estate-chatbot) · [DM Playbook](https://setsmart.io/blog/real-estate-marketing) | DM qualification practice | **Directional** — vendor blog | 2026-08-19 |
| [TailorTalk — Instagram Automation for Real Estate](https://tailortalk.ai/blogs/instagram-automation-for-real-estate-dms-site-visits) | Post-context requirement | **Directional** — vendor blog | 2026-08-19 |
| [Panaversity Agent Factory — Choosing Your Vertical](https://agentfactory.panaversity.org/docs/ecosystem/choosing-your-vertical) | Vertical scoring, system-of-record principle | **Directional** — course material, real estate untested there | 2026-08-19 |

---

## 11. Open Questions

| # | Question | Blocks | Status |
|---|---|---|---|
| 1 | ~~Which size unit do the seeded listings use?~~ | — | ✅ **Marla.** `size` stores `"5 Marla"` as text |
| 2 | ~~Do any demo listings offer instalments?~~ | — | ✅ All six do: 20% down, 48 months |
| 5 | The seeded prices sit inside Zameen's observed PKR 72–99 Lakh band for 5 Marla 3-bed Karachi property, but no source was found for **portion** prices specifically at that level — the sourced portion listings were all PKR 3–7 Crore in prime localities | Nothing. Demo data | ⚠️ Known. Prices are plausible, not verified |
| 3 | Is there an official Pakistani source for property transfer fees, rather than agency blogs? | Any future RAG content on process | ⬜ Not found in this pass |
| 4 | Does the Agent Factory guide describe property in more depth elsewhere? The fetched page mentions it once | Nothing — informational | ⬜ Open |

---

*Every claim in this file carries a source at the point of use. A claim added later without one does
not belong here.*
