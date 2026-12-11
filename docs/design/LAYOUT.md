# MyPrayer layout specification (supersedes "right drawer for everything")

Owner decision, 2026-12-05. It replaces the right-drawer rule recorded in `docs/baseline/BASELINE.md` §Scope, `docs/milestone1/EVIDENCE.md` §2–3 and `docs/modules/BACKLOG.md` ("approved imagery and the right drawer").
- **Signed-in workspaces** use a left sidebar with role-aware modules and expandable submenus, and full pages for primary workflows.
- **The right drawer** is kept only for quick contextual actions, brief read-only details and compact edits.
- **The visual reference** is the Ministry oversight overview: realistic grayscale editorial illustrations of Karnataka temple architecture, people and real workflows; a wide hero with the image on the right fading into the title; richly illustrated module cards.

This document consolidates design review rounds 1–10.

## 1. Decisions (round 10 resolution of open tradeoffs)
| Topic | Decision |
|---|---|
| Baseline | Ministry tokens: 16px Georgia, near-white surfaces, muted Karnataka gold and red accents (§3) |
| Large art | Landing surfaces only: sign-in, Temple overview, Ministry overview, public landing. Work pages carry no illustration (§2) |
| Missing art | No substitute illustration and no diagram art. Overview cards without approved art use the **work tile**: same 5:2 frame, stone fill, functional icon and module name. In a card row, art cards come first and work tiles follow them, all in the same 5:2 frame (§2.4). Briefs are in §2.5 |
| Interim reuse | Where the subject genuinely fits (§2.1). Each reuse is listed in §2.5 for replacement |
| Overview content | "Next steps" (data-driven, no counts of permissions) and illustrated cards for built modules only. Permission-only areas are listed under Identity & Access → Your access |
| Display names | Temple names from the registry wherever an institution ID was shown (workspace header, overview, sign-in assignment list). Jurisdictions have no registry names yet, so their IDs stay, labelled as codes |
| Consequential actions | The existing required reason, plus a consequence sentence beside the button and a button label that states the effect. No second modal, so the keyboard flow is unchanged and nothing can be submitted twice (§6). 2026-12: a centred confirm modal exists for forms that opt in with `data-confirm`; no existing form opts in, so these flows are unchanged |
| Drawers kept | Permission conditions; slot detail (capacity, open/close, holds) over the slots page; audit event detail over the filtered audit table; district temple quick view (and its inspection/exception detail) |
| Public site | In scope: the shipped visitor pages `#visit`, `#search`, `#service/0–3` share the tokens and get a responsive public header. The Wave 1 staff prototype pages stay hidden behind the staff service, as nginx does today |
| Printer output | Separate and unchanged (`print.css`, printing phase) |
| Sign-in art | Interim: `temple-login` (Hoysala carved pillars), shown with the shared fade treatment. Illustrated replacement brief A5 |

## 2. Artwork
### 2.1 Map (Ministry style; `alt=""`, decorative; the card title carries the meaning)
| Surface | Image | Status |
|---|---|---|
| Ministry hero | `ministry/hero` | approved reference |
| Ministry cards: registry, inspections, governance, performance, finance, audit | their own images | approved |
| Ministry: Darshan & seva catalogue | `module-4` (aarti before the shrine) | interim reuse (was a duplicate of `registry`) |
| Temple hero | `temple-hero` (carved gateway) | approved |
| Temple: E-ticketing setup | `module-4` | fits (the offering itself) |
| Temple: Counter | `print-counter` (Wave 1, "Temple Counter 01") | fits |
| Temple: Gate & admission | `ministry/performance` (entry queue, attendant) | interim reuse |
| Temple: Refunds & settlement | `ministry/finance` | interim reuse |
| Temple: Audit & lineage | `ministry/audit` | interim reuse |
| Temple: Devices | — | work tile (brief A2) |
| Sign-in, role selection, My assignment | `temple-login` | interim (photograph) |
| Public landing | existing gateway hero | unchanged |
| Public directory card | existing temple image | unchanged |

**Retired:** the 12 diagram SVGs as card art (`temple`, `staff`, `tariff`, `photo`, `audit`, `governance`, `support`, `device`, `gate`, `tender`, `role-select`, `role-select-wide`); `sample-operator` (a lifelike portrait, never decorative). **Unused but kept** for future modules: `module-2` donations, `module-3` rooms, `module-5` annadana, `module-6` works.

