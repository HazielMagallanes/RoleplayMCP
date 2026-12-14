declare module "@opencode/plugin" {
  export interface ContextHookEvent {
    sessionID?: string;
    agent?: string;
    system?: { type: "text"; text: string }[];
    [key: string]: unknown;
  }

  export interface SessionContext {
    context(input: { sessionID: string }): Promise<unknown>;
    prompt(input: {
      sessionID: string;
      text: string;
      delivery?: "steer" | "queue";
    }): Promise<unknown>;
    hook(
      name: "context",
      callback: (event: ContextHookEvent) => void,
    ): Promise<{ dispose(): void | Promise<void> }>;
  }

  export interface OpenCodeEvent {
    type: string;
    data?: { sessionID?: string };
    [key: string]: unknown;
  }

  export interface PluginContext {
    options?: Record<string, unknown>;
    session: SessionContext;
    event: {
      subscribe(options: { types: string[]; signal?: AbortSignal }): AsyncIterable<OpenCodeEvent>;
    };
    log?: {
      warn?: (message: string, error?: unknown) => void;
    };
  }

  export interface PluginDefinition {
    id: string;
    setup(ctx: PluginContext): Promise<(() => void) | void> | (() => void) | void;
  }

  export const Plugin: {
    define<T>(definition: PluginDefinition): T;
  };
}
