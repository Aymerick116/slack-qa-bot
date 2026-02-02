# Quick Start - Your Bot is Ready! 🚀

Your Slack Q&A bot has been configured with your API keys and is ready to deploy.

## What Was Configured

✅ **`.env` file created** with your credentials:
- `SLACK_BOT_TOKEN` - Your bot token
- `CHANNEL_ID` - Your Slack channel (C0ABP29C279)
- `BOT_USER_ID` - Your bot user ID (U0ABP92TDB8F)
- `ANTHROPIC_API_KEY` - For future LLM features
- `SLACK_SIGNING_SECRET` - For future webhook features

✅ **`.gitignore` created** - Protects your `.env` from being committed

✅ **Code updated** - Uses correct environment variable names

✅ **Dependencies installed** - `@slack/web-api` ready to use

---

## Next Steps (3 Commands)

### 1. Deploy to Notion

```shell
npx workers deploy
```

This will:
- Open your browser to authenticate with Notion
- Upload your worker code
- Register the `slackQABot` capability

### 2. Set Secrets in Notion

```shell
npx workers secrets set SLACK_BOT_TOKEN="xoxb-10410472037142-1039710493128?-EGrvl7WtvbSjwZEwLmyq0a1B"
npx workers secrets set CHANNEL_ID="C0ABP29C279"
npx workers secrets set BOT_USER_ID="U0ABP92TDB8F"
```

**Why?** Notion Workers run in the cloud, so they need the secrets stored securely in Notion (not just in your local `.env`).

### 3. Enable the Sync

```shell
npx workers capabilities enable slackQABot
```

---

## Test It!

### In Slack

1. Make sure the bot is invited to channel C0ABP29C279:
   ```
   /invite @YourBotName
   ```

2. Post a test question:
   ```
   ? What is a Notion worker?
   ```

3. Wait 1-2 minutes for the bot to respond with an answer + sources!

### Check Logs

```shell
npx workers runs list
npx workers runs logs <runId>
```

---

## Connect to Notion Pages

**Important:** The bot needs permission to search your Notion pages!

1. Go to https://notion.so
2. Open any page you want the bot to search
3. Click "..." → "Add connections"
4. Select your Worker
5. Click "Confirm"

Repeat for all pages you want searchable. The bot won't find anything without this step!

---

## Local Development

Your `.env` file is already configured, so you can test locally:

```shell
npm run dev
```

This runs the code with your local environment variables.

---

## Configuration Details

### Your Slack Channel
- **Channel ID**: C0ABP29C279
- **Bot User ID**: U0ABP92TDB8F

### Trigger
The bot responds to messages starting with `?`

To change this, edit `src/index.ts` line 16:
```typescript
const TRIGGER_PREFIX = "!"; // Change to your preference
```

### Sync Frequency
Currently checks every 1 minute (line 306 in `src/index.ts`):
```typescript
schedule: "1m", // Change to "2m", "5m", etc.
```

---

## Troubleshooting

### Bot doesn't respond?

**Check sync is enabled:**
```shell
npx workers capabilities list
```
Look for `slackQABot` with status "enabled"

**Check logs:**
```shell
npx workers runs list --plain | grep slackQABot | head -n1 | cut -f1 | xargs npx workers runs logs
```

**Verify secrets:**
```shell
npx workers secrets list
```
Should show: SLACK_BOT_TOKEN, CHANNEL_ID, BOT_USER_ID

### "No Notion docs found"?

Connect your Worker to Notion pages (see "Connect to Notion Pages" above)

---

## Security Notes

✅ Your `.env` file is in `.gitignore` and won't be committed
✅ Secrets are encrypted in Notion Workers
✅ Bot only has access to invited channels
✅ Never share your tokens publicly

---

## What's Next?

### Test the basics:
1. Deploy with `npx workers deploy`
2. Set secrets (3 commands above)
3. Enable sync
4. Post `? test` in Slack
5. Verify response

### Read more:
- **README.md** - Full setup guide and architecture
- **RUNBOOK.md** - Step-by-step deployment and troubleshooting
- **DEPLOYMENT_SUMMARY.md** - Implementation details

---

## Support

If something doesn't work:
1. Check logs: `npx workers runs logs <runId>`
2. Review RUNBOOK.md troubleshooting section
3. Verify all secrets are set correctly
4. Make sure bot is invited to the channel

---

**Your credentials are ready!** Just deploy and test. 🎉
