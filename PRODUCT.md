# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: professionals (doctors, lawyers, engineers, scientists, finance, business, creative and other experts) who apply to Brightpeer and get paid to improve AI: they review model answers, write tasks and rate models, remotely and flexibly.

Secondary: companies, especially AI labs and AI firms, that request experts, model evaluations (Brightpeer Bench), full-time hires and API access.

Also: the owner, who runs everything through the admin area.

## Product Purpose

Brightpeer connects qualified professionals with companies that want to make their AI better. Experts apply (CV, field test, interview incl. AI video interview with the assistant Jarvis, ID check), log hours and are paid weekly. Companies post requests, get proposed experts, run blind side-by-side model evaluations and can hire full-time.

## Positioning

- Multilingual: the site is available in English, German, French, Italian and Spanish, aimed at professionals in Europe.
- Fair pay: clear hourly rates, approved hours paid every Wednesday (work week Monday–Sunday).
- Only real numbers: no invented figures, ratings, testimonials or promises; the Bench leaderboard shows only real ratings (a model needs at least 10).
- Personal and small: a small team, every application is reviewed personally.

## Capabilities and Constraints

- Static site: index.html, css/style.css, js/app.js (+ i18n.js, tr.js, tr-more.js, content.js, config.js), backend on Supabase (database, auth, Edge Functions).
- **The whole site is frozen** (see AGENTS.md): nothing on Brightpeer may change – code, design, text, translation, layout, prices, e-mails, database, settings – unless the owner explicitly asks for that specific change. No unrequested clean-ups, refactors or "improvements".
- Every change bumps the cache version `?v=VERSION` in all places at once (see AGENTS.md).
- Areas: public pages (home role list, fields, services, companies, resources, newsroom, API docs), expert dashboard, company dashboard, admin area (15 tabs in one row), Jarvis help assistant for everyone.

## Brand Commitments

- Logo: a green dot. Brand green #0F9D6B (logo, loader, small dots). Green for text and buttons is the darker #0B7A53 so it reaches 4.5:1 contrast (owner, 02.12.2026).
- Fonts: Public Sans for body text, Schibsted Grotesk for headings (owner chose them on 02.12.2026, replacing Inter and Space Grotesk).
- No icon tiles above headings and no cards inside cards (owner, 02.12.2026).
- Admin area stays calm and plain: little text, few colours, tidy tables.

## Evidence on Hand

Only real facts in js/content.js (resources, newsroom). No testimonials, customer logos or usage numbers exist; future work must not fabricate them.

## Product Principles

1. Experts come first: the site must make applying and working easy and trustworthy for professionals.
2. Honest by default: show only real numbers and promises Brightpeer can keep.
3. Every language is a first-class language.
4. Calm, clear and simple beats flashy.
5. Never change what the owner has approved without being asked.