### 2.2 Crops (one registry, `src/art.ts`: file, focal point, decorative)
- **Overview cards: 5:2.** Columns: 3 at 1200px and above, 2 at 700–1199px, 1 below 700px. Image height is width × 0.4, so 143px on a 390px phone.
- **Each image has a focal point** (an `object-position` value) so the 3:1, 2:1 and 4:1 sources keep their subject.
- **Hero:**
  - 1024px and above: the image fills the right 58%, the band is 220–300px tall, and a mask fades it from 0 to 42%.
  - 600–1023px: the same at 55% width.
  - Below 600px: the image sits behind the title at 0.35 opacity and the band is 180px tall.

### 2.3 Functional icons
`assets/staff/icons.svg`, a sprite drawn in the text colour with a 1.5px stroke, shown at 20px, always beside a text label.
- **Navigation:** overview, ticketing, counter, gate, refunds, devices, audit, registry, districts, catalogue, identity, modules, menu, close.
- **Status:** admitted, refused, pending, approved, rejected, warning.

### 2.4 Work tile (no approved art)
Same 5:2 frame, `--stone` fill, a hairline border, the 40px module icon in `--ink-2`, and no text inside the image. The card title and description sit below it, as on illustrated cards.

### 2.5 Missing-art briefs (pencil-grayscale editorial, Karnataka architecture, real staff at work; masters at least 1600px for heroes and 920px for cards)
- **A1 Gate:** an attendant at a Karnataka temple entrance scanning a printed ticket's QR with a handheld; devotees queued behind. Replaces the shared `performance`.
- **A2 Devices:** support staff setting up a counter terminal, a receipt printer and a gate tablet at a temple counter.
- **A3 Refunds & settlement:** an accountant reconciling the day's counter collections in a temple office, with a refund slip being handed back. Replaces the shared `finance`.
- **A4 Ministry Darshan & seva catalogue:** officials reviewing a seva list on a clipboard, with a temple courtyard behind them.
- **A5 Sign-in:** an illustrated Hoysala or Dravidian temple entrance. Replaces the photograph.
- **A6 Temple audit:** a temple-level auditor with a counter register.
- **A7 Higher-resolution masters** for the existing Ministry and temple art.

## 3. Shared design system (one stylesheet family; no route-specific styling)
- `/staff/tokens.css`: custom properties, base typography, brand mark, focus, buttons and inputs. Used by staff pages, sign-in and the public site.
- `/staff/app.css`: shell, sidebar, hero, cards, page head, sections, tables, forms, status chips, drawer.
- **Retired:**
  - `temple.css`, `drawer.css` and `sign-in.css`, folded into the two files above
  - Ministry's inline `<style>`, so the CSP drops `style-src 'unsafe-inline'`
  - the public site's duplicated base rules, which now come from the tokens
- `print.css` stays separate (printer output).

### 3.1 Tokens (starting values)
```
--font: Georgia, 'Times New Roman', serif        --size: 16px; line-height 1.5
--t-xs 13px  --t-sm 14px  --t-md 16px  --t-lg 18px  --t-h3 20px  --t-h2 24px  --t-h1 32px  --t-hero clamp(32px,4vw,56px)
--ink #151515   --ink-2 #4f4b44 (≈8.6:1 on --surface)   --line #d8d5cc   --line-strong #b9b5aa
--surface #fdfdfd (page)   --panel #ffffff (cards, sidebar)   --stone #f3f1eb (fills, table heads, tiles)
--gold #e8c300 (bars, active indicator)  --gold-soft #fbf3c8  --gold-ink #7a5c00 (focus ring, links on hover; 6.4:1)
--red #b3262e (brand mark, danger text; 6.3:1)   --ok #1f6b2a  --ok-bg #e6f3e3  --warn-bg #fff4d6  --danger-bg #fbe6e3
--space 4 8 12 16 24 32 48     --gutter clamp(16px, 2.5vw, 40px)     --radius 10px (cards)  --radius-s 6px (inputs, buttons, images)
--header 56px   --sidebar 256px   --drawer min(480px, 100vw)   --measure 72ch   --form 40rem   --touch 44px
```

### 3.2 Components (`src/layout.ts`, server-rendered, work without script)
- **Top bar** (56px, sticky, white, bottom border):
  - menu button (below 960px, or collapses the sidebar on desktop)
  - the brand "pray" with the gold-over-red mark
  - the workspace name
  - right side: the temple display name or ministry scope, the role, **My assignment**, **Sign out**. Below 600px these two move into the sidebar footer.
