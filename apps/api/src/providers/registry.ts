import type { Config } from "../config.js";
import type { ChatProvider, ProviderName } from "../agent/types.js";
import { AnthropicProvider } from "./anthropic.provider.js";
import { MockProvider } from "./mock.provider.js";
import { OpenAIProvider } from "./openai.provider.js";
import { hasPrice } from "./pricing.js";

export class ProviderRegistry {
  private readonly providers = new Map<ProviderName, ChatProvider>();
  readonly defaultName: ProviderName;

  constructor(config: Config) {
    this.providers.set("mock", new MockProvider());
    if (config.ANTHROPIC_API_KEY) {
      this.providers.set("anthropic", new AnthropicProvider(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL, config.ANTHROPIC_EFFORT));
    }
    if (config.OPENAI_API_KEY) this.providers.set("openai", new OpenAIProvider(config.OPENAI_API_KEY, config.OPENAI_MODEL));

    const wanted: ProviderName =
      config.PROVIDER !== "auto"
        ? config.PROVIDER
        : this.providers.has("anthropic")
          ? "anthropic"
          : this.providers.has("openai")
            ? "openai"
            : "mock";
    if (!this.providers.has(wanted)) throw new Error(`PROVIDER=${wanted} but its API key is not set`);
    this.defaultName = wanted;

    for (const p of this.providers.values()) {
      if (p.name !== "mock" && !hasPrice(p.model)) {
        console.warn(`[pricing] No price for ${p.model}: cost limits can't be enforced for it. Add it to pricing.ts.`);
      }
    }
  }

  get(name?: ProviderName): ChatProvider {
    const provider = this.providers.get(name ?? this.defaultName);
    if (!provider) throw new Error(`Provider ${name} is not configured`);
    return provider;
  }

  available(): { name: ProviderName; model: string }[] {
    return [...this.providers.values()].map((p) => ({ name: p.name, model: p.model }));
  }
}
