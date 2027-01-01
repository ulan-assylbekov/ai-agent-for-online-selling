# Setup

You need Docker Desktop, a Telegram account, a Google account and a Gemini API key. Keep tokens and keys only in `.env` and in n8n credentials.

## 1. Telegram

1. Open [@BotFather](https://t.me/BotFather), send `/newbot` and follow the steps. Copy the token.
2. Create a group for staff and add the bot to it.
3. Send `/start` to the bot in a private chat. In the group, send `/start@your_bot_name`.

## 2. n8n

```bash
cd docker
cp .env.example .env
# open .env and paste the bot token
docker compose up -d
```

Open http://localhost:5678 and create the owner account.

## 3. Google Sheet

Import `data/maple-crumb-crm.xlsx` into Google Sheets with **File > Import**, so that it becomes a native Google Sheet.

## 4. Credentials in n8n

| Credential | What is needed |
| --- | --- |
| Google Sheets OAuth2 API | An OAuth client from Google Cloud Console with the Google Sheets and Google Drive APIs enabled. Use the redirect URL shown in n8n. Add your account as a test user. |
| Google Gemini (PaLM) API | An API key from [Google AI Studio](https://aistudio.google.com/apikey) |
| Telegram API | The bot token. Only the connection check uses this credential; the bot reads the token from `.env`. |

While the Google app is in Testing mode, the Google sign-in expires after 7 days and has to be renewed.

## 5. Connection check

1. Create an empty workflow, open the **•••** menu next to its name and choose **Import JSON**. Select `workflow/connection-check.json`.
2. Choose your credentials in the Google Sheets, Gemini and Telegram nodes, and your sheet in **Read Settings**.
3. Run it while the bot workflow is not published, and open the **Result** node. It shows the ID of the staff group.
4. Put this ID into the three yellow cells in the **Settings** tab: `branch_chat_id`, `manager_chat_id` and `owner_chat_id`.

## 6. The bot

1. Import `workflow/maple-crumb-bot.json` into a new workflow.
2. In the **Config** node, paste the link to your sheet into `sheet_url`.
3. Choose the Google Sheets credential in **Read shop data**, **Read orders** and **Save to sheet**.
4. Choose the Gemini credential in **Understand message**, **Try backup model** and **Read receipt**.
5. Press **Publish**.

## Update the bot

Import the new `workflow/maple-crumb-bot.json` over the old nodes, or into a new workflow after you unpublish the old one. Fill in **Config**, choose the credentials again and press **Publish**. Only one version may be published at a time. Do not press **Execute** while the bot is published.

## If something does not work

| What you see | What to check |
| --- | --- |
| The bot does not answer | The workflow is published, and no other program reads updates of the same bot |
| `Your request is invalid or could not be processed by the service` in **Get updates** after a manual run | The published bot is already asking Telegram for messages, and Telegram allows only one such request at a time. Do not press **Execute** while the workflow is published |
| `Technical problem` reply | Open the **Executions** tab. Usually Gemini did not answer in time or the Google sign-in has expired |
| The old version still answers after an update | Open **Executions** and press **Stop all**. Waiting runs keep the version they were started with |
| No order in the staff group | The order is not paid yet, or the group ID in Settings is wrong |
| The group ID stopped working | Telegram turned the group into a supergroup. Get the new ID and update Settings |

The bot token is part of the Telegram request address, so it can be visible in n8n executions. Check screenshots and videos before you share them, and check every exported workflow for your sheet link.
