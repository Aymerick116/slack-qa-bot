# Slack Q&A Bot - Implementation Summary

## What Was Built

A Slack Q&A bot powered by Notion Workers that:
- Monitors a Slack channel for questions (messages starting with `?`)
- Searches Notion docs for relevant content
- Replies in Slack threads with answers + source links
- Runs automatically every minute via scheduled sync

## Architecture Decision

**Implementation approach**: Scheduled sync (polling-based)

**Why**: The Notion Workers SDK provides four capability types:
- `worker.sync()` - scheduled jobs
- `worker.tool()` - callable by Notion agents
- `worker.automation()` - triggered from Notion UI
- `worker.oauth()` - OAuth flows

None of these directly support HTTP webhooks, so we implemented the bot as a **scheduled sync** that:
1. Polls Slack for new messages every minute
2. Filters for messages starting with `?`
3. Processes each message (search Notion → generate answer → reply)
4. Tracks processed message IDs to avoid duplicates

**Trade-off**: 1-2 minute response delay vs. instant webhook-based responses

## Files Changed

### 1. `package.json`
**Change**: Added `@slack/web-api` dependency

```json
"dependencies": {
  "@project-ajax/cli": ">=0.0.0",
  "@project-ajax/sdk": ">=0.0.0",
  "@slack/web-api": "^7.9.0"
}
```

### 2. `src/index.ts` (complete rewrite)
**Change**: Replaced sample sync/tool/automation with Slack Q&A bot

**Key sections**:
- **Configuration** (lines 12-14): Environment variables for tokens and channel
- **Slack Message Retrieval** (lines 58-103): Fetches and filters messages
- **Notion Search** (lines 109-182): Searches pages and extracts snippets
- **Answer Generation** (lines 188-212): Simple keyword-based answer builder
- **Slack Reply** (lines 218-252): Posts threaded replies with sources
- **Message Processing** (lines 258-295): Orchestrates the full flow
- **Sync Worker** (lines 301-372): Main scheduled job that ties everything together

**Configuration constants**:
```typescript
const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN;
const ALLOWED_CHANNEL_ID = process.env.ALLOWED_CHANNEL_ID;
const TRIGGER_PREFIX = "?";
```

**State tracking**:
```typescript
type SyncState = {
  processedMessages: ProcessedMessage[];
  lastCheckTime: number;
};
```

### 3. `README.md` (complete rewrite)
**Change**: Replaced generic Worker docs with Slack Q&A bot setup guide

**Sections**:
- How It Works
- Prerequisites
- Setup Guide (9 steps)
- Configuration options
- Debugging & Monitoring
- Troubleshooting
- Architecture details
- Limitations & future enhancements

### 4. `RUNBOOK.md` (new file)
**Purpose**: Step-by-step deployment and testing instructions

**Sections**:
- Prerequisites checklist
- 8-step deployment process
- Common issues & solutions
- Manual testing commands
- Configuration tweaks
- Monitoring & maintenance
- Rollback procedures

### 5. `DEPLOYMENT_SUMMARY.md` (this file)
**Purpose**: High-level overview of changes

## Key Features Implemented

### ✅ Slack Integration
- Polls channel history using Slack Web API
- Filters for messages starting with `?`
- Excludes bot messages to prevent loops
- Posts replies in threads for clean conversations

### ✅ Notion Search
- Uses Notion's built-in search API (keyword-based)
- Returns top 5 results
- Extracts page titles and content snippets (first 200 chars)
- Handles search errors gracefully

### ✅ Answer Generation
- Concatenates snippets from top 3 results
- Formats answer with context
- Falls back to clarifying questions if no results
- No LLM required (simple keyword matching)

### ✅ Source Citations
- Formats Notion page URLs as clickable Slack links
- Shows all sources used to generate answer
- Includes page titles for easy reference

### ✅ State Management
- Tracks processed message IDs to avoid duplicates
- Maintains last check time for efficient polling
- Keeps last 1000 messages in state (prevents unbounded growth)
- Uses `mode: "incremental"` for persistent state

### ✅ Error Handling
- Validates configuration at runtime
- Logs errors with request IDs for tracing
- Posts error messages to Slack on failures
- Continues processing remaining messages on individual failures

### ✅ Logging & Observability
- Every operation has a unique 8-character request ID
- Clear log structure: `[requestId] Action description`
- Never logs secrets or tokens
- Logs searchable by capability name (`slackQABot`)

## Configuration

### Required Secrets
| Secret | Example | How to Get |
|--------|---------|------------|
| `SLACK_BOT_TOKEN` | `xoxb-123-456-abc` | Slack app OAuth settings |
| `CHANNEL_ID` | `C01234ABCDE` | Slack channel URL or details |
| `BOT_USER_ID` | `U01234ABCDE` | Slack app settings (Bot User ID) |