- **Sidebar** (256px, white, right border):
  - module groups as `<details>` with a `<summary>` (icon and label) and sub-links
  - the active group open, the active link `aria-current="page"` with a 3px gold bar
  - footer: Identity & Access (Your access, My assignment, Sign out)
- **Page frame:** `<main id="main">` with gutters `--gutter` and 24px top padding. No maximum width for tables or grids; paragraphs are capped at `--measure` and forms at `--form`.
- **Page head:**
  - breadcrumb (a parent link)
  - the `h1` (32px)
  - a subtitle (`--ink-2`)
  - optional status chips and primary actions on the right; they wrap below the title at narrow widths
- **Hero** (landing only): as §2.2. Above the title, an eyebrow ("Karnataka · HRI&CE" or the temple display name); below it, the scope line.
- **Card:** a 5:2 image or work tile, then the title (20px) and a one-line task description (`--ink-2`, 14px), with 12px padding and radius 10. The whole card is a link with a visible focus ring.
- **Section:** an `h2` (24px) with an optional "section actions" slot. Sections are separated by a 1px line and 32px of space.
- **Table:** inside `.table-wrap`, which scrolls horizontally on its own, never the page.
  - 14px text; cells 8px × 12px; `--stone` header row, sticky inside the wrap
  - numbers right-aligned with tabular figures; status columns use chips
  - every table has a `<caption>` (visually hidden when the section heading already says it) and `th scope`
- **Forms:**
  - labels above fields; 16px inputs at least 40px tall (44px on touch screens)
  - one primary button (ink background, white text); secondary is outlined; danger uses the red outline
  - the existing `data-form-error` alert slot directly under the button
- **Status chip:** a 13px pill with an icon and text, as `--ok-bg`, `--warn-bg`, `--danger-bg` or `--stone`. Colour is never the only signal.
- **Drawer:**
  - right side, `--drawer` wide, keeping the rangoli heading ornament
  - back and close controls; Escape closes
  - focus goes to the heading, then back to the opener when it closes
  - the page underneath keeps its filters, scroll position and focus
- **Footer** (in every frame): "MyPrayer · Karnataka HRI&CE · local synthetic build", 13px `--ink-2`, top border, the same gutters as main.

### 3.3 Variants
- **Workspace:** top bar, sidebar, main and footer.
- **Sign-in:** a full-height split. The art panel takes 44% (min 360px) and the form column takes the rest, with the form capped at 28rem. Below 900px, the art becomes a 160px band above the form. The same top bar shows the brand only.
- **Public:** the public top bar (brand, *Visit a temple*, *Services*, *Help*, *Staff login*); below 900px the links collapse into a menu button. Same tokens and footer.

### 3.4 Page audit checklist (every page family)
1. The top bar, gutters, footer and fonts come from the shared tokens; there are no inline or page-specific styles.
2. There is exactly one `h1`, and headings never skip a level.
3. The active navigation item is marked, and the page has a stable URL.
4. There is no horizontal page scroll at 320, 390, 768, 1024, 1440 or 1920px. Only `.table-wrap` may scroll.
5. Paragraphs are at most 72ch and forms at most 40rem; tables and grids use the full width.
6. In every card row, art cards come before work tiles; images keep their 5:2 or hero ratio.
7. Focus is visible on every control, and the tab order follows the reading order.
8. Tables have a caption or label, and headers have `scope`.
9. Empty, error and loading states are written in text.
10. Text contrast is at least 4.5:1, and 3:1 for large text and UI.

## 4. Information architecture
### 4.1 Routes
Every path checks the active assignment's workspace and permissions on the server, exactly as the query routes did. Temple routes are always the caller's own temple; Ministry routes are always the caller's own scope.

