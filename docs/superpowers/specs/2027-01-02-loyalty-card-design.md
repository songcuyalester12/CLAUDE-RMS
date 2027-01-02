# Virtual loyalty card

Status: approved by the owner. Parts 1 and 2 built.

## Intent
Bring customers back, and tell them about promos.

## Goals
A card on the customer's phone, stamps at payment, a free item when full, promos with phone alerts.

## Not goals
Online ordering, points per peso, SMS, customer passwords, APK (may follow later).
Anti-goal: anything that slows the cashier at payment.

## Approaches
1. **Web app added to the home screen (picked).** Free, Android and iPhone, updates itself.
2. APK wrapping the web app. Real Android app, install warnings, Android only. Possible later.
3. Native app. Much more work, second codebase.

## Rules
- Join by scanning a store QR code: name, mobile number, consent to store them.
  Promo alerts are a separate, optional choice. The customer can delete their account.
- No password. The card stays on the phone. On a new phone, a manager reissues it after
  checking the mobile number. Joining with an existing number never opens that card.
- One stamp per paid order of at least the minimum (default 200 pesos), once per order.
  A voided order takes its stamp back.
- 10 stamps (editable) earns one free item. The manager ticks several; the customer picks one. The cashier adds it to the
  order, then Redeem makes it zero price, so stock is still deducted. It does not apply to the minimum.
- Cashier finds the card by scanning its QR, or typing the mobile number (no camera needed).
- Promos: title, message, optional photo, end date. Publishing sends one alert.
- Owner and manager: settings, members, promos. Cashier: stamp and redeem only.

## Left to the builder
Web push (server-side sending, keys kept in .env as secrets). On iPhone the home screen app
does not share storage with Safari, so the card link must carry over when installed.

## Stages
1. Join, card, stamps, redeem, Loyalty page.
2. Promos and alerts.
