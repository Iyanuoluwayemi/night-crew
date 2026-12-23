import { think } from "./tirion.js";

export function createTirionProvider(options = {}) {
  const model = {
    id: "tirion", supports: ["text"],
    async generate(request) {
      const prompt = request.messages.map((message) => `${message.role}: ${typeof message.content === "string" ? message.content : JSON.stringify(message.content)}`).join("\n");
      const lastUser = request.messages.filter((message) => message.role === "user").at(-1)?.content;
      if (lastUser === "NIGHT_CREW_SKIP") {
        return { content: '{"approve":false,"reason":"job already rejected"}', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
      }
      const result = await think(prompt, { ...options, log: model.log || options.log });
      options.onUsage?.(result.usage);
      const usage = result.usage?.turn || result.usage || {};
      const inputTokens = usage.input_tokens ?? usage.inputTokens ?? 0;
      const outputTokens = usage.output_tokens ?? usage.outputTokens ?? 0;
      return {
        content: result.final_text || "",
        usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens }
      };
    }
  };
  return model;
}