| Route | Type | Permission (unchanged) | Replaces |
|---|---|---|---|
| `/temple` | overview (hero, next steps, module cards) | temple workspace | `/temple` |
| `/temple/catalogue` | page: setup progress, items table | tariff.read/propose | `?area=tariff&view=catalogue` |
| `/temple/catalogue/new` | page form | tariff.propose | `…&view=new` |
| `/temple/catalogue/statewide` | page | catalogue viewer | `…&view=statewide` |
| `/temple/catalogue/items/:id` | page: tariffs, offering, eligibility | own temple | `…&item=` |
| `/temple/catalogue/items/:id/slots` | page: slots table, add-slot form | own temple | `…&view=slots&item=` |
| `/temple/slots/:id` | **drawer** over the item's slots page | own temple | `…&view=slot&slot=` |
| `/temple/settings` | page: registry and modules | own temple | `…&view=settings` |
| `/temple/counter` | page: counter landing, open a hold by reference | ticket.* | (new entry point over the existing route) |
| `/temple/counter/holds/:id` | page: hold → order → payment → receipt → printing → refund | own temple | `?area=ticket&view=hold&hold=` |
| `/temple/reprints` | page: approval queue | ticket.reprint.approve | `?area=ticket&view=reprints` |
| `/temple/gate` | page: scanner | gate station | `?area=admission` |
| `/temple/gate/exceptions` | page: exceptions and quarantine | admission.exception.* | `…&view=exceptions` |
| `/temple/refunds` | page: queue | refund.approve/request | `?area=refund` |
| `/temple/finance?from&to` | page: settlement report | finance.reconcile | `?area=finance` |
| `/temple/devices` | page | device.register/manage | `?area=device` |
| `/temple/access` | page: your access (all areas) | temple workspace | `/temple` cards |
| `/temple/access/:area` (`?permission=` → **drawer**) | page and drawer | the area's permissions | `?area=<a>[&permission=]` |
| `/ministry` | overview | ministry workspace | `/ministry` |
| `/ministry/districts` (`/:temple`, `?detail=` → **drawer**) | page and drawer | oversight read | `?view=districts[&temple=&detail=]` |
| `/ministry/registry` | page: temples table, pending changes | registry.* / oversight | `?module=registry` |
| `/ministry/registry/onboard` | page form | registry.propose | `…&view=onboard` |
| `/ministry/registry/temples/:id` | page | scope | `…&entry=` |
| `/ministry/registry/changes/:id` | page | scope | `…&change=` |
| `/ministry/catalogue` | page | catalogue.* | `?module=catalogue` |
| `/ministry/catalogue/publish` | page form | catalogue.definition.publish | `…&view=publish` |
| `/ministry/catalogue/definitions/:id` | page | publisher | `…&definition=` |
| `/ministry/catalogue/offerings/:id` | page | catalogue.offering.review in scope | `…&offering=` |
| `/ministry/modules/:id` | page (placeholder: inspections, finance, governance, performance) | by permission | `?module=<id>` |
| `/ministry/access` | page: your access | ministry workspace | (new read-only) |
| `/audit` (`?outcome&action&actor`, `&event=` → **drawer**) | page: filtered table | audit.read | `/audit` |
| `/audit/lineage` (`?receipt=`) | page: lookup form, then the trace | audit.read in scope | drawer |
| `/staff/sign-in` (`?manage`) | sign-in variant | — | — |

**Legacy URLs:** every old query URL answers with a `302` to its new path, with the same parameters, before any authorization. The target then authorizes as usual, so bookmarks keep working and nothing new is exposed. **APIs** return the new URLs in `drawerUrl`; the field name is kept for compatibility. **nginx** must proxy `/(staff/|v1/|temple(/|$)|ministry(/|$)|audit(/|$)|healthz$|readyz$)`; before this change, `/audit` was not proxied at all.

### 4.2 Sidebar matrix (groups appear only when the active assignment holds a listed permission)
| Group | Links (each permission-gated as in §4.1) | Roles that see it (illustrative roles) |
|---|---|---|
| Overview | `/temple` | every temple role |
| E-ticketing | Setup and catalogue · Add item · Statewide definitions · Registry and modules | executive officer, appointed administrator |
| Counter | Counter · Reprint approvals | cashier, ticketing supervisor |
| Gate | Gate scanner (station-bound gate staff) · Gate exceptions | gate verifier, ticketing supervisor |
| Refunds & settlement | Refunds · Settlement | finance approver, cashier (request), accountant |
| Devices | Counters, printers and gate devices | device support, ticketing supervisor |
| Audit | Audit evidence · Lineage | temple auditor, ministry auditor |
| Identity & Access (footer) | Your access · My assignment · Sign out | everyone |
| Ministry: Overview · Districts · Temple registry (Temples, Onboard) · Catalogue (Definitions, Publish, Review queue) · Oversight modules · Audit · Identity & Access | | ministry roles by permission |

**Active state:** the longest matching route prefix marks the link with `aria-current="page"` and opens its group.

