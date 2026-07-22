# Marmarica AI Knowledge Reference Index

This folder is the reference library for Mariam, the Marmarica private host. Keep information factual, dated, and tied to source files. The operations server selects only the most relevant references for each guest message so replies stay faster and more accurate.

## Current Authority Order

1. Current dated menus and PDFs supplied by Marmarica.
2. `masyaf-things-to-do-2026.md` for current Masyaf destination features, opening hours, discounts, and reservations.
3. Current factsheet and Masyaf service flyer.
3. Curated price and hours index.
4. Historical menus only when no current menu covers the item.

## Core References

- `marmarica-masyaf-base.md` - identity, tone, place names, core hospitality behavior.
- `marmarica-factsheet-2026.md` - Marmarica amenities, hospitality tone, resort features.
- `masyaf-things-to-do-2026.md` - primary current Masyaf activities, restaurants, RITSA, Marmarica, Peppermint, hours, discounts and reservation contacts.
- `masyaf-flyer-services-2026.md` - Masyaf destination services, Ritsa, events, services, tenant notes.

## Dining And Prices

- `menus-prices-curated.md` - quick price and hours index used before answering price questions.
- `marmarica-restaurant-menu-2026-06-10.md` - current Marmarica restaurant menu and prices.
- `marmarica-in-room-dining-menu-2026-06-10.md` - current in-room dining menu and breakfast availability.
- `marmarica-minibar-menu.md` - current minibar PDF prices, inclusive of taxes.
- `olive-tree-menu.md` - older Olive Tree reference only; do not override current dated menus.

## Bot Response Rules

- Mariam answers as a Marmarica private host, not as a generic chatbot.
- Quote menu prices only when the selected reference includes them.
- If an item, hour, price, or availability is missing, say the Marmarica team will confirm it.
- Keep replies short unless the guest asks for details.
- Do not claim a request was sent unless the system created or already shows that request.
- For normal orders, ask one confirmation before creating the request.
- For true emergencies create the request immediately with empathy. For normal comfort requests, understand and confirm details first.

## Adding New Sources

1. Extract the PDF or menu into a clean `.md` file.
2. Add source name, supplied date, tax/service notes, and host rules.
3. Update `menus-prices-curated.md` if the source changes prices or hours.
4. Add the file to `KNOWLEDGE_SOURCES` in `operations-server.js` if Mariam should select it automatically.
