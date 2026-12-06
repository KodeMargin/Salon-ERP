# Full feature list by phase

Phase 1 is the mandatory core a salon needs on day one; Phase 2 adds retention and revenue, Phase 3 adds scale and global fit, and Phase 4 adds the AI and advanced features that set the product apart.

## Overview

The list has 273 features in four phases: 202 product features plus 71 reporting features for owners, staff and super admin. Each phase can ship and earn on its own, and features are numbered (1.01, 2.14, and so on) so they can be referenced in specs and tickets.

| Phase | Goal | Modules | Product features | Reporting features | Total |
| --- | --- | --- | --- | --- | --- |
| 1 - Core (mandatory) | Run a salon day to day; sell to the first salons | Platform, Services, Calendar, Online booking, Clients, POS, Staff, Inventory, Reminders, Reports, Security, Support | 84 | 21 | 105 |
| 2 - Growth | Retain clients, raise spend, justify a paid tier | Client app, Prepaid, Loyalty, Marketing, Booking+, Forms, Staff+, Inventory+, Reports+, Reputation, Ops | 52 | 31 | 83 |
| 3 - Scale and global | Serve chains, franchises and many countries | Multi-location, Enterprise, Global, Integrations, Front of house, Reliability, Partner | 34 | 13 | 47 |
| 4 - Advanced and AI | Win against Zenoti, Boulevard and Fresha | AI agents, Smart scheduling, Revenue, Client experience, Staff growth, Medspa | 32 | 6 | 38 |
| Total |  |  | 202 | 71 | 273 |

If you are targeting salons abroad from the start, consider moving 3.14-3.17 (multi-currency, language, local tax, local gateways) and 4.02 (WhatsApp booking agent) earlier.

## Phase 1 - Core (mandatory)

A salon cannot run without these 84 features: they cover the SaaS platform itself plus booking, checkout, staff, stock and daily reports.

