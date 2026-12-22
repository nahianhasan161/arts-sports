# Arts Sports

Read this before touching money, stock, purchases, POS, online orders or custom jersey.
It says WHAT the business does and WHY. Where the code lives is in `CLAUDE.md`.
Items marked **(not built yet)** or **(check)** are owner wishes the code does not fully do yet;
don't assume they exist. If code and this file disagree, ask the owner instead of silently changing either.

## Overview

Arts Sports is a Bangladesh sports shop (football, cricket, badminton and more) with an online
store and a physical shop (more branches later). This app runs both in one system: the public
website (catalogue, cart, checkout) and an admin area with two apps, **online** (website orders,
catalogue, custom jersey board) and **offline** (POS register, cash drawer, branches). Products,
stock and customers are shared. Most buyers come from Facebook/Instagram on mobile and pay with
bKash/Nagad or cash on delivery.

Two kinds of product, kept apart in money terms:
- **Ready-made** (রেডিমেড): authentic club/country jerseys and accessories for cricket, football,
  badminton etc. Bought from suppliers, labelled, kept in stock, sold as they are.
- **Custom jersey** (কাস্টম জার্সি), the headline product: made to order from a design, printed
  and sewn by outside workshops. Even 1 piece can be ordered. Not ready stock, so its cost and
  profit are reported **separately** from ready-made goods.

The owner wants to know at any time: what was bought, when, from whom, by whom, at what cost; what
we still owe each supplier; what sold; and the profit or loss per day, month and year, for ready-made
goods and custom jerseys separately.

## Goals

1. A buyer from Facebook/Instagram can buy in a few steps on one checkout page (no OTP, no account).
2. Online store and offline shop run on one system: one stock, one customer list (by phone), one catalogue.
3. Buying price comes from supplier purchases automatically. Staff don't type it in, except for opening stock.
4. Every piece can be labelled, scanned and traced: which purchase/lot it came from, what it cost, whether it was sold.
5. Custom jersey orders move through a tracked flow (design → final price → advance → mockup → print → cut → sew → delivery)
   with their real making cost and profit/loss shown on their own.
6. Staff (1–3 people) work with permission-limited accounts; cost and profit only for those allowed.
7. Admin screens are simple: the owner should be able to do each job without help.

## How the business works

### 1. Buying ready-made goods from suppliers
- A purchase records: date, supplier, who bought it, items, qty, unit cost, discount, transport.
  Each purchase line becomes a **lot** (লট) with its own cost (discount/transport shared into it).
- **Credit is normal** (বাকি): we often pay part now and the rest later. Each supplier has a running
  balance: bought − paid − returned = due. Payments can be partial, at any time.
- **The buying price is automatic.** The same item can cost more or less next month, or from another
  supplier, so cost belongs to the lot. Stock on hand = several lots, each with its own cost.
  The product's `cost_price` is a summary (weighted average) kept up to date by purchases.
  - **Opening stock** (stock we had before the system) is entered by hand once, with its cost.
    That becomes an "opening" lot.
  - Typing a buying price in the product edit form is for opening stock or fixing a mistake only.
    Once a product has purchases, its cost comes from them. **Decision (owner, 2026-11-29): the form
    field stays editable, but shows a warning** that the price comes from purchases and changing it
    by hand overrides that. **(not built yet: the warning)**
- **Returns to supplier** (সাপ্লায়ারকে ফেরত) for damaged or defective goods: stock goes down from
  the right lot, and what we owe that supplier goes down (or we get money/credit back). Needs a reason.
  **(not built yet, the owner says it is required)**
- Corrections (wrong qty/price) never delete history: edit with a reason, keep the trail.

### 2. Labels, scanning and pieces
- Goods from a supplier get a printed label (QR + 20-digit label number) before going on the shelf.
- Scanning the label at the register brings up the product (and its lot or numbered piece).
  For numbered pieces, the scan must say if **this piece was already sold** (catch double sales/mistakes).
