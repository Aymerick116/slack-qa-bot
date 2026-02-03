import { Worker } from "@project-ajax/sdk";
import * as Schema from "@project-ajax/sdk/schema";
import { WebClient } from "@slack/web-api";
import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import { initializeHoneycomb, withSpan, addEvent, setAttributes, getTracer, flushTraces } from "./honeycomb";
import { SpanStatusCode } from "@opentelemetry/api";

const worker = new Worker();
initializeHoneycomb();
export default worker;

// ============================================================================
// Configuration
// ============================================================================

const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN;
const CHANNEL_ID = process.env.CHANNEL_ID;
const BOT_USER_ID = process.env.BOT_USER_ID;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const TRIGGER_PREFIX = "?"; // Messages must start with this character

// ============================================================================
// Types
// ============================================================================

type ProcessedMessage = {
	ts: string; // message timestamp (Slack's unique message ID)
	processedAt: number;
};

type SlackMessage = {
	ts: string;
	text: string;
	user: string;
	thread_ts?: string;
};

type NotionSearchResult = {
	title: string;
	snippet: string;
	url: string;
};

type SyncState = {
	processedMessages: ProcessedMessage[];
	lastCheckTime: number;
};

// ============================================================================
// Slack Client
// ============================================================================

function getSlackClient(): WebClient {
	if (!SLACK_BOT_TOKEN) {
		throw new Error("SLACK_BOT_TOKEN environment variable is required");
	}
	return new WebClient(SLACK_BOT_TOKEN);
}

// ============================================================================
// Slack Message Retrieval
// ============================================================================