| # | Module | Feature | What it covers |
| --- | --- | --- | --- |
| 1.01 | Platform | Multi-tenant architecture | Each salon's data isolated (tenant ID + row-level security); one codebase serves all salons |
| 1.02 | Platform | Salon onboarding wizard | Business details, opening hours, services, staff, tax, currency set up in one guided flow |
| 1.03 | Platform | Authentication | Email or phone OTP login, password reset, 2FA for owners and admins |
| 1.04 | Platform | Roles and permissions | Owner, manager, receptionist, stylist roles; per-action toggles (refunds, discounts, reports, prices) |
| 1.05 | Platform | Audit log | Who changed prices, voided sales, deleted bookings or edited clients, with timestamps |
| 1.06 | Platform | SaaS subscription billing | Plans, free trial, recurring billing of salons, invoices, plan limits, upgrade/downgrade |
| 1.07 | Platform | Super-admin console | Manage tenants, plans, usage, feature flags; consented support access |
| 1.08 | Platform | Business settings | Hours, holidays, time zone, currency, tax rates, receipt template, logo |
| 1.09 | Platform | Data import | Clients, services and products from CSV/Excel or a competitor export |
| 1.10 | Platform | Backups and data export | Automatic backups; salon can export all its data |
| 1.11 | Platform | Responsive web app | Works on desktop, tablet at the front desk, and phone |
| 1.12 | Platform | Messaging service layer | One interface for email, SMS and WhatsApp providers, with delivery logs |
| 1.13 | Services | Service categories | Hair, nails, skin, spa, etc., with display order |
| 1.14 | Services | Service setup | Name, description, duration, price, buffer/clean-up time, online-bookable flag |
| 1.15 | Services | Price by stylist level | Different price and duration for junior, senior, director |
| 1.16 | Services | Add-on services | Extras attached to a main service (e.g. treatment with a cut) |
| 1.17 | Services | Service bundles | Combos sold at a bundle price |
| 1.18 | Services | Resource requirements | Service needs a chair, room, basin or machine |
| 1.19 | Calendar | Calendar views | Day, week and per-staff columns, colour-coded by status or service |
| 1.20 | Calendar | Create, edit, move | New booking from a slot; drag-and-drop to move or resize |
| 1.21 | Calendar | Multi-service appointments | Several services in one visit, sequential or with different staff |
| 1.22 | Calendar | Recurring appointments | Repeat every N weeks until a date or count |
| 1.23 | Calendar | Walk-ins and quick sale | Add a walk-in to the next free stylist or sell without a booking |
| 1.24 | Calendar | Blocked time | Breaks, meetings, staff leave, salon closures |
| 1.25 | Calendar | Conflict prevention | Blocks double booking of staff and resources; override with permission |
| 1.26 | Calendar | Appointment statuses | Booked, confirmed, arrived, in service, completed, no-show, cancelled |
| 1.27 | Calendar | Appointment notes and alerts | Notes per booking; client alerts (allergy, VIP, late payer) pop up |
| 1.28 | Calendar | Cancellation and no-show policy | Notice window, fees, how many no-shows before deposit is required |
| 1.29 | Online booking | Public booking page | Service → staff → date/time → details → confirm, mobile-first |
| 1.30 | Online booking | Any available staff | Client can pick a stylist or "no preference" |
| 1.31 | Online booking | Booking rules | Minimum lead time, maximum days ahead, slot interval, services hidden online |
| 1.32 | Online booking | Manage booking link | Client can view, reschedule or cancel within policy |
| 1.33 | Online booking | Deposits and prepayment | Fixed or % deposit per service or for new clients |
| 1.34 | Online booking | Embed and social links | Website widget; link for Instagram, Facebook, Google profile |
| 1.35 | Clients | Client profiles | Name, phone, email, birthday, gender, source, tags, photo |
| 1.36 | Clients | Visit and purchase history | Every past service, product, staff, amount paid |
| 1.37 | Clients | Notes and preferences | Preferred stylist, drinks, sensitivities, allergy flag |
| 1.38 | Clients | Formula records | Colour/treatment formulas per visit |
| 1.39 | Clients | Client search and filters | By name, phone, tag, last visit, spend |
| 1.40 | Clients | Duplicate merge | Merge two profiles with history |
| 1.41 | Clients | Marketing consent | Opt-in/opt-out per channel (SMS, email, WhatsApp) |
| 1.42 | POS | Checkout from appointment | Open the visit's services and staff straight into the bill |
| 1.43 | POS | Mixed cart | Services, retail products, gift cards in one sale |
| 1.44 | POS | Discounts | % or fixed, per line or whole bill; manager approval above a limit |
| 1.45 | POS | Tax calculation | Inclusive or exclusive tax, multiple tax rates |
| 1.46 | POS | Split payments | Cash, card, bank transfer, wallet; several methods per bill |
| 1.47 | POS | Tips | Tip at checkout, assigned to staff |
| 1.48 | POS | Refunds and voids | Full or partial, with reason and permission |
| 1.49 | POS | Receipts | Print, email or WhatsApp; salon branding |
| 1.50 | POS | Payment gateway | Card payments via Stripe plus at least one local gateway |
| 1.51 | POS | Invoices | Sequential numbering, tax details, reprint |
| 1.52 | POS | Cash drawer and day close | Opening float, cash in/out, end-of-day reconciliation (Z report) |
| 1.53 | POS | Outstanding balances | Unpaid or part-paid bills tracked per client |
| 1.54 | Staff | Staff profiles | Contact, role, level, photo, services they can perform |
| 1.55 | Staff | Working hours and rota | Weekly shifts, per-day exceptions |
| 1.56 | Staff | Time off | Leave requests and approvals blocking the calendar |
| 1.57 | Staff | Commission setup | % or flat per service and per product, per staff |
| 1.58 | Staff | Commission and tips report | Earnings per staff for any period |
| 1.59 | Staff | Attendance | Clock-in and clock-out with hours worked |
| 1.60 | Inventory | Product catalogue | SKU, barcode, brand, cost, retail price, supplier |
| 1.61 | Inventory | Stock movements | Stock in, sales out, adjustments with reasons |
| 1.62 | Inventory | Retail vs professional use | Separate retail stock from back-bar stock |
| 1.63 | Inventory | Low-stock alerts | Reorder level per product |
| 1.64 | Inventory | Suppliers | Supplier contacts and products they supply |
| 1.65 | Reminders | Booking confirmation | Instant SMS, email or WhatsApp on booking |
| 1.66 | Reminders | Automated reminders | e.g. 24 hours and 2 hours before, with confirm/cancel reply |
| 1.67 | Reminders | Change notices | Reschedule and cancellation messages |
| 1.68 | Reminders | Staff alerts | New, moved or cancelled bookings notify the stylist |
| 1.69 | Reminders | Message templates | Editable templates with placeholders (name, time, stylist) |
| 1.70 | Reports | Owner dashboard | Today's bookings, revenue, occupancy, new clients |
| 1.71 | Reports | Sales report | By day, service, product, staff, payment method |
| 1.72 | Reports | Staff performance | Revenue, services, retail sold, commission per staff |
| 1.73 | Reports | Appointments report | Bookings, no-shows, cancellations, online vs desk |
| 1.74 | Reports | Client report | New vs returning, top clients |
| 1.75 | Reports | Stock report | Stock on hand, value, movements |
| 1.76 | Reports | Tax report | Tax collected per period |
| 1.77 | Reports | Day-end report | Totals by payment method, cash variance |
| 1.78 | Reports | Export | CSV, Excel and PDF for every report |
| 1.79 | Security | Session and device control | Auto logout, active sessions, log out remotely |
| 1.80 | Security | PIN switching at front desk | Staff switch user with a PIN on a shared tablet |
| 1.81 | Security | Encryption | HTTPS everywhere; sensitive fields encrypted at rest; no card data stored (gateway tokens) |
| 1.82 | Support | In-app help | Help centre, onboarding checklist, contact support |
| 1.83 | Support | Notifications centre | In-app alerts for owners (low stock, failed payment, new review) |
| 1.84 | Legal | Terms and privacy | Salon booking terms, privacy notice, cookie notice on booking page |