- **Secret price mark** (গোপন কোড): digits 9–12 of the label number = buying price (no +50 since 2026-12-17)
  (`lib/pos/label-code.ts`). Staff who know the rule can read the cost off the label while
  bargaining, without customers seeing it.

### 3. Shop counter (POS, offline)
- Staff scan/tap items, give discounts, take payment (cash/bKash/Nagad/card), print a receipt.
- **Bargaining** (দামাদামি) is common. People with permission can see each line's buying price and
  the profit/loss after the discount, so they know the lowest price they can take.
  **Lowest price** (সর্বনিম্ন দাম): decision (owner, 2026-11-29): the owner types a minimum selling
  price per product themself (not worked out from cost). The register shows it to allowed staff while
  bargaining. **(not built yet: today it only shows cost + profit on a tap)**
- **Home delivery from the shop**: if the item goes by courier, a courier charge is added to the bill.
  If the customer takes it at the counter, there is no extra charge.
  **(check: the sale stores the delivery address; adding a courier charge to a shop bill is not built)**
- Customer returns at the counter put stock back into its lot; refunds can be full or partial.
- Reports: sales, cost, profit, spendings per day/month/year, per shop.

### 4. Online orders
- Buyer orders on one page by phone number (`01XXXXXXXXX`), address, delivery zone.
- Payment kinds:
  1. **Gateway** (UnivaPayment, automatic): paid status comes only from the gateway webhook.
  2. **Manual bKash/Nagad** sent to our number: customer gives the TrxID; staff **verify** it before
     the order counts as paid. **(check the verify screen for online orders)**
  3. **Cash on delivery** (COD), sometimes with the delivery charge paid in advance.
- After confirming, staff book a courier (Steadfast/Pathao). The customer must see where the order is
  (confirmed → packed → with courier → delivered / returned) and roughly how many days are left.
- Delivery fee: Dhaka ৳70, outside ৳120 (live values in admin settings).

### 5. Custom jersey: the journey
1. **Design in**: one of our catalogue designs, or the customer's own reference picture.
2. **Fabric is chosen with the order**: orders are taken per fabric ("we'll make it in this fabric").
   Each fabric has its own selling price.
3. **Final price + advance** (অগ্রিম): staff send the price, the customer confirms it, then pays the advance
   (owner, 2026-12-22: before the mockup). Set per order: usually 30% or 50%, sometimes another amount,
   sometimes none ("pay after you like the mockup"). Never hard-code one rule.
4. **Mockup** (মকআপ), after the queue: our designer makes it (partly with AI, so rarely right the first time).
   Customer asks for changes → new mockup → repeat until they **approve**; printing starts then.
5. **Choices that change the price** (per design in the order):
   - Sleeve: short / long (long costs extra) · Collar: polo (collar) / T-shirt (no collar)
   - Pant: none / shorts / trousers
   - Logo, sponsor, name, number, by method: **sublimation** (printed with the design, usually no
     extra), **DTF** (pressed on, often on the back; extra), **silicon** (rare; extra), embroidery
   - Roster: name + number + size per player (CSV/xlsx import)
   - Main selling point: we make even 1 piece, no minimum. Price texts say the 1-piece price first, the 10+ price second (owner, 2026-12-11)
   - Price per piece falls with every piece from 1 to 10, then stays at the fabric's lowest price (owner, 2026-12-11; replaces "no quantity discount" of 2026-11-29)
6. **Production** (outside workshops = our making cost):
   a. **Print shop**: sublimation-prints the design on the fabric and bills us.
   b. **Garments**: cuts and sews it into jerseys and bills per piece (rate card).
   Both are suppliers; their bills go into supplier balances (we may owe them too).
   Several orders can go together in one **production batch**.
7. **Fabric is bought by the kg**, and the price per kg changes from purchase to purchase.
   Cost of a buy = kg × price per kg (10 kg × ৳100 = ৳1,000). Roughly **4 jerseys per kg**.
   The fabric used for an order goes into that order's cost. Accessories (DTF stickers, silicon
   badges…) are kept in pieces and their use also goes into cost.