async function fetchRecentSlackMessages(
	channelId: string,
	oldestTimestamp: number,
): Promise<SlackMessage[]> {
	return withSpan(
		"fetch_slack_messages",
		{
			"slack.channel_id": channelId,
			"slack.oldest_timestamp": oldestTimestamp,
		},
		async () => {
			const slack = getSlackClient();
			const requestId = randomUUID().slice(0, 8);

			const oldestSeconds = oldestTimestamp / 1000;
			console.log(`[${requestId}] Fetching Slack messages:`);
			console.log(`[${requestId}]   - Channel: ${channelId}`);
			console.log(`[${requestId}]   - Since timestamp: ${oldestTimestamp} (${new Date(oldestTimestamp).toISOString()})`);
			console.log(`[${requestId}]   - Oldest (seconds): ${oldestSeconds}`);
			console.log(`[${requestId}]   - Trigger prefix: "${TRIGGER_PREFIX}"`);

			try {
				console.log(`[${requestId}] Calling Slack API conversations.history...`);
				const result = await slack.conversations.history({
					channel: channelId,
					oldest: oldestSeconds.toString(),
					limit: 100,
				});

				console.log(`[${requestId}] Slack API response received`);
				console.log(`[${requestId}]   - ok: ${result.ok}`);
				console.log(`[${requestId}]   - messages count: ${result.messages?.length || 0}`);

				// Add Honeycomb event for API response
				addEvent("slack_api_response", {
					"slack.ok": result.ok,
					"slack.message_count": result.messages?.length || 0,
				});

				if (!result.ok) {
					console.error(`[${requestId}] Slack API error: ${result.error}`);
					return [];
				}

				if (!result.messages || result.messages.length === 0) {
					console.log(`[${requestId}] No messages returned from Slack API`);
					return [];
				}

				console.log(`[${requestId}] Processing ${result.messages.length} messages from Slack...`);

				// Log all messages for debugging
				result.messages.forEach((msg: any, idx: number) => {
					console.log(`[${requestId}] Message ${idx + 1}:`);
					console.log(`[${requestId}]   - ts: ${msg.ts}`);
					console.log(`[${requestId}]   - user: ${msg.user || "(no user)"}`);
					console.log(`[${requestId}]   - bot_id: ${msg.bot_id || "(not a bot)"}`);
					console.log(`[${requestId}]   - text: "${(msg.text || "").substring(0, 100)}${msg.text?.length > 100 ? "..." : ""}"`);
					console.log(`[${requestId}]   - starts with "${TRIGGER_PREFIX}": ${msg.text?.trim().startsWith(TRIGGER_PREFIX)}`);
				});

				// Filter out bot messages and messages not starting with trigger prefix
				const messages = result.messages
					.filter((msg: any): msg is SlackMessage & { text: string; user: string; ts: string } => {
						const hasText = typeof msg.text === "string";
						const hasUser = typeof msg.user === "string";
						const hasTs = typeof msg.ts === "string";
						const notBotById = !msg.bot_id;
						const notBotByUser = BOT_USER_ID ? msg.user !== BOT_USER_ID : true;
						const startsWithTrigger = msg.text?.trim().startsWith(TRIGGER_PREFIX);

						const passes =
							hasText && hasUser && hasTs && notBotById && notBotByUser && startsWithTrigger;

						if (!passes) {
							console.log(`[${requestId}] Message ${msg.ts} filtered out:`);
							console.log(`[${requestId}]   - hasText: ${hasText}`);
							console.log(`[${requestId}]   - hasUser: ${hasUser}`);
							console.log(`[${requestId}]   - hasTs: ${hasTs}`);
							console.log(`[${requestId}]   - notBotById: ${notBotById}`);
							console.log(`[${requestId}]   - notBotByUser: ${notBotByUser}`);
							console.log(`[${requestId}]   - startsWithTrigger: ${startsWithTrigger}`);
						}

						return passes;
					})
					.map((msg: any) => ({
						ts: msg.ts,
						text: msg.text,
						user: msg.user,
						thread_ts: msg.thread_ts,
					}));

				console.log(`[${requestId}] Filtered to ${messages.length} relevant messages (with "${TRIGGER_PREFIX}" prefix)`);

				// Add attributes for result metrics
				setAttributes({
					"slack.filtered_count": messages.length,
				});

				return messages;
			} catch (error) {
				console.error(`[${requestId}] Exception while fetching messages:`, error);
				console.error(`[${requestId}] Error type: ${error instanceof Error ? error.constructor.name : typeof error}`);
				console.error(`[${requestId}] Error message: ${error instanceof Error ? error.message : String(error)}`);
				if (error instanceof Error && error.stack) {
					console.error(`[${requestId}] Stack trace:`, error.stack);
				}

				// Add error context to span
				setAttributes({
					"error.type": error instanceof Error ? error.constructor.name : typeof error,
					"error.message": error instanceof Error ? error.message : String(error),
					"error.stack": error instanceof Error ? error.stack : undefined,
				});

				return [];
			}
		},
	);
}

// ============================================================================
// Notion Search
// ============================================================================