### 4.3 Finding the next ticketing step
`/temple/catalogue` opens with a **setup progress** list built from existing data:
1. Module requested, set up and approved by the Ministry (registry state)
2. Items with an approved tariff in effect
3. Offerings approved by the Ministry and publicly listed (eligibility)
4. Open slots

Each step shows a status chip and links to where it is done; the first incomplete step is marked "Next". The Temple overview's **Next steps** panel repeats this list for roles that can act on it, and shows the gate, refunds and reprint queues with their pending counts for the roles that decide them. It contains no permission counts.

## 5. Responsive behaviour
| Width | Sidebar | Top bar | Content |
|---|---|---|---|
| 1920 (wide) | fixed 256px | full | main uses the full width; cards fill 3 columns at most; tables use the full width; text capped by measure |
| 1440 | fixed | full | as above |
| 1024 | fixed, collapsible to hidden with the menu button (remembered per browser) | full | 2-column card grid at 700–1199px of content width |
| 768 | off-canvas overlay (focus moves in; Escape and the scrim close it) | menu button; names truncate with ellipsis | 1–2 columns |
| 390 / 320 | off-canvas overlay, full height, at most 85vw | brand, workspace and menu only; account links in the sidebar footer | 1 column; tables scroll inside `.table-wrap`; actions wrap |

- **Sticky:** the top bar, and table headers inside long tables (the audit table). There are no sticky action bars: forms are short.
- **Touch:** controls are at least 44px on coarse pointers.
- **Motion:** none beyond 150ms sidebar and drawer transitions, removed entirely under `prefers-reduced-motion`.
- **Zoom:** the layout reflows at 400% zoom at 1280px, equivalent to a 320px-wide viewport.

## 6. Workflow pages (capabilities and separation of duties unchanged)
| Page | Structure | Columns, filters and status |
|---|---|---|
| Catalogue | setup progress → items table → links (statewide, registry) | Name · Type · Tariff in effect · Offering review · Public listing (chips) |
| Item | facts → Tariffs (revision cards: proposer and approver stay distinct; propose form) → Offering (review history, submit) → Eligibility → Slots link | status chips: Awaiting approval / Effective / Approved |
| Slots | slots table → add-slot form | Date · Time (IST) · Capacity · Held · Booked · Remaining · Status; a row opens the **drawer** (capacity, open/close, holds) |
| Registry and modules | facts → module request, setup, submit → change history | state chip |
| Counter | open a hold by reference; explains that holds come from the sales channel (API only) | — |
| Hold | facts → payment order → simulator (dev) → callbacks → receipt and QR → printing (face check, printer, jobs, reprint request) → refund | order and hold chips |
| Reprints | queue cards: ticket, reason, requester; approve or reject with a reason (no self-approval) | pending / decided |
| Gate | scanner form, result banner, offline toggle, pending queue, device enrolment, recent scans table | result banner: ADMIT / DO NOT ADMIT / PENDING |
| Gate exceptions | pending cards → decided table → quarantine | separate-approver note on own requests |
| Refunds | open queue cards → recent table | chips: pending / processing / failed / refunded / rejected |
| Settlement | date range (GET `from`, `to`) → totals → balance check → 3 tables → exceptions | Gross · Refunds · Net, right-aligned |
| Devices | register forms → gate devices table and enrolment code → counters (cards with printers and staff) → unassigned printers | Active / Disabled chips |
| Ministry registry | temples table → pending onboarding → pending module changes | Name · Registry code · Jurisdiction · E-ticketing state |
| Ministry catalogue | definitions table → review queue table | Code · Name · Version · Status / Offering · Type · Temple |
| Audit | filter form (outcome, action contains, actor) → events table (latest 200) → row opens the **drawer** | # · Time · Action · Outcome · Actor · Role · Record |
| Lineage | lookup form → summary → stage sections | refused steps marked |

- **Consequential actions** (approve or reject a refund, tariff, exception, offering or registry change; revoke a device; disable a counter or printer; resolve quarantine; withdraw a definition; print):
  - keep the required reason
  - show the consequence beside the button, for example "cancels every ticket of this order"
  - label the button with the effect
  - the self-approval refusals stay server-side
- **API only, documented and not invented:** creating and releasing counter holds (`/v1/ticketing/holds*`); roster and lifecycle actions (`/v1/roster/*`, `/v1/lifecycle/*`); public availability and receipt verification (JSON). Placeholder Ministry modules show "Records will appear here when connected".

