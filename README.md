# Maple Crumb order bot

A Telegram bot for a small bakery chain, built as one [n8n](https://n8n.io) workflow. It shows cakes, takes an order, sends an invoice, reads the payment receipt with Gemini and passes the paid order to the branch. A Google Sheet works as a simple CRM.

This is the practical assignment for the n8n module of an EPAM course. The bakery, prices, payee and receipts are fictional. The bot runs in training mode and must not be used for real payments.

## What it does

| Step | Who | What happens |
| --- | --- | --- |
| 1 | Customer | Presses buttons or writes in free text, for example `One Red Velvet please` |
| 2 | Bot | Asks only for missing details, offers every choice as buttons, checks stock and opening hours, shows a summary |
| 3 | Customer | Presses **Confirm** and gets an order number and an invoice |
| 4 | Customer | Sends a receipt as a photo, screenshot or PDF |
| 5 | Bot | Checks amount, payee, date, status and whether the receipt was already used |
| 6 | Branch | Gets the paid order in the staff group and presses **Accept** |
| 7 | Staff | Change the status in the sheet, and the customer gets a message |

Nothing is prepared or shipped before the payment is confirmed. Complaints, allergy questions and unclear receipts go to a person, who can take over the chat from the staff group.

Once a minute the bot also sends a payment reminder after 20 minutes, cancels unpaid orders after 30 minutes, alerts the manager if a branch does not accept an order in 5 minutes, takes back silent chats and sends a daily summary.

## How the workflow works

```mermaid
flowchart LR
  A[Every 10 seconds] --> C[Get Telegram updates]
  C --> D[Read the sheet]
  D --> E{Text or receipt?}
  E -->|text| F[Gemini: intent and details]
  E -->|receipt| G[Gemini: read the receipt]
  E -->|button or staff reply| H[Business rules]
  F --> H
  G --> H
  B[Every minute] --> T[Read the sheet]
  T --> R[Time rules]
  H --> S[Save to the sheet]
  R --> S
  S --> M[Send Telegram messages]
```

- **Trigger:** two schedules. Runs go one at a time, and a run that waited more than 30 seconds is skipped. Long polling is used instead of a webhook, so no public address is needed.
- **Processing:** Gemini only recognises what the customer wants and reads receipts. Prices, stock, totals and payment checks come from the sheet and from code.
- **Output:** all changes are saved in one request, and messages are sent only after that.

## Repository

| Path | Contents |
| --- | --- |
| `workflow/maple-crumb-bot.json` | The workflow to import into n8n |
| `workflow/connection-check.json` | A small workflow that checks all connections |
| `workflow/src/`, `workflow/build.py` | Sources of the Code nodes and the script that builds the workflow |
| `data/` | The demo sheet, the training receipt generator and sample receipts |
| `docker/` | Docker Compose file for a local n8n |
| `tests/` | Scenario tests of the bot logic |
| `docs/setup.md` | How to install and start the bot |
| `docs/demo.md` | How to check the full order path |
| `docs/ai-help.md` | Problems solved with AI during the work |

## Tests

The tests need Node.js, Python 3 and `openpyxl`. They run the code of the nodes against a copy of the demo sheet, without n8n, Telegram or Gemini.

```bash
pip install openpyxl
npm install
npm test
```

After a change in `workflow/src`, run `npm run build` and import the new JSON file into n8n.

## Limits

- One order contains one type of cake, in any quantity.
- A receipt check proves only what is printed on the receipt. A real shop should also confirm payments with the bank.
- The bot understands messages in different languages but answers in English.
- Orders are kept in a Google Sheet, which is enough for a demo but not for a high load.