async function searchNotion(
	query: string,
	notionClient: any,
): Promise<NotionSearchResult[]> {
	return withSpan(
		"search_notion",
		{
			"notion.query": query,
		},
		async () => {
			const requestId = randomUUID().slice(0, 8);
			console.log(`[${requestId}] Searching Notion for: "${query}"`);

			try {
				const searchResponse = await notionClient.search({
					query: query,
					filter: { property: "object", value: "page" },
					page_size: 5, // Limit to top 5 results
				});

				// Add event for search API response
				addEvent("notion_search_response", {
					"notion.results_count": searchResponse.results.length,
				});

				const results: NotionSearchResult[] = [];

				for (const page of searchResponse.results) {
					if (page.object !== "page") continue;

					// Extract title
					let title = "Untitled";
					if (page.properties) {
						const titleProp = Object.values(page.properties as Record<string, any>).find(
							(prop: any) => prop.type === "title",
						);
						if (titleProp && Array.isArray((titleProp as any).title) && (titleProp as any).title.length > 0) {
							title = (titleProp as any).title.map((t: any) => t.plain_text).join("");
						}
					}

					// Extract snippet from page content - wrapped in its own span
					let snippet = "";
					try {
						await withSpan(
							"fetch_notion_blocks",
							{
								"notion.page_id": page.id,
								"notion.page_title": title,
							},
							async () => {
								const blocks = await notionClient.blocks.children.list({
									block_id: page.id,
									page_size: 100, // Fetch more blocks (was 3, now 100)
								});

								const textBlocks = blocks.results
									.filter((block: any) =>
										["paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "callout"].includes(
											block.type,
										),
									)
									.slice(0, 30); // Take first 30 text blocks (was 2, now 30)

								snippet = textBlocks
									.map((block: any) => {
										const blockType = block.type;
										const richText = block[blockType]?.rich_text || [];
										return richText.map((t: any) => t.plain_text).join("");
									})
									.join(" ")
									.slice(0, 3000); // Limit snippet to 3000 chars per page (was 200, now 3000)

								if (snippet.length === 3000) snippet += "...";

								// Add attributes for block fetch metrics
								setAttributes({
									"notion.blocks_count": blocks.results.length,
									"notion.snippet_length": snippet.length,
								});
							},
						);
					} catch (error) {
						console.error(`[${requestId}] Error fetching block content for ${page.id}:`, error);
					}

					results.push({
						title,
						snippet: snippet || "(No preview available)",
						url: page.url,
					});
				}

				console.log(`[${requestId}] Found ${results.length} Notion pages`);

				// Log all retrieved content in detail
				console.log(`[${requestId}] ========== RETRIEVED CONTENT FROM NOTION ==========`);
				results.forEach((result, idx) => {
					console.log(`[${requestId}] --- Document ${idx + 1} of ${results.length} ---`);
					console.log(`[${requestId}] Title: "${result.title}"`);
					console.log(`[${requestId}] URL: ${result.url}`);
					console.log(`[${requestId}] Snippet length: ${result.snippet.length} characters`);
					console.log(`[${requestId}] Snippet content:`);
					console.log(`[${requestId}] "${result.snippet}"`);
					console.log(`[${requestId}] ---`);
				});
				console.log(`[${requestId}] ===================================================`);

				// Add attributes for total results
				setAttributes({
					"notion.total_results": results.length,
				});

				return results;
			} catch (error) {
				console.error(`[${requestId}] Error searching Notion:`, error);

				// Add error context to span
				setAttributes({
					"error.type": error instanceof Error ? error.constructor.name : typeof error,
					"error.message": error instanceof Error ? error.message : String(error),
					"error.stack": error instanceof Error ? error.stack : undefined,
				});

				return [];
			}
		},
	);
}

// ============================================================================
// Answer Generation (RAG with Claude)
// ============================================================================