### Optional Customization
| Setting | Location | Default | Options |
|---------|----------|---------|---------|
| Trigger prefix | `src/index.ts:14` | `"?"` | Any string |
| Sync frequency | `src/index.ts:304` | `"1m"` | `"1m"` to `"7d"` |

## Testing Strategy

### End-to-End Test
1. Post `? test question` in Slack
2. Wait 1-2 minutes
3. Verify bot replies with answer + sources

### Manual Trigger
```shell
npx workers exec slackQABot
```

### Log Inspection
```shell
npx workers runs list --plain | head -n1 | cut -f1 | xargs npx workers runs logs
```

**Look for**:
- `=== Slack Q&A Bot Sync Started ===`
- `Found N relevant messages`
- `Processing message ...`
- `Successfully posted reply`
- `=== Slack Q&A Bot Sync Completed ===`

## Limitations (MVP Simplifications)

1. **No semantic search**: Uses Notion's keyword search only
2. **No LLM**: Simple snippet concatenation instead of generative answers
3. **Polling delay**: 1-2 minute response time
4. **Single channel**: Only monitors one configured channel
5. **Simple trigger**: Only responds to `?` prefix (not @mentions)
6. **No conversation context**: Each question is independent

## Future Enhancement Ideas

### Near-term
- [ ] Add support for @mention triggers
- [ ] Support multiple channels via comma-separated IDs
- [ ] Add question intent detection (avoid responding to rhetorical questions)
- [ ] Cache frequent queries to reduce Notion API calls

### Medium-term
- [ ] Integrate embeddings for semantic search (OpenAI, Cohere)
- [ ] Add LLM-based answer generation (Claude, GPT-4)
- [ ] Track conversation threads for multi-turn Q&A
- [ ] Add reaction-based feedback (👍/👎)

### Long-term
- [ ] Real-time webhooks (if Workers SDK adds support)
- [ ] Support for DMs and private channels
- [ ] Answer quality scoring and improvement suggestions
- [ ] Integration with Notion AI for enhanced answers

## Security Considerations

### ✅ Implemented
- Secrets stored via `npx workers secrets` (encrypted)
- No secrets logged in code
- Bot only accesses invited channels
- Message filtering prevents bot loops
- Request IDs for tracing without exposing data

### 🔒 Production Recommendations
- Rotate `SLACK_BOT_TOKEN` quarterly
- Audit Notion page connections regularly
- Monitor logs for suspicious activity
- Rate limit responses if needed
- Consider restricting to specific user IDs

## Quick Start Commands

```shell
# 1. Install dependencies
npm install

# 2. Deploy to Notion
npx workers deploy

# 3. Set secrets
npx workers secrets set SLACK_BOT_TOKEN="xoxb-..."
npx workers secrets set CHANNEL_ID="C..."
npx workers secrets set BOT_USER_ID="U..."

# 4. Enable sync
npx workers capabilities enable slackQABot

# 5. Test manually
npx workers exec slackQABot

# 6. View logs
npx workers runs list --plain | head -n1 | cut -f1 | xargs npx workers runs logs
```

## Success Metrics

**Deployment is successful when**:
1. ✅ Type check passes (only `@slack/web-api` warning before npm install)
2. ✅ Deploy completes without errors
3. ✅ Secrets are set and visible via `npx workers secrets list`
4. ✅ Sync is enabled in `npx workers capabilities list`
5. ✅ Test message gets response within 2 minutes
6. ✅ Response includes answer + Notion sources
7. ✅ No errors in logs

## Troubleshooting Quick Reference

| Symptom | Most Likely Cause | Solution |
|---------|-------------------|----------|
| No response | Sync not enabled | `npx workers capabilities enable slackQABot` |
| "Token not configured" | Secrets not set | `npx workers secrets set SLACK_BOT_TOKEN="..."` |
| "No Notion docs found" | Worker not connected | Add connections in Notion page settings |
| "not_in_channel" error | Bot not invited | `/invite @BotName` in Slack |
| Old messages processed | First run behavior | Normal - subsequent runs only process new messages |

## Support & Resources

- **Setup**: See `README.md`
- **Deployment**: See `RUNBOOK.md`
- **Worker SDK**: See `CLAUDE.md`
- **Logs**: `npx workers runs logs <runId>`
- **Status**: `npx workers capabilities list`

---

**Implementation Date**: 2026-02-02
**Framework**: Notion Workers SDK
**Language**: TypeScript (strict mode)
**Architecture**: Scheduled sync (polling-based)
**Trigger**: Messages starting with `?`