## Phase 2 - Growth

These 52 features bring clients back and raise spend per visit. They match what mid-tier competitors such as Phorest, Vagaro and Fresha charge for.

| # | Module | Feature | What it covers |
| --- | --- | --- | --- |
| 2.01 | Client app | White-label booking app (PWA) | Per-salon installable app: logo, colours, custom domain |
| 2.02 | Client app | Client accounts | Login to see upcoming and past visits, receipts, balances |
| 2.03 | Client app | One-tap rebook | Rebook the last service with the same stylist |
| 2.04 | Client app | Card on file | Saved cards for deposits, no-show fees and faster checkout |
| 2.05 | Client app | Family accounts | One login books for children or partner |
| 2.06 | Client app | Push notifications | Reminders and offers through the app |
| 2.07 | Prepaid | Gift cards and vouchers | Digital and printed, with codes, balances and expiry |
| 2.08 | Prepaid | Prepaid packages | Series such as 10 blow-dries, with sessions tracked |
| 2.09 | Prepaid | Memberships | Monthly fee, included services, member prices, auto-renewal |
| 2.10 | Prepaid | Client wallet | Store credit and top-ups |
| 2.11 | Loyalty | Points programme | Points per spend or visit; rewards catalogue |
| 2.12 | Loyalty | Tiers | Bronze/Silver/Gold with different perks |
| 2.13 | Loyalty | Referral programme | Unique links; rewards for referrer and new client |
| 2.14 | Loyalty | Birthday and anniversary rewards | Automatic voucher sent on the date |
| 2.15 | Marketing | Client segments | Saved filters, e.g. colour clients with no visit in 60 days |
| 2.16 | Marketing | Campaigns | Email, SMS and WhatsApp campaigns with templates and scheduling |
| 2.17 | Marketing | Automated journeys | Welcome, post-visit thank-you, rebook nudge, win-back, birthday |
| 2.18 | Marketing | Promo codes and offers | Flash deals, happy-hour slots, first-visit discounts |
| 2.19 | Marketing | Review requests | Post-visit request with Google review link; private feedback for low scores |
| 2.20 | Marketing | Campaign reporting | Sent, opened, clicked, booked, revenue |
| 2.21 | Marketing | Two-way messaging inbox | Reply to SMS and WhatsApp messages from one inbox |
| 2.22 | Booking+ | Waitlist | Clients join a waitlist; auto-notified when a slot opens |
| 2.23 | Booking+ | Group bookings | Bridal parties, events: multiple clients and staff, one deposit |
| 2.24 | Booking+ | Reserve with Google | Book from Google Search and Maps |
| 2.25 | Booking+ | Instagram and Facebook booking | "Book now" buttons on Meta profiles |
| 2.26 | Booking+ | Staff calendar sync | Google/Outlook sync for each stylist |
| 2.27 | Forms | Consultation and intake forms | Custom forms sent automatically before the visit |
| 2.28 | Forms | E-signed consent and waivers | Versioned forms signed on phone or tablet |
| 2.29 | Forms | Patch-test tracking | Blocks colour bookings without a valid patch test |
| 2.30 | Forms | Before/after photos | Photo timeline per client with consent flag |
| 2.31 | Forms | Privacy tools | Consent log; export or delete a client's data on request |
| 2.32 | Staff+ | Staff mobile app | Own calendar, client notes, earnings, time-off requests |
| 2.33 | Staff+ | Payroll | Salary + commission + tips − deductions; payslips |
| 2.34 | Staff+ | Advanced commission rules | Tiered and sliding scales, product-cost deduction, booth rental |
| 2.35 | Staff+ | Targets and goals | Revenue, rebook and retail targets per staff with progress |
| 2.36 | Staff+ | Tip pooling | Share tips with assistants by rules |
| 2.37 | Inventory+ | Purchase orders | Create POs, send to supplier, receive stock against them |
| 2.38 | Inventory+ | Back-bar usage per service | Deduct product used in each service automatically |
| 2.39 | Inventory+ | Stock-take | Count with barcode scanner or phone camera; variance report |
| 2.40 | Inventory+ | Batch and expiry | Lot numbers and expiry alerts |
| 2.41 | Inventory+ | Online retail store | Clients buy products online for pickup or delivery |
| 2.42 | Reports+ | Retention and rebook rate | Per salon and per stylist |
| 2.43 | Reports+ | Client lifetime value | Spend and visit frequency over time |
| 2.44 | Reports+ | Occupancy | Booked vs available hours per staff and chair |
| 2.45 | Reports+ | Service profitability | Price minus product cost, commission and time |
| 2.46 | Reports+ | Scheduled reports | Daily/weekly reports emailed to owners |
| 2.47 | Reports+ | Custom report builder | Choose fields, filters, grouping; save views |
| 2.48 | Reputation | Review dashboard | Google and Facebook reviews in one place |
| 2.49 | Reputation | Client feedback survey | Rating after each visit, by stylist |
| 2.50 | Ops | Tasks and checklists | Opening/closing checklists, cleaning logs |
| 2.51 | Ops | Expenses | Record rent, utilities, supplies for profit reports |
| 2.52 | Ops | Profit and loss summary | Revenue minus expenses, commissions and cost of goods |