async function generateAnswer(
	query: string,
	results: NotionSearchResult[],
): Promise<string> {
	return withSpan(
		"generate_answer",
		{
			"rag.query": query,
			"rag.notion_results_count": results.length,
		},
		async () => {
			const requestId = randomUUID().slice(0, 8);
			console.log(`[${requestId}] Generating answer for query: "${query}"`);

			// Remove the trigger prefix from the query for processing
			const escapedPrefix = TRIGGER_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			const cleanQuery = query.replace(new RegExp(`^${escapedPrefix}\\s*`), "").trim();

			console.log(`[${requestId}] Clean query: "${cleanQuery}"`);

			if (results.length === 0) {
				console.log(`[${requestId}] No Notion results found`);
				return `I couldn't find any Notion docs related to "${cleanQuery}". Could you rephrase your question or be more specific?`;
			}

			// Check if Anthropic API key is available
			if (!ANTHROPIC_API_KEY) {
				console.log(`[${requestId}] ANTHROPIC_API_KEY not set, falling back to simple concatenation`);

				// Add attributes for fallback
				setAttributes({
					"answer.has_fallback": true,
				});

				// Fallback to simple answer if no API key
				const snippets = results
					.slice(0, 3)
					.map((r) => r.snippet)
					.join(" ");
				return `Based on the Notion docs, here's what I found about "${cleanQuery}":\n\n${snippets}\n\nFor more details, check out **${results[0].title}**.`;
			}

			try {
				console.log(`[${requestId}] Using Claude for RAG with ${results.length} source documents`);

				// Build context from Notion search results
				const context = results
					.map((result, idx) => {
						return `[Source ${idx + 1}: ${result.title}]\n${result.snippet}\n`;
					})
					.join("\n");

				console.log(`[${requestId}] Context length: ${context.length} chars`);

				// Log the full context being sent to Claude
				console.log(`[${requestId}] ========== CONTEXT FOR CLAUDE (RAG) ==========`);
				console.log(`[${requestId}] ${context}`);
				console.log(`[${requestId}] ==============================================`);

				// Create RAG prompt for Claude
				const prompt = `You are a helpful Q&A assistant that answers questions based on provided documentation.

Here are the relevant documents from the Notion workspace:

${context}

Question: ${cleanQuery}

Instructions:
- Answer the question using ONLY the information provided in the documents above
- Be concise and direct (2-4 sentences)
- If the documents don't contain enough information to answer the question, say so honestly
- Do not make up information or use knowledge outside the provided documents
- Use a friendly, professional tone

Answer:`;

				// Log the complete prompt sent to Claude
				console.log(`[${requestId}] ========== FULL PROMPT TO CLAUDE ==========`);
				console.log(`[${requestId}] Prompt length: ${prompt.length} characters`);
				console.log(`[${requestId}] ${prompt}`);
				console.log(`[${requestId}] ==========================================`);

				// Add event before Claude call
				addEvent("build_rag_context", {
					"rag.context_length": context.length,
					"rag.prompt_length": prompt.length,
				});

				console.log(`[${requestId}] Calling Claude API...`);

				const anthropic = new Anthropic({
					apiKey: ANTHROPIC_API_KEY,
				});

				const message = await anthropic.messages.create({
					model: "claude-3-haiku-20240307", // Claude 3 Haiku - fast, available on all tiers
					max_tokens: 500,
					messages: [
						{
							role: "user",
							content: prompt,
						},
					],
				});

				console.log(`[${requestId}] Claude API response received`);
				console.log(`[${requestId}] Stop reason: ${message.stop_reason}`);
				console.log(`[${requestId}] Usage: ${JSON.stringify(message.usage)}`);

				// Extract answer from Claude's response
				const answer =
					message.content[0].type === "text" ? message.content[0].text : "Unable to generate answer.";

				console.log(`[${requestId}] Generated answer (${answer.length} chars)`);

				// Add event after Claude call with token metrics
				addEvent("claude_api_response", {
					"claude.model": "claude-3-haiku-20240307",
					"claude.stop_reason": message.stop_reason,
					"claude.input_tokens": message.usage.input_tokens,
					"claude.output_tokens": message.usage.output_tokens,
					"claude.answer_length": answer.length,
				});

				setAttributes({
					"answer.has_fallback": false,
				});

				return answer;
			} catch (error) {
				console.error(`[${requestId}] Error calling Claude API:`, error);
				console.error(`[${requestId}] Error type: ${error instanceof Error ? error.constructor.name : typeof error}`);
				console.error(`[${requestId}] Error message: ${error instanceof Error ? error.message : String(error)}`);

				// Add error context to span
				setAttributes({
					"error.type": error instanceof Error ? error.constructor.name : typeof error,
					"error.message": error instanceof Error ? error.message : String(error),
					"error.stack": error instanceof Error ? error.stack : undefined,
					"answer.has_fallback": true,
				});

				// Fallback to simple answer on error
				const snippets = results
					.slice(0, 3)
					.map((r) => r.snippet)
					.join(" ");
				return `Based on the Notion docs:\n\n${snippets}\n\n(Note: AI-powered answer generation is temporarily unavailable)`;
			}
		},
	);
}

// ============================================================================
// Slack Reply
// ============================================================================

