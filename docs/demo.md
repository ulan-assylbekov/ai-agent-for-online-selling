# Full order check

Send customer messages in a private chat with the bot. The staff group plays the branch, the manager and the owner.

## Main path

1. Send `Hi` and press the **Central** button
2. Press **Red Velvet**, then **Pickup**
3. Press **Tomorrow**, then **18:00**
4. Press **Confirm**. The bot sends an order number and an invoice for 12,000 ₸.
5. Open `data/receipt-generator.html` in a browser. Enter the order number and the amount, choose **Wrong amount**, press **Create new receipt** and **Download PNG**. Send the file to the bot. It must refuse the receipt.
6. Choose **Correct receipt**, create and download it again, and send it. The bot confirms the payment.
7. In the staff group, press **Accept**. The customer gets a message, and the status becomes `Preparing`.
8. In the **Orders** tab, change the status to `Picked up`. Within about a minute the customer gets a message.

The same order can be made with one message: `One Red Velvet from Central, pickup tomorrow at 6 pm`.

## Payment time limit

The time limit is set when the invoice is sent. For a quick check, set `payment_reminder_minutes` to 2 and `payment_window_minutes` to 4 in **Settings**, and make a new order without paying. The bot sends a reminder and then cancels the order. After the check, return the values to 20 and 30.

## Other cases

| Action | Expected result |
| --- | --- |
| Set `Preparing` for an unpaid order | The status returns to `Awaiting payment`, and the group gets a message |
| Send a receipt after the automatic cancellation | The receipt goes to staff. If they set `Paid`, the order goes to the branch |
| Send the same receipt for two orders | The second order is not confirmed |
| Send an unreadable receipt twice | The receipt goes to staff, and the time limit stops |
| Do not press **Accept** for 5 minutes | The manager gets an alert |
| Ask `Does the Honey Cake contain nuts?` | The question goes to staff with a **Take over chat** button |
| Reply to a customer message in the group | The customer gets the answer, and the bot stays silent in that chat |

To reset the demo, clear the rows under the headers in **Orders** and **Conversations**, and restore the quantities in **Stock**.
