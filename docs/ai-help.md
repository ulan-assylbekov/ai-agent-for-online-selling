# AI help journal

Real cases from this project, for the "Challenges and AI help" part of the EPAM description.

## 1. Telegram trigger needs a public HTTPS address (stage 3)
- Problem: n8n runs only on a local Mac, and the Telegram Trigger node needs a public HTTPS webhook.
- Asked AI: how can a local n8n receive Telegram messages without a public address?
- Solution: a Schedule Trigger calls `getUpdates` every 10 seconds. A second call with `offset = last update_id + 1` marks messages as read.
- Result: no tunnel is needed. In a mock test, each message got one reply.

## 2. Green checks hid a failed step (stage 3, debugging)
- Problem: all nodes were green, but the bot sent no message.
- Cause: the nodes continue on error, and the Telegram node had returned `Bad Request: chat_id is empty`. Telegram had returned no chats.
- Solution: a final Code node checks the data of every step and shows OK or FAILED. New messages were sent to the bot, and the check was run again.
- Result: all six checks passed.

## 3. Regular expression for order numbers (stage 4, code)
- Problem: customers can write an order number in different ways: `ORD-1001`, `ord 1001`, `ORD1001`.
- Solution suggested by AI: `/\bORD-?\s?(\d{4,})\b/i`, then the number is saved as `ORD-1001`.
- Result: `ord 1001` was recognised in the workflow test.

## 4. AI answers are not trusted blindly (stage 4, optimisation)
- Problem: a model can return broken JSON or a cake that does not exist.
- Solution: Gemini returns only the intent and details. A Code node accepts only known intents, branches and cakes. Prices and stock come from the sheet.
- Result: broken JSON, an API error and unknown IDs were tested. The bot gave a clear reply in each case.

## 5. One hanging AI request stopped the whole bot (stage 4, debugging and optimisation)
- Problem: replies took minutes. One execution was still running after 2 minutes 39 seconds, and all others waited in the queue.
- Asked AI: why does the bot answer so slowly? Screenshots of the Executions tab were used as input.
- Cause: the shop data had been read, but the Gemini request did not return. The workflow set no time limit for it. Production executions run one at a time to keep messages in order, so the queue stopped.
- Solution: a lighter model (`gemini-3.1-flash-lite`), a 15-second limit and a backup model. Five sheet requests became one, and Telegram long polling removed most of the waiting between checks.
- Result: in a mock test, a hanging request no longer blocked the queue, and the backup model answered when the first one failed. In the live n8n, a check without new messages took about 7 seconds, which is the long polling time.

## 6. A false confirmation if saving fails (stage 5, optimisation)
- Problem: if the bot replies first and the sheet is not saved, the customer gets an order number that does not exist.
- Solution suggested by AI: collect all cell changes in one plan, save them in one request, and send replies only after that. If saving fails, the customer gets a clear error message instead.
- Result: a failed save was simulated in n8n. No confirmation was sent to any customer.

## 7. A customer could redirect a staff answer (stage 5, code and regex)
- Problem: staff messages contain `Chat ID: ...`, and the bot uses it to deliver the answer. A customer could type a fake `Chat ID` in a message.
- Solution suggested by AI: accept the ID only on the last line, which the bot writes itself: `/Chat ID: (\d+)\s*$/`.
- Result: the ID typed by a customer is ignored.

## 8. Time rules without double messages (stage 6, optimisation)
- Problem: reminders, cancellations and status messages must be sent once, but the check runs every minute. An update can also be read while another execution is changing the same order.
- Solution suggested by AI: every action leaves a mark in the sheet, such as `reminder_sent_at` or `last_notified_status`, and the mark is saved before the message is sent. Both schedules use one workflow with a limit of one execution at a time.
- Result: in scenario tests, a repeated check sent no second message. When saving failed in an n8n test, nothing was sent, so the next minute can repeat the work.

## 9. Buttons and free text with one set of rules (after stage 6, optimisation)
- Problem: typing a branch, a cake and a time is slow, and every typed answer needs a Gemini request, which can fail.
- Solution suggested by AI: show buttons for each choice. A button creates the same structure that Gemini returns for a message, so both ways use the same checks of stock, time and price.
- Result: in scenario tests, a pickup order can be made with buttons only, without any Gemini request before the receipt. Customers can still write instead.

## 10. The old version kept answering after publishing (live test, debugging)
- Problem: a new version with buttons was published, but the bot still sent messages without buttons.
- Asked AI: why does the old version answer? Screenshots of the editor, the workflow list and the Executions tab were used as input.
- Cause: runs start every 10 seconds but are executed one at a time. Slow runs had built a queue, and every waiting run kept the old version of the workflow. A run made 25 minutes after publishing still had no timer block.
- Solution: **Stop all** in the Executions tab clears the queue. A new node, `On time?`, skips every run that waited more than 30 seconds: `$now.toMillis() - DateTime.fromISO($json.timestamp).toMillis() < 30000`.
- Result: in an n8n test, a run that was 40 seconds late stopped at once, and a fresh run worked as usual. Messages are not lost, because Telegram keeps them for the next run.