## Phase 3 - Scale and global

These 34 features let the system serve chains, franchises and salons in many countries. They also open the enterprise tier.

| # | Module | Feature | What it covers |
| --- | --- | --- | --- |
| 3.01 | Multi-location | Central dashboard | Live comparison of all branches |
| 3.02 | Multi-location | Shared client base | One client profile used at every branch |
| 3.03 | Multi-location | Central catalogue | Push services, products and prices to branches; branch overrides |
| 3.04 | Multi-location | Regional price books | Different prices and taxes per branch or region |
| 3.05 | Multi-location | Stock transfers | Move stock between branches with approval |
| 3.06 | Multi-location | Cross-branch staff | Staff work shifts at more than one branch |
| 3.07 | Multi-location | Consolidated reports | Group totals with per-branch drill-down |
| 3.08 | Multi-location | Central marketing | Brand-wide campaigns and loyalty across branches |
| 3.09 | Enterprise | Franchise royalty engine | Royalty and marketing-fund fees calculated per franchisee |
| 3.10 | Enterprise | Brand controls | Lock menus, prices, templates at head office |
| 3.11 | Enterprise | Region-scoped permissions | Area managers see only their branches |
| 3.12 | Enterprise | Single sign-on | SAML/OIDC for corporate customers |
| 3.13 | Enterprise | Approval workflows | Discounts, refunds, POs above limits need approval |
| 3.14 | Global | Multi-currency | Each branch trades in its own currency; group reports converted |
| 3.15 | Global | Multi-language and RTL | Staff UI and client messages in local languages, including Arabic |
| 3.16 | Global | Local tax engine | VAT, GST, SSCL; inclusive/exclusive; country-compliant e-invoices |
| 3.17 | Global | Pluggable payment gateways | Stripe, PayPal plus PayHere, Razorpay, Telr, Paystack, M-Pesa, Xendit |
| 3.18 | Global | Time zone per branch | Bookings and reports in local time |
| 3.19 | Global | Data residency and compliance | Region-hosted data; GDPR, UK GDPR, PDPA (incl. Sri Lanka) tooling |
| 3.20 | Global | Local date, phone and address formats | Per country |
| 3.21 | Integrations | Accounting sync | Xero, QuickBooks, Zoho Books |
| 3.22 | Integrations | E-commerce sync | Shopify and WooCommerce products and orders |
| 3.23 | Integrations | Public REST API | API keys, rate limits, documentation |
| 3.24 | Integrations | Webhooks and Zapier | Events such as booking created, sale completed |
| 3.25 | Integrations | Data warehouse export | Scheduled export to BigQuery, Snowflake or S3 |
| 3.26 | Integrations | Hardware | Card terminals, Tap to Pay, receipt printers, cash drawers, barcode scanners |
| 3.27 | Integrations | Integration marketplace | Catalogue where salons switch integrations on |
| 3.28 | Front of house | QR and kiosk self check-in | Client checks in on arrival; stylist notified |
| 3.29 | Front of house | Live walk-in queue | Online queue with live position and wait time |
| 3.30 | Front of house | Waiting-room display | TV screen showing queue and promotions |
| 3.31 | Reliability | Offline-first POS and calendar | Keeps working during internet outages; syncs later |
| 3.32 | Reliability | Uptime and status page | Monitoring, alerts, public status page |
| 3.33 | Partner | Reseller / white-label mode | Agencies resell the platform under their own brand with sub-tenants |
| 3.34 | Partner | Partner commission tracking | Revenue share for resellers and referrers |

