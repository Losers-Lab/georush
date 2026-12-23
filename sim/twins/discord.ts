/**
 * In-memory behavioral Digital Twin for the Discord Embedded App SDK & OAuth API.
 * Supports fault injection: cancelled auth, expired code, network timeout,
 * invalid instance (404), and participant desync.
 */

export type DiscordAuthFault =
  | "ok"
  | "cancelled-auth"
  | "expired-code"
  | "network-timeout"
  | "participant-desync";

export type DiscordParticipant = {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
};

export class DiscordSdkTwin {
  readonly instanceId: string;
  readonly guildId: string | null;
  fault: DiscordAuthFault;
  private participants: DiscordParticipant[];
  private readonly listeners = new Set<(participants: DiscordParticipant[]) => void>();

  constructor(opts?: {
    instanceId?: string;
    guildId?: string | null;
    fault?: DiscordAuthFault;
    participants?: DiscordParticipant[];
  }) {
    this.instanceId = opts?.instanceId ?? "inst-valid-123";
    this.guildId = opts?.guildId ?? "guild-1";
    this.fault = opts?.fault ?? "ok";
    this.participants = opts?.participants ?? [
      { id: "disc-u1", username: "alice", global_name: "Alice", avatar: "abc123" },
    ];
  }

  async ready(): Promise<void> {
    if (this.fault === "network-timeout") {
      throw new Error("sdk bridge timeout");
    }
  }

  commands = {
    authorize: async (_params: {
      client_id: string;
      response_type: "code";
      scope: string[];
      prompt?: string;
    }): Promise<{ code: string }> => {
      if (this.fault === "cancelled-auth") {
        throw Object.assign(new Error("User cancelled authorization"), { code: 4001 });
      }
      if (this.fault === "network-timeout") {
        throw new Error("authorize network timeout");
      }
      if (this.fault === "expired-code") {
        return { code: "expired-code-000" };
      }
      return { code: "valid-code-999" };
    },

    authenticate: async (params: { access_token: string }): Promise<{ user: DiscordParticipant }> => {
      if (params.access_token !== "twin-access-token") {
        throw Object.assign(new Error("Invalid access token"), { code: 4002 });
      }
      return { user: this.participants[0]! };
    },

    getInstanceConnectedParticipants: async (): Promise<{ participants: DiscordParticipant[] }> => {
      if (this.fault === "participant-desync") {
        // Stale/partial participant snapshot simulating Discord voice-state lag.
        return { participants: this.participants.slice(0, Math.max(0, this.participants.length - 1)) };
      }
      return { participants: [...this.participants] };
    },

    openExternalLink: async (_params: { url: string }): Promise<void> => {
      return;
    },
  };

  subscribeParticipants(fn: (participants: DiscordParticipant[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  updateParticipants(next: DiscordParticipant[]): void {
    this.participants = [...next];
    if (this.fault !== "participant-desync") {
      for (const fn of this.listeners) {
        fn([...this.participants]);
      }
    }
  }
}

export type DiscordApiFault = "ok" | "expired-code" | "network-timeout" | "instance-404";

/**
 * Creates a deterministic fetch replacement mocking Discord's OAuth token,
 * activity-instance verification, and guild member endpoints.
 */
export function createDiscordApiFetch(config: {
  validInstances?: ReadonlySet<string>;
  oauthFault?: DiscordApiFault;
  instanceFault?: DiscordApiFault;
  guildNick?: string;
}): typeof fetch {
  const validInstances = config.validInstances ?? new Set(["inst-valid-123"]);

  return (async (input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    if (url === "https://discord.com/api/oauth2/token") {
      if (config.oauthFault === "network-timeout") {
        throw new Error("Discord OAuth unreachable");
      }
      if (config.oauthFault === "expired-code") {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return Response.json({ access_token: "twin-access-token" }, { status: 200 });
    }

    if (url.includes("/activity-instances/")) {
      if (config.instanceFault === "network-timeout") {
        throw new Error("Discord API unreachable");
      }
      if (config.instanceFault === "instance-404") {
        return new Response("Not Found", { status: 404 });
      }
      const instanceId = decodeURIComponent(url.split("/activity-instances/")[1] ?? "");
      if (validInstances.has(instanceId)) {
        return Response.json({ instance_id: instanceId }, { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    }

    if (url.includes("/users/@me/guilds/") && url.endsWith("/member")) {
      return Response.json({ nick: config.guildNick ?? "GuildNick", avatar: null }, { status: 200 });
    }

    return new Response("Unhandled twin fetch URL: " + url, { status: 500 });
  }) as typeof fetch;
}
