---
title: Bert's Bank
kicker: Local-first finance app with a careful AI assistant
summary: A Windows desktop finance app that keeps every byte on the machine, with an optional Claude assistant that can only act through six confirmed tools.
order: 5
year: "2026"
kind: personal
role: Solo developer
stack: [Tauri 2, Rust, React 19, TypeScript, Tailwind CSS 4, SQLite, Claude API (tool use)]
cover:
  src: ./bertsbank/bertsbank-01-dashboard.webp
  alt: "Bert's Bank dashboard with a net-worth chart, accounts and insights, using sample data"
gallery:
  - src: ./bertsbank/bertsbank-02-insights.webp
    alt: "Bert's Bank insights page with spending charts, using sample data"
    caption: "Insights"
  - src: ./bertsbank/bertsbank-03-investments.webp
    alt: "Bert's Bank investments page with holdings, using sample data"
    caption: "Investments"
  - src: ./bertsbank/bertsbank-04-subscriptions.webp
    alt: "Bert's Bank subscriptions and recurring bills page, using sample data"
    caption: "Subscriptions and recurring bills"
  - src: ./bertsbank/bertsbank-05-planning.webp
    alt: "Bert's Bank planning page with goals, using sample data"
    caption: "Planning and goals"
---

Accounts sync read-only, market data comes from free quote APIs, and everything else stays local: net worth, transactions with rules and tags, budgets, recurring bills and subscriptions, goals, holdings with candles and watchlists, an insights page and a weekly recap. Three visual themes each come in dark and light.

The optional assistant runs on the user's own key. It can read finances and make bookkeeping changes only through six tools, and every change needs a one-click confirmation token. The security model is explicit: no server, no telemetry, no money movement, a sandboxed webview with a strict content security policy, and secrets in the operating system's credential store.

Screens shown here use the app's built-in sample data.