8. **Rejects** (রিজেক্ট): some pieces fail while being made. That is a loss: fabric, print and sewing
   are spent with nothing to sell. Rejects must be recorded so the real cost and the loss show.
9. **Delivery time**: usually about 4–6 days, but it can take much longer (no fixed upper limit;
   each order has its own promised date). Sometimes late, sometimes early. Late orders should be easy to spot. Complaints after delivery can mean a fix/revision.
   Keep this simple: only what's needed (promised date, late flag, a complaint/fix note).
10. QC → ready → handed over / sent by courier → balance paid.

**Custom jersey money**: profit of an order = what the customer paid − (fabric + print + sewing +
accessories + its share of rejects + delivery). Custom-jersey cost, sales and profit/loss are shown
on their own, apart from ready-made goods.

## Rules never to break
- Money (prices, totals, payment status, cost, profit) is decided on the server, never in the browser.
- Cost and profit are hidden from anyone without the matching permission (except the label's secret mark,
  which is meant for staff).
- Never delete money or stock history; correct it with a reason.
- Shop bills (`pos_sales`), online orders (`orders`) and custom orders (`custom_orders`) live apart.
  Don't mix them; reports add them up.
- Phone `01XXXXXXXXX` = the customer, across online, shop and custom orders.
- If a request is unclear about money or stock, ask the owner before building.

## Core User Flows

**Online buyer**
1. Lands on a product / team / collection page (usually from a social link).
2. Picks a size/variant and adds it to the cart (or Buy now).
3. Checkout: phone, address, delivery zone (Dhaka / outside); pays (gateway / bKash / COD).
4. Admin confirms (and verifies a manual payment), books a courier; the customer tracks the order.

**Supplier purchase → shelf → sale**
1. Staff enter the purchase (supplier, items, qty, cost, paid now). Lots are made, the supplier's due goes up.
2. Labels are printed and stuck on. 3. A sale scans the label; stock and cost come from that lot.
4. Later we pay the supplier (part or all); defective goods go back with a return.

**Custom jersey**
1. Customer fills `/custom-jersey` (or staff at the counter): fabric, design, options, roster.
2. Gets a link `/custom-jersey/order/[token]` (no login) to confirm the price, pay the advance and approve the mockup.
3. Admin moves the order on the board `/admin/online/custom-orders`; production batches record the making cost.

**Shop (offline)**
1. Staff open `/admin/offline/pos`, scan or tap, take payment, print a receipt.
2. Returns, cash drawer and custom orders taken at the counter happen in the same app.

## Features (built)

- **Storefront**: catalogue, categories, filters, teams, collections, reviews; one-page checkout with
  fake-order checks; Bangla (default) / English; light/dark; Meta/GA4/TikTok tracking; catalogue feeds.
- **Custom jersey**: shared estimate, mockup/revision statuses, roster import, fit measurements, design
  catalogue, board, advance/balance payments, fabric stock (kg), accessory stock, production batches.
- **Shop / back office**: POS register, receipts, returns (part refunds), cash drawer; stock with lots and
  numbered pieces, trace page, labels; suppliers, purchases, payments, corrections; customers (CRM);
  staff roles and permissions; audit log; business report + spendings.

## Scope

### In Scope
- Next.js website + admin (online and offline apps) on Cloudflare Workers.
- Phases 0–4 of `docs/roadmap.md` are built; the gaps marked above come next.

### Out of Scope (for now)
- Native mobile app (later Flutter project, which is why the business logic sits in SQL functions and APIs).
- Online card payments, paid anti-fraud services, OTP.
- 3D store / 360° images: planned only, see `docs/3d-store-and-app.md`.

## Success Criteria

1. A guest can order from a product page to a paid or COD order on a phone in under a minute.
2. A shop sale lowers the same stock the website shows, from the right lot, at the right cost.
3. For any piece in stock the owner can see where it was bought, when, for how much, and if it sold.
4. Each supplier's due is always right after purchases, payments and returns.
5. A custom order can go from design to delivery without the customer logging in, and its real cost
   and profit are visible.
6. Profit/loss per day, month and year is right, ready-made and custom jersey shown separately.