## Phase 4 - Advanced and AI

These 32 features are the differentiators. Competitors either lack them or sell them as paid add-ons.

| # | Module | Feature | What it covers |
| --- | --- | --- | --- |
| 4.01 | AI agents | Multilingual AI voice receptionist | Answers calls 24/7; books, reschedules, cancels, takes deposits; local languages |
| 4.02 | AI agents | WhatsApp / Instagram booking agent | Conversational booking in chat with slot picker and payment link |
| 4.03 | AI agents | AI rebooking agent | Reaches each client at their own rebook interval with matching slots |
| 4.04 | AI agents | AI owner copilot | Plain-language questions answered with numbers and charts |
| 4.05 | AI agents | AI consultation scribe | Turns consultation notes or audio into the client card |
| 4.06 | AI agents | AI review responder | Drafts on-brand replies; escalates negative reviews |
| 4.07 | AI agents | AI marketing writer | Campaign copy, captions and images from a goal |
| 4.08 | AI agents | AI dispute manager | Collects evidence and answers card chargebacks |
| 4.09 | AI agents | AI data import | Maps messy spreadsheets or competitor exports automatically |
| 4.10 | Smart scheduling | Gap-aware slot offering | Online booking only offers times that avoid dead gaps |
| 4.11 | Smart scheduling | Processing-time double booking | Books another client while colour develops |
| 4.12 | Smart scheduling | Personal duration learning | Booking length adapts to each client-stylist pair |
| 4.13 | Smart scheduling | Demand forecasting | Predicts busy hours; suggests staff per shift |
| 4.14 | Smart scheduling | Auto rota builder | Builds shift schedules from forecast, skills and leave |
| 4.15 | Revenue | No-show risk score | Predicts no-shows; requests deposits only from risky bookings |
| 4.16 | Revenue | Dynamic and off-peak pricing | Peak surcharges, quiet-hour discounts by day, time, stylist |
| 4.17 | Revenue | Churn prediction | Flags clients drifting from their usual visit rhythm |
| 4.18 | Revenue | Product recommendations | Suggests retail and add-ons from service history |
| 4.19 | Revenue | Retail replenishment reminders | Messages when a purchased product should be running out |
| 4.20 | Revenue | Auto purchase suggestions | Reorder quantities from sales velocity and lead time |
| 4.21 | Client experience | AR virtual try-on | Preview hair colour, cut or nail design on a selfie |
| 4.22 | Client experience | AI hair and skin analysis | Photo-based analysis suggests services and products |
| 4.23 | Client experience | Wallet passes | Loyalty and gift cards in Apple Wallet / Google Wallet |
| 4.24 | Client experience | Gamified loyalty | Streaks, challenges, "try something new" rewards |
| 4.25 | Client experience | Social auto-posting | Consented before/after photos scheduled to Instagram and TikTok |
| 4.26 | Staff growth | Training academy | Courses, videos and quizzes inside the staff app |
| 4.27 | Staff growth | Skills matrix and certification gating | Only certified staff can be booked for advanced services |
| 4.28 | Staff growth | Leaderboards | Gamified rebook, retail and review rankings |
| 4.29 | Staff growth | Geofenced clock-in | Clock in only from inside the salon |
| 4.30 | Medspa | Clinical charting | Face charts, injectables log, treatment records |
| 4.31 | Medspa | HIPAA-ready mode | Access controls, audit and storage for health data |
| 4.32 | Medspa | Contraindication alerts | Warnings when a service conflicts with recorded conditions or products |