async function postSlackReply(
	channelId: string,
	messageTs: string,
	threadTs: string | undefined,
	answer: string,
	sources: NotionSearchResult[],
): Promise<void> {
	return withSpan(
		"post_slack_reply",
		{
			"slack.channel_id": channelId,
			"slack.message_ts": messageTs,
			"slack.sources_count": sources.length,
		},
		async () => {
			const slack = getSlackClient();
			const requestId = randomUUID().slice(0, 8);

			console.log(`[${requestId}] Posting Slack reply:`);
			console.log(`[${requestId}]   - Channel: ${channelId}`);
			console.log(`[${requestId}]   - Message ts: ${messageTs}`);
			console.log(`[${requestId}]   - Thread ts: ${threadTs || "(will create thread)"}`);
			console.log(`[${requestId}]   - Sources count: ${sources.length}`);

			// Format sources
			let message = answer;

			if (sources.length > 0) {
				message += "\n\n*Sources:*\n";
				sources.forEach((source) => {
					message += `• <${source.url}|${source.title}>\n`;
				});
			}

			console.log(`[${requestId}] Full message (${message.length} chars):`);
			console.log(`[${requestId}] "${message.substring(0, 200)}${message.length > 200 ? "..." : ""}"`);

			try {
				console.log(`[${requestId}] Calling Slack API chat.postMessage...`);
				const response = await slack.chat.postMessage({
					channel: channelId,
					text: message,
					thread_ts: threadTs || messageTs, // Reply in thread
				});

				console.log(`[${requestId}] Slack API response:`);
				console.log(`[${requestId}]   - ok: ${response.ok}`);
				console.log(`[${requestId}]   - ts: ${response.ts}`);
				console.log(`[${requestId}]   - channel: ${response.channel}`);

				// Add event for Slack post response
				addEvent("slack_post_response", {
					"slack.ok": response.ok,
					"slack.reply_ts": response.ts,
				});

				if (!response.ok) {
					console.error(`[${requestId}] Slack API error: ${response.error}`);
					throw new Error(`Slack API error: ${response.error}`);
				}

				console.log(`[${requestId}] Successfully posted reply to Slack`);
			} catch (error) {
				console.error(`[${requestId}] Exception posting reply:`, error);
				console.error(`[${requestId}] Error type: ${error instanceof Error ? error.constructor.name : typeof error}`);
				console.error(`[${requestId}] Error message: ${error instanceof Error ? error.message : String(error)}`);

				// Add error context to span
				setAttributes({
					"error.type": error instanceof Error ? error.constructor.name : typeof error,
					"error.message": error instanceof Error ? error.message : String(error),
					"error.stack": error instanceof Error ? error.stack : undefined,
				});

				throw error;
			}
		},
	);
}

// ============================================================================
// Message Processing
// ============================================================================

async function processMessage(
	message: SlackMessage,
	notionClient: any,
): Promise<void> {
	return withSpan(
		"process_message",
		{
			"message.ts": message.ts,
			"message.user": message.user,
			"message.text": message.text,
		},
		async () => {
			const requestId = randomUUID().slice(0, 8);
			console.log(`[${requestId}] ===== Processing Message =====`);
			console.log(`[${requestId}] Message timestamp: ${message.ts}`);
			console.log(`[${requestId}] Message user: ${message.user}`);
			console.log(`[${requestId}] Message text: "${message.text}"`);
			console.log(`[${requestId}] Thread ts: ${message.thread_ts || "(not in thread)"}`);

			if (!CHANNEL_ID) {
				console.error(`[${requestId}] ERROR: CHANNEL_ID not set`);
				throw new Error("CHANNEL_ID environment variable is required");
			}

			try {
				// Search Notion for relevant docs
				console.log(`[${requestId}] Step 1: Searching Notion...`);
				const results = await searchNotion(message.text, notionClient);
				console.log(`[${requestId}] Notion search returned ${results.length} results`);

				// Generate answer with Claude (RAG)
				console.log(`[${requestId}] Step 2: Generating answer with Claude...`);
				const answer = await generateAnswer(message.text, results);
				console.log(`[${requestId}] Generated answer (${answer.length} chars): "${answer.substring(0, 100)}..."`);

				// Post reply to Slack
				console.log(`[${requestId}] Step 3: Posting reply to Slack...`);
				await postSlackReply(CHANNEL_ID, message.ts, message.thread_ts, answer, results);
				console.log(`[${requestId}] Successfully posted reply to Slack`);

				console.log(`[${requestId}] ===== Message Processed Successfully =====`);

				// Mark message as successfully processed
				setAttributes({
					"message.processed": true,
				});
			} catch (error) {
				console.error(`[${requestId}] ===== Error Processing Message =====`);
				console.error(`[${requestId}] Error:`, error);
				console.error(`[${requestId}] Error type: ${error instanceof Error ? error.constructor.name : typeof error}`);
				console.error(`[${requestId}] Error message: ${error instanceof Error ? error.message : String(error)}`);

				// Add error context to span
				setAttributes({
					"error.type": error instanceof Error ? error.constructor.name : typeof error,
					"error.message": error instanceof Error ? error.message : String(error),
					"error.stack": error instanceof Error ? error.stack : undefined,
					"message.processed": false,
				});

				// Try to post an error message to Slack
				try {
					console.log(`[${requestId}] Attempting to post error message to Slack...`);
					const slack = getSlackClient();
					await slack.chat.postMessage({
						channel: CHANNEL_ID,
						text: "Sorry, I encountered an error while processing your question. Please try again later.",
						thread_ts: message.thread_ts || message.ts,
					});
					console.log(`[${requestId}] Error message posted to Slack`);
				} catch (replyError) {
					console.error(`[${requestId}] Failed to post error message to Slack:`, replyError);
				}

				// Re-throw the error so it's captured in the span
				throw error;
			}
		},
	);
}

