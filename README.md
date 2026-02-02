# Slack Q&A Bot - Notion Worker

A Notion Worker that monitors a Slack channel for questions (messages starting with `?`) and automatically responds with answers based on Notion docs.

## How It Works

1. The worker runs a sync every minute that polls Slack for new messages
2. When it finds a message starting with `?` in the configured channel, it:
   - Searches Notion docs for relevant content using keyword search
   - Generates a concise answer based on the top search results
   - Posts a reply in the same Slack thread with the answer and source links
3. Tracks processed messages to avoid duplicate responses

## Prerequisites

- Node >= 22
- npm >= 10
- A Slack workspace with:
  - A Slack bot/app with `channels:history` and `chat:write` scopes
  - The bot invited to your target channel
- A Notion workspace with pages to search

## Setup Guide

### 1. Install Dependencies

```shell
npm install
```

### 2. Create a Slack Bot

1. Go to https://api.slack.com/apps and click "Create New App"
2. Choose "From scratch" and give it a name (e.g., "Notion Q&A Bot")
3. Navigate to "OAuth & Permissions" and add these Bot Token Scopes:
   - `channels:history` (to read messages)
   - `chat:write` (to post replies)
4. Install the app to your workspace
5. Copy the "Bot User OAuth Token" (starts with `xoxb-`)

### 3. Get Your Slack Channel ID

1. Open Slack in a browser
2. Navigate to the channel you want to monitor
3. Copy the channel ID from the URL (e.g., `C01234ABCDE`)
   - Or right-click the channel → "View channel details" → scroll to the bottom

### 4. Invite the Bot to Your Channel

In Slack, type: `/invite @YourBotName` in the target channel

### 5. Deploy the Worker

Authenticate with Notion and deploy:

```shell
npx workers deploy
```

Follow the prompts to connect to your Notion workspace.

### 6. Set Secrets

Configure the required environment variables:

```shell
npx workers secrets set SLACK_BOT_TOKEN="xoxb-your-token-here"
npx workers secrets set CHANNEL_ID="C01234ABCDE"
npx workers secrets set BOT_USER_ID="U01234ABCDE"
```

**Important**: Never commit these tokens to version control!

**Note**: For local development, these values are already in your `.env` file.

### 7. Connect Worker to Notion Pages

The bot needs access to search your Notion pages:

1. Go to https://notion.so and navigate to your workspace
2. Find the pages/databases you want the bot to search
3. Click the "..." menu → "Add connections"
4. Select your deployed Worker from the list
5. Grant access

Without this step, Notion search will return empty results.

### 8. Enable the Sync

Enable the sync to start processing messages:

```shell
npx workers capabilities enable slackQABot
```

### 9. Test It

In your Slack channel, post a message starting with `?`:

```
? How do I deploy a worker?
```

Within 1-2 minutes, the bot should reply with an answer based on your Notion docs!

## Configuration

### Trigger Prefix

By default, the bot responds to messages starting with `?`. To change this, edit `TRIGGER_PREFIX` in `src/index.ts` (line 14):

```typescript
const TRIGGER_PREFIX = "?"; // Change to your preferred trigger
```

### Sync Frequency

The bot checks for new messages every 1 minute. To change this, edit the `schedule` in `src/index.ts` (line 304):

```typescript
schedule: "1m", // Options: "1m", "5m", "30m", "1h", etc.
```

## Debugging & Monitoring

### View Recent Runs

```shell
npx workers runs list
```

### View Logs for Latest Run

```shell
npx workers runs list --plain | head -n1 | cut -f1 | xargs npx workers runs logs
```

### View Logs for a Specific Run

```shell
npx workers runs logs <runId>
```

### Check Sync Status

```shell
npx workers capabilities list
```

Look for `slackQABot` - it should show as "enabled" and display the last run time.

## Troubleshooting

### Bot doesn't respond to messages

1. **Check the bot is invited**: Type `/invite @YourBotName` in the channel
2. **Verify secrets are set**:
   ```shell
   npx workers secrets list
   ```
   Should show `SLACK_BOT_TOKEN`, `CHANNEL_ID`, and `BOT_USER_ID`
3. **Check logs**:
   ```shell
   npx workers runs list --plain | grep slackQABot | head -n1 | cut -f1 | xargs npx workers runs logs
   ```
4. **Verify sync is enabled**:
   ```shell
   npx workers capabilities enable slackQABot
   ```

### Bot replies with "I couldn't find any Notion docs"

1. **Connect Worker to Notion pages**:
   - Go to the pages you want searchable
   - Click "..." → "Add connections" → select your Worker
2. **Check page permissions**: The Worker needs "read" access to pages
3. **Verify search works**:
   - Check logs to see if Notion search is returning results
   - Try broader search terms in your question

### Bot is responding to its own messages

Check logs - the code filters out bot messages with `!msg.bot_id`. If issues persist, check the Slack bot user ID and add additional filtering.

### "SLACK_BOT_TOKEN not configured" error

The secrets aren't available at runtime. Make sure you ran:
```shell
npx workers secrets set SLACK_BOT_TOKEN="xoxb-your-token"
npx workers secrets set CHANNEL_ID="C01234ABCDE"
npx workers secrets set BOT_USER_ID="U01234ABCDE"
```

Then redeploy:
```shell
npx workers deploy
```

### Rate limiting / too many messages

The bot processes messages sequentially. If you're getting rate limited by Slack:
1. Reduce sync frequency (e.g., `schedule: "2m"`)
2. Add rate limiting logic in `processMessage()`

## Development

### Run Locally

```shell
npm run dev   # Watch and run src/index.ts
npm run check # Type-check only
npm run build # Compile to dist/
```

### Manual Execution

Test the sync manually without waiting for the schedule:

```shell
npx workers exec slackQABot
```

### View Deployed Bundle

```shell
npx workers bundle download
```

## Architecture

The bot is implemented as a **scheduled sync** (not a webhook) that:
- Polls Slack every minute for new messages
- Uses Notion's search API to find relevant docs
- Replies via Slack's Web API with answers + sources
- Maintains state to track processed message IDs

This approach works within the Notion Workers SDK architecture and doesn't require exposing a public webhook endpoint.

## Limitations & MVP Simplifications

- **Keyword search only**: Uses Notion's built-in search (no semantic/vector search or embeddings)
- **No LLM**: Answer generation is simple snippet concatenation
- **Polling-based**: 1-2 minute delay between message and response
- **Single channel**: Only monitors one configured channel
- **Simple trigger**: Only responds to messages starting with `?`

## Future Enhancements

- Add semantic search using embeddings (e.g., OpenAI, Cohere)
- Integrate an LLM for better answer generation
- Support multiple channels or DMs
- Add conversation history/context awareness
- Support @mentions as an alternative trigger
- Add caching for frequently asked questions
- Implement real-time webhooks (if Workers SDK adds support)

## Security Notes

- Bot tokens are stored as encrypted secrets via `npx workers secrets`
- Never log or expose `SLACK_BOT_TOKEN` in code
- The bot only has access to channels it's explicitly invited to
- Request IDs in logs help trace execution without exposing sensitive data

## License

Private - Internal Use Only
