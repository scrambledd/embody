// The only place that talks to an AI provider. Both providers do the same job:
// take instructions, a prompt and a Zod schema, and return an object matching the schema.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';

const MAX_TOKENS = 8000; // includes the model's own thinking
const TIMEOUT_MS = 60_000;

/** An error whose message is safe to show: never contains a key or entry text. */
export class AiError extends Error {}

const providers = {
  anthropic: {
    keyName: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-haiku-5-5',
    ApiError: Anthropic.APIError,
    ConnectionError: Anthropic.APIConnectionError,
    connect(apiKey, model) {
      const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS });
      return async ({ instructions, prompt, schema }) => {
        const response = await client.messages.parse({
          model,
          max_tokens: MAX_TOKENS,
          system: instructions,
          messages: [{ role: 'user', content: prompt }],
          output_config: { format: zodOutputFormat(schema) },
        });
        if (response.stop_reason === 'refusal') throw new AiError('The AI declined to read this entry.');
        return response.parsed_output;
      };
    },
  },
  openai: {
    keyName: 'OPENAI_API_KEY',
    defaultModel: 'gpt-6-luna',
    ApiError: OpenAI.APIError,
    ConnectionError: OpenAI.APIConnectionError,
    connect(apiKey, model) {
      const client = new OpenAI({ apiKey, timeout: TIMEOUT_MS });
      return async ({ instructions, prompt, schema }) => {
        const response = await client.responses.parse({
          model,
          max_output_tokens: MAX_TOKENS,
          store: false, // don't keep journal entries in OpenAI's response history
          instructions,
          input: prompt,
          text: { format: zodTextFormat(schema, 'result') },
        });
        const parts = response.output.flatMap((item) => (item.type === 'message' ? item.content : []));
        if (parts.some((part) => part.type === 'refusal')) throw new AiError('The AI declined to read this entry.');
        return response.output_parsed;
      };
    },
  },
};

/** Returns an `ask({ instructions, prompt, schema })` function for the provider chosen in .env. */
export function createAi(env = process.env) {
  const name = env.AI_PROVIDER?.trim() || 'anthropic';
  if (!Object.hasOwn(providers, name)) throw new AiError('AI_PROVIDER must be "anthropic" or "openai".');
  const provider = providers[name];
  const apiKey = env[provider.keyName]?.trim();
  if (!apiKey) throw new AiError(`${provider.keyName} is missing. Add it to the .env file.`);
  const ask = provider.connect(apiKey, env.AI_MODEL?.trim() || provider.defaultModel);

  return async (request) => {
    let result;
    try {
      result = await ask(request);
    } catch (err) {
      throw toSafeError(err, provider);
    }
    if (!result) throw new AiError('The AI returned an incomplete answer. Try again.');
    return result;
  };
}

// Provider messages can quote part of the key or the request, so they are never passed on.
function toSafeError(err, { keyName, ApiError, ConnectionError }) {
  if (err instanceof AiError) return err;
  if (err instanceof ConnectionError) return new AiError('Could not reach the AI provider.');
  if (err instanceof ApiError && err.status) {
    const hints = {
      401: `The key in ${keyName} was not accepted.`,
      403: `The key in ${keyName} is not allowed to do this.`,
      404: 'The model was not found. Check AI_MODEL.',
      429: 'Rate limit or spending limit reached.',
    };
    return new AiError(hints[err.status] ?? `The AI provider returned an error (HTTP ${err.status}). Check your account's credits and AI_MODEL.`);
  }
  return new AiError('The AI returned an unreadable answer. Try again.');
}