## Reporting and summaries (all roles)

The reporting layer gets 71 features of its own, spread over all four phases, because three audiences need different summaries: salon owners and managers, staff, and the super admin who runs the platform. These features replace and expand the basic report rows above (1.70-1.78, 2.42-2.47).

### How leading systems display reports

| Platform | How reports are shown | Pattern worth copying |
| --- | --- | --- |
| [Boulevard](https://intercom.help/joinboulevard/en/articles/15521626-business-summary-dashboard) | Business Summary dashboard of 8 widgets: net sales by category, sales over time, returning-client rate, appointments, utilisation, average service and retail sale, retail-to-service rate. Filters for date, day/week/month, location, staff | Every widget shows a green/red % change against previous period or previous year and links to its source report; staff with self access see only their own numbers |
| [Phorest](https://phorest.com/ca/updates/introducing-phorest-reports) | Health Check dashboard: total sales, average appointment value, product-to-service %, daily sales, staff leaderboard, client peak times; separate Staff Performance, Inventory and Transaction dashboards | Staff see their own KPIs live in the PhorestGo app; brand partner dashboards compare a salon with peer salons |
| [Zenoti](https://help.zenoti.com/en/zenoti-driven-growth/business-accelerators/focus-on-operational-control/top-5-kpis-every-salon-should-track-to-stay-in-control.html) | Real-time KPI dashboards by location or whole business; 100+ reports; custom dashboards; end-of-day report email | Top-5 KPI cadence: utilisation and no-shows daily, revenue per provider and retail ratio weekly, retention monthly; benchmarks against its network |
| [Meevo](https://www.meevo.com/blog/salon-analytics-software/) | 150+ reports; Advanced Dashboards combining several reports on one screen; BI mobile app comparing periods and locations | Role-based Smart Center: each staff member sees own numbers and goal progress; adjustable KPI definitions such as the retention window |
| [Fresha](https://www.fresha.com/help-center/knowledge-base/reports/614-reporting-and-analytics-overview) | 44 free reports, Performance and Online presence dashboards; Insights add-on for premium and custom reports | Data refreshes about every 20 minutes with a timestamp; per-member report access; Data Connector to Power BI and Tableau |
| [Vagaro](https://www.meevo.com/blog/salon-analytics-software/) | Real-time dashboard of sales, appointments and provider performance; about 30 reports | Booking-source report; but report definitions cannot be changed |
| [GlossGenius](https://www.meevo.com/blog/salon-analytics-software/) | Real-time dashboard; about 10 preset reports | AI "Growth Analyst" builds custom reports on request |
| [SalonIQ](https://faq.saloniq.com/knowledge/what-are-dashboards) | Salon dashboard with forecasts and selectable columns | Request rate, 12-week retention and rebooking each have a published definition |

### Shared reporting engine and UX

| # | Feature | What it does | Phase |
| --- | --- | --- | --- |
| R.01 | KPI cards with change indicators | Each headline number shows % change vs previous period or year, green up / red down | 1 |
| R.02 | Global filters | Date presets, location, staff, service category, booking channel | 1 |
| R.03 | Granularity toggle | Group charts by day, week or month | 1 |
| R.04 | Drill-down | KPI card → detailed report → individual bills and appointments | 1 |
| R.05 | Freshness stamp | "Updated 2 min ago"; near-real-time refresh | 1 |
| R.06 | Role-based visibility | Owner sees all, manager sees their branch, staff see only themselves (with a banner) | 1 |
| R.07 | Export and print | PDF, Excel, CSV; print-friendly layout | 1 |
| R.08 | Mobile-ready reports | Every dashboard readable on a phone and inside the staff and owner apps | 1 |
| R.09 | Metric glossary | Hover any KPI for its definition and formula | 1 |
| R.10 | Saved views and favourites | Save filters and pin reports | 2 |
| R.11 | Scheduled digests | Daily close, weekly and monthly summaries by email or WhatsApp | 2 |
| R.12 | Custom report builder | Pick fields, filters, grouping and charts | 2 |
| R.13 | Adjustable KPI definitions | Set the retention window, rebooking window, what counts as a new client | 2 |
| R.14 | Targets on charts | Monthly targets drawn on sales and KPI charts | 2 |
| R.15 | Custom dashboards | Drag-and-drop widgets into personal dashboards | 3 |
| R.16 | Anomaly alerts | Push alert when sales drop, no-shows spike or stock runs out | 3 |
| R.17 | BI connector | Live feed to Power BI, Tableau, Looker Studio (with 3.25) | 3 |
| R.18 | AI narrative summary | Plain-language weekly story: what changed and why | 4 |
| R.19 | Ask your data | Natural-language questions answered with charts (with 4.04) | 4 |
| R.20 | Peer benchmarks | Compare KPIs with anonymised salons of similar size and country | 4 |

### Owner and manager dashboards

| # | Feature | What it shows | Phase |
| --- | --- | --- | --- |
| O.01 | Business summary dashboard | Net sales by category (services, retail, memberships, packages, gift cards), sales trend, returning-client rate, appointments, utilisation, average ticket, retail-to-service ratio | 1 |
| O.02 | Live floor view | Who is in which chair, running late, next arrivals, today vs target | 1 |
| O.03 | Daily close report | Totals by payment method, tips, refunds, discounts, cash variance | 1 |
| O.04 | Sales analytics | By service, category, product, staff, channel, branch | 1 |
| O.05 | No-show and cancellation dashboard | Rates, lost revenue, deposits kept, worst days, repeat offenders | 1 |
| O.06 | Peak-time heatmap | Visits and revenue by hour × weekday | 2 |
| O.07 | Utilisation dashboard | Booked vs available hours by staff, chair and room; idle gaps | 2 |
| O.08 | Client retention dashboard | New vs returning, first-to-second-visit retention, 12-week retention, rebook and prebook rate, visit frequency, lapsed clients, request rate | 2 |
| O.09 | Client value | Lifetime value, average spend, top clients, RFM segments | 2 |
| O.10 | Acquisition and channels | Online vs desk vs phone vs Google vs Instagram bookings; referral sources | 2 |
| O.11 | Staff leaderboard | Revenue, services, retail attach, rebook rate, utilisation, average ticket, tips, ratings | 2 |
| O.12 | Payroll summary | Commissions, tips, hours, payroll cost as % of revenue | 2 |
| O.13 | Retail and stock dashboard | Best and slow sellers, stock value, days of cover, dead stock, shrinkage | 2 |
| O.14 | Service profitability and mix | Margin per service after product cost and commission; service mix % | 2 |
| O.15 | Memberships and prepaid | Active members, recurring revenue, member churn, failed payments, unused sessions, gift-card liability | 2 |
| O.16 | Marketing ROI | Revenue and bookings per campaign and automation; cost per booking | 2 |
| O.17 | Reputation dashboard | Average rating, review count, NPS, ratings by staff | 2 |
| O.18 | Profit and loss | Revenue, cost of goods, commissions, expenses, net profit; tax summary | 2 |
| O.19 | Owner daily pulse | Push summary at closing time to the owner's phone | 2 |
| O.20 | Accountant pack | Monthly sales, tax, payroll and expense exports sent automatically | 2 |
| O.21 | Cohort retention chart | Clients grouped by first-visit month, tracked over time | 3 |
| O.22 | Revenue forecast | Booked revenue next 30 days; projected month-end vs target | 3 |
| O.23 | Branch comparison | League table and map of branches, drill into any branch | 3 |
| O.24 | Franchise statements | Royalty and marketing-fund statement per franchisee | 3 |

### Staff (worker) views

| # | Feature | What it shows | Phase |
| --- | --- | --- | --- |
| S.01 | My day | Today's appointments, client notes, gaps | 1 |
| S.02 | My earnings | Commission, tips, hours and expected pay for the current period | 1 |
| S.03 | My KPIs | Own revenue, services, retail attach, rebook rate, utilisation, average ticket, live | 2 |
| S.04 | Goal progress | Progress rings for targets set by the manager | 2 |
| S.05 | My clients | Regulars, clients due to rebook, lapsed clients | 2 |
| S.06 | My reviews | Ratings and comments about me | 2 |
| S.07 | Payslips | Pay history and downloadable statements | 2 |
| S.08 | Personal trends | This month vs last; my best services and add-ons | 3 |
| S.09 | Team leaderboard | Opt-in ranking, with an anonymised mode (with 4.28) | 4 |
| S.10 | AI coach | Tips such as "your retail attach is 8% vs team 15%" | 4 |

### Super admin (platform) dashboards

| # | Feature | What it shows | Phase |
| --- | --- | --- | --- |
| A.01 | Platform overview | Salons on trial, paying, churned; MRR, ARR, average revenue per salon | 1 |
| A.02 | Billing and collections | Invoices, failed subscription payments, dunning, overdue salons | 1 |
| A.03 | Messaging usage and cost | SMS, WhatsApp and email volume and cost per salon; margin | 1 |
| A.04 | System health | Uptime, errors, API latency, background job queues | 1 |
| A.05 | Audit and security reports | Admin logins, support access log, data exports | 1 |
| A.06 | MRR movement | New, expansion, contraction, churned and reactivated MRR | 2 |
| A.07 | Trial-to-paid funnel | Signup → onboarding done → first booking or sale → paid | 2 |
| A.08 | Churn and retention | Salon churn, revenue churn, net revenue retention, cohorts by signup month, plan, country | 2 |
| A.09 | Feature adoption | Modules used and active users per salon | 2 |
| A.10 | Payments volume | Value processed through the platform, payment fee income, failures | 2 |
| A.11 | Geography | Salons and revenue by country and currency | 2 |
| A.12 | Salon health score | Logins, bookings, sales, adoption, tickets combined; at-risk salons list | 3 |
| A.13 | Support metrics | Tickets, first response time, resolution time, CSAT | 3 |
| A.14 | Cost and gross margin | Infrastructure and messaging cost per salon vs subscription revenue | 3 |
| A.15 | Partner performance | Salons, revenue and commission per reseller | 3 |
| A.16 | Unit economics | Lifetime value, acquisition cost, LTV:CAC, payback months | 3 |
| A.17 | Benchmark dataset | Anonymised platform-wide KPIs that power R.20 | 4 |

SaaS metric definitions follow common practice, e.g. [net revenue retention](https://dev.to/tsotne_bukiya_9b61b309e3c/saas-metrics-cheat-sheet-the-numbers-that-matter-4jjd) = (starting MRR + expansion − contraction − churned MRR) ÷ starting MRR.
