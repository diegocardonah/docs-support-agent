import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { ProviderRegistry } from "../src/providers/registry.js";

describe("config and providers", () => {
  it("treats empty env values as unset and falls back to the mock provider", () => {
    const config = loadConfig({ ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "" });
    expect(config.ANTHROPIC_MODEL).toBe("claude-opus-5-5");
    expect(new ProviderRegistry(config).defaultName).toBe("mock");
  });

  it("prefers Anthropic when its key is set", () => {
    const registry = new ProviderRegistry(loadConfig({ ANTHROPIC_API_KEY: "sk-test", OPENAI_API_KEY: "sk-test" }));
    expect(registry.defaultName).toBe("anthropic");
    expect(registry.available().map((p) => p.name).sort()).toEqual(["anthropic", "mock", "openai"]);
  });

  it("fails fast when the chosen provider has no key", () => {
    expect(() => new ProviderRegistry(loadConfig({ PROVIDER: "openai" }))).toThrow(/API key/);
  });
});
