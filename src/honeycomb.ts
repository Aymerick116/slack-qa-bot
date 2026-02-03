import { trace, context, SpanStatusCode } from "@opentelemetry/api";
import { HoneycombSDK } from "@honeycombio/opentelemetry-node";

const HONEYCOMB_API_KEY = process.env.HONEYCOMB_API_KEY;
const HONEYCOMB_DATASET = process.env.HONEYCOMB_DATASET || "test";
const SERVICE_NAME = "slack-qa-bot";

// Initialize Honeycomb SDK
let sdk: HoneycombSDK | null = null;

export function initializeHoneycomb() {
	if (!HONEYCOMB_API_KEY) {
		console.warn("[Honeycomb] API key not set, tracing disabled");
		return;
	}

	sdk = new HoneycombSDK({
		apiKey: HONEYCOMB_API_KEY,
		serviceName: SERVICE_NAME,
		dataset: HONEYCOMB_DATASET,
	});

	sdk.start();
	console.log(`[Honeycomb] Tracing initialized - sending to dataset: ${HONEYCOMB_DATASET}`);
}

export async function shutdownHoneycomb() {
	if (sdk) {
		await sdk.shutdown();
	}
}

export async function flushTraces() {
	// Force flush any pending traces
	if (sdk) {
		try {
			await sdk.shutdown();
			console.log("[Honeycomb] Traces flushed successfully");
		} catch (error) {
			console.error("[Honeycomb] Error flushing traces:", error);
		}
	}
}

// Helper: Get tracer
export function getTracer() {
	return trace.getTracer(SERVICE_NAME);
}

// Helper: Create span with auto error handling
export async function withSpan<T>(
	name: string,
	attributes: Record<string, any>,
	fn: () => Promise<T>,
): Promise<T> {
	const tracer = getTracer();

	return tracer.startActiveSpan(name, async (span) => {
		try {
			// Add custom attributes
			Object.entries(attributes).forEach(([key, value]) => {
				span.setAttribute(key, value);
			});

			const result = await fn();
			span.setStatus({ code: SpanStatusCode.OK });
			return result;
		} catch (error) {
			span.setStatus({
				code: SpanStatusCode.ERROR,
				message: error instanceof Error ? error.message : String(error),
			});
			span.recordException(error as Error);
			throw error;
		} finally {
			span.end();
		}
	});
}

// Helper: Add event to current span
export function addEvent(name: string, attributes?: Record<string, any>) {
	const span = trace.getActiveSpan();
	if (span) {
		span.addEvent(name, attributes);
	}
}

// Helper: Set attributes on current span
export function setAttributes(attributes: Record<string, any>) {
	const span = trace.getActiveSpan();
	if (span) {
		Object.entries(attributes).forEach(([key, value]) => {
			span.setAttribute(key, value);
		});
	}
}
