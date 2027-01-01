# Kitchen screen

Why: cooks see what to make without paper, waiters know what is ready, the owner sees how long dishes take.

Approved by the owner, 2027-01-01 (Android tablet or phone, in Chrome).

- Dishes sent to the kitchen, grouped by order, oldest first, with table or "Takeout" and a timer.
- The cook taps Ready per dish (or all of an order); a mistake can be undone.
- The POS shows which dishes are ready.
- New dishes make a sound (after the screen's "Turn on sound" is tapped; browsers require a tap).
- Cancelled dishes are marked and stay until the cook taps OK.
- Today's count, average and longest time from sent to ready.
- One screen with a Food / Drinks filter.

Approaches: a page in RRMS (chosen: one system, no install); a kitchen printer (paper, no timing);
a separate Android app (second codebase).

My calls: each menu category is food, drinks or "not made here" (delivery fees, containers, Others);
the owner or manager can change it on the screen. Roles: owner, manager, kitchen. The screen asks
every 5 seconds. A timer turns red after 15 minutes. Dishes older than 24 hours drop off.
Not in this version: "Served" step, printing. Putting RRMS online comes after.