// ============================================================================
// Slack Q&A Bot Sync
// ============================================================================

worker.sync("slackQABot", {
	primaryKeyProperty: "Message ID",
	mode: "incremental",
	// schedule: "1m", // Disabled - run manually only to avoid rate limits

	schema: {
		defaultName: "Slack Q&A Bot - Processed Messages",
		properties: {
			"Message ID": Schema.richText(),
			"Processed At": Schema.date(),
			"Message Text": Schema.richText(),
		},
	},

	execute: async (state: SyncState | undefined, { notion }: { notion: any }) => {
		const tracer = getTracer();

		return tracer.startActiveSpan("qa_bot_sync", async (span) => {
			try {
				const requestId = randomUUID().slice(0, 8);
				const now = Date.now();

				span.setAttribute("sync.request_id", requestId);
				span.setAttribute("sync.start_time", now);

				console.log(`[${requestId}] === Slack Q&A Bot Sync Started ===`);
				console.log(`[${requestId}] Current time: ${new Date(now).toISOString()}`);

		// Validate configuration with detailed logging
		console.log(`[${requestId}] Checking environment variables...`);
		console.log(`[${requestId}] SLACK_BOT_TOKEN exists: ${!!SLACK_BOT_TOKEN}`);
		console.log(`[${requestId}] SLACK_BOT_TOKEN value: ${SLACK_BOT_TOKEN ? SLACK_BOT_TOKEN.substring(0, 15) + "..." : "NOT SET"}`);
		console.log(`[${requestId}] CHANNEL_ID: ${CHANNEL_ID || "NOT SET"}`);
		console.log(`[${requestId}] BOT_USER_ID: ${BOT_USER_ID || "NOT SET"}`);
		console.log(`[${requestId}] ANTHROPIC_API_KEY exists: ${!!ANTHROPIC_API_KEY}`);
		console.log(`[${requestId}] ANTHROPIC_API_KEY value: ${ANTHROPIC_API_KEY ? ANTHROPIC_API_KEY.substring(0, 15) + "..." : "NOT SET"}`);
		console.log(`[${requestId}] RAG mode: ${ANTHROPIC_API_KEY ? "ENABLED (using Claude)" : "DISABLED (simple concatenation)"}`);

		if (!SLACK_BOT_TOKEN) {
			console.error(`[${requestId}] ERROR: SLACK_BOT_TOKEN not configured`);
			return { changes: [], hasMore: false };
		}

		if (!CHANNEL_ID) {
			console.error(`[${requestId}] ERROR: CHANNEL_ID not configured`);
			return { changes: [], hasMore: false };
		}

		// Initialize state with detailed logging
		const processedMessages = state?.processedMessages || [];
		const lastCheckTime = state?.lastCheckTime || now - 5 * 60 * 1000; // Default: 5 minutes ago

		console.log(`[${requestId}] State info:`);
		console.log(`[${requestId}]   - Previously processed messages: ${processedMessages.length}`);
		console.log(`[${requestId}]   - Last check time: ${new Date(lastCheckTime).toISOString()}`);
		console.log(`[${requestId}]   - Time range: ${(now - lastCheckTime) / 1000}s ago to now`);

		const processedMessageIds = new Set(processedMessages.map((m: ProcessedMessage) => m.ts));

		// Fetch recent messages
		console.log(`[${requestId}] Fetching messages from Slack...`);
		let messages: SlackMessage[] = [];
		try {
			messages = await fetchRecentSlackMessages(CHANNEL_ID, lastCheckTime);
			console.log(`[${requestId}] Successfully fetched ${messages.length} messages from Slack`);
		} catch (error) {
			console.error(`[${requestId}] ERROR fetching messages from Slack:`, error);
			console.error(`[${requestId}] Error details:`, JSON.stringify(error, null, 2));
			return {
				changes: [],
				hasMore: false,
				nextState: {
					processedMessages: processedMessages.slice(0, 1000),
					lastCheckTime: now,
				},
			};
		}

		// Filter out already processed messages
		const newMessages = messages.filter((msg) => !processedMessageIds.has(msg.ts));

		console.log(`[${requestId}] Message filtering:`);
		console.log(`[${requestId}]   - Total messages fetched: ${messages.length}`);
		console.log(`[${requestId}]   - Already processed: ${messages.length - newMessages.length}`);
		console.log(`[${requestId}]   - New messages to process: ${newMessages.length}`);

		if (newMessages.length > 0) {
			console.log(`[${requestId}] New messages details:`);
			newMessages.forEach((msg, idx) => {
				console.log(`[${requestId}]   ${idx + 1}. ts=${msg.ts}, user=${msg.user}, text="${msg.text.substring(0, 50)}..."`);
			});
		}

		// Process each new message
		for (const message of newMessages) {
			console.log(`[${requestId}] Processing message ${message.ts}...`);
			try {
				await processMessage(message, notion);
				console.log(`[${requestId}] Successfully processed message ${message.ts}`);
			} catch (error) {
				console.error(`[${requestId}] ERROR processing message ${message.ts}:`, error);
				console.error(`[${requestId}] Error details:`, JSON.stringify(error, null, 2));
			}

			// Track processed message
			processedMessages.push({
				ts: message.ts,
				processedAt: now,
			});
		}

				// Clean up old processed messages (keep last 1000)
				const recentProcessedMessages = processedMessages
					.sort((a: ProcessedMessage, b: ProcessedMessage) => b.processedAt - a.processedAt)
					.slice(0, 1000);

				console.log(`[${requestId}] Sync summary:`);
				console.log(`[${requestId}]   - Messages processed this run: ${newMessages.length}`);
				console.log(`[${requestId}]   - Total tracked messages: ${recentProcessedMessages.length}`);
				console.log(`[${requestId}] === Slack Q&A Bot Sync Completed ===`);

				// Add metrics to span
				span.setAttribute("sync.messages_fetched", messages.length);
				span.setAttribute("sync.messages_new", newMessages.length);
				span.setAttribute("sync.messages_processed", newMessages.length);

				span.setStatus({ code: SpanStatusCode.OK });
				span.end();

				// Flush traces before worker exits
				await flushTraces();

				return {
					changes: [],
					hasMore: false,
					nextState: {
						processedMessages: recentProcessedMessages,
						lastCheckTime: now,
					},
				};
			} catch (error) {
				span.recordException(error as Error);
				span.setStatus({ code: SpanStatusCode.ERROR });
				span.end();

				// Flush traces even on error
				await flushTraces();

				throw error;
			}
		});
	},
});