## 7. Identity and public pages
- **Sign-in:**
  - **Reading and tab order:** heading → status → staff ID and password → OTP options → development login (development only) → demo code → photo step → assignment.
  - **Steps:** a progress line (1 Identity, 2 Photo check, 3 Your role, `aria-current="step"`) above the title; the sign-in sketch with a caption beside the form; a Show/Hide toggle on the password.
  - **Assignment list (2026-12 owner decision):** one card per assignment, grouped by workspace (Temple and Ministry), with each temple's registry display name next to its code and a filter when there are seven or more. Each card carries an approved pencil sketch of its work, never repeated on the page (no picture once the pool runs out). The cards are a radio group driving the visually hidden `select`, which the form submits unchanged; Enter continues. The step opens to full width with the temple sketch as a banner.
  - **Role separation:** unchanged. An explicit choice is still required, and so is the face check for printing.
- **Public pages:** the shared header and footer; the hero, featured temple, directory card grid (auto-fill, at least 280px) and service pages use the tokens. Below 900px the nav becomes a menu button with the existing dropdown groups. The Staff login link goes to `/staff/sign-in` when the staff service is present.

## 8. Accessibility and quality checks
- **Structure:** a skip link to `#main`; landmarks (`header`, `nav[aria-label]`, `main`, `footer`); one `h1`; drawers as `dialog` with `aria-labelledby`; sidebar groups as `details/summary`, with the current item marked by `aria-current`.
- **Focus:** a 3px `--gold-ink` outline offset 2px on every interactive element. The drawer returns focus to its opener. After an in-page form succeeds, the page is refreshed in place: scroll is kept, and a polite live region announces "Saved".
- **Data:** tables have captions and `th scope`; empty states are written as sentences ("No open refunds."); errors use `role=alert`; numbers use tabular figures.
- **Art:** decorative `alt=""`, never behind body text except the hero title and the page-head sketch, which fade behind the title. Superseded 2026-12 (owner decision): every page and sub-page carries one approved pencil sketch in its head (`sceneFor` in `src/layout.ts`), and **no sketch appears twice on a page**: drawers carry the rangoli ornament, modals and empty states carry none. Never ship code-drawn (vector) illustration; only approved pencil-quality art.
- **Cross-check:** the Temple and Ministry overviews must match in hero height, eyebrow, title scale, card ratio and gutters, measured in tests (§9).

## 9. Acceptance and evidence
- **Server:** type-check; full suite (unit tests updated for the new markup; the legacy URLs are exercised through redirects); MongoDB checks.
- **Browser (Chrome, local stack over MongoDB):**
  - the existing 20 journey checks, moved to the new pages
  - new layout checks for every route in §4.1:
    - status for the permitted role, and 403/404 for other roles and other temples
    - direct URL load, browser back and forward
    - the active navigation state
    - drawer focus in and focus return; the filter and scroll position kept after the drawer closes
    - sidebar keyboard and Escape behaviour at 768 and 390px
    - no horizontal page overflow at 320, 390, 768, 1024, 1440 and 1920px
    - the hero and card image ratio and focal crop (rendered box ratio 5:2 ± 2%; every image loaded)
    - one `h1`; contrast spot checks on the token pairs
- **Public pages:** the same overflow and nav checks at all widths.
- **Before/after screenshots:** the same 23 journeys plus 4 public pages at desktop, tablet and phone widths.
- **Isolation:** the local stack runs on its own port (8092) and database (`myprayer_local_ui`), separate from Shashi's running demo (`myprayer-local` on 8090), which is not touched.

### 9.1 Local validation record (2026-12-05, synthetic data, local stack only)
- Server suite: 193/193 pass; `tsc --noEmit` clean.
- Chrome suite `deploy/wave2/test-ui.mjs`: 20/20 against a fresh local stack (forwarder off).
- Layout matrix `deploy/wave2/test-layout.mjs`: 23 journey pages × 320/390/768/1024/1440/1920 = 138 cells, 0 problems. It checks HTTP 200, no horizontal overflow, one h1, skip link first and moving focus into main, focus moving into a drawer on deep links, the sidebar shown on wide screens and off-canvas below 1024 (menu opens, Escape closes and returns focus), desktop collapse and restore, art cards at 5:2, and tables inside `.table-wrap`.
- Direct URLs by role: allowed pages return 200, other roles get 403 or 404 as before, and legacy query URLs 302 to their stable paths. Ministry and temple assignments cannot open each other's workspace.
- Before/after screenshots: 23 staff journeys × desktop/tablet/mobile, plus 4 public pages × 4 widths.
