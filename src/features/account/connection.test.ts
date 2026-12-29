import { ConvexReactClient } from "convex/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "../../../convex/_generated/api";
import { isConnectionLost } from "./connection";

const sockets: FakeSocket[] = [];

class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  onopen?: () => void;
  onclose?: (event: { code: number; reason: string }) => void;
  constructor() {
    sockets.push(this);
  }
  send() {}
  close() {
    queueMicrotask(() => this.onclose?.({ code: 1000, reason: "" }));
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
}

describe("isConnectionLost", () => {
  // The real client, so that a change of its wording fails here.
  it("knows the error of an action cut off by a reconnect", async () => {
    const client = new ConvexReactClient("https://example.convex.cloud", {
      webSocketConstructor: FakeSocket as unknown as typeof WebSocket,
      unsavedChangesWarning: false,
      logger: false,
    });
    const outcome = client
      .action(api.auth.signIn, { provider: "password" })
      .catch((error: unknown) => error);
    sockets[0]?.open();
    sockets[0]?.onclose?.({ code: 1006, reason: "" });
    await vi.waitFor(() => expect(sockets).toHaveLength(2), {
      timeout: 15_000,
    });
    sockets[1]?.open();

    expect(isConnectionLost(await outcome)).toBe(true);
    await client.close();
  }, 20_000);

  it.each([
    new Error("[CONVEX A(auth:signIn)] Server Error"),
    new Error("InvalidSecret"),
    "Connection lost while action was in flight",
    undefined,
  ])("leaves %j to the step", (error) => {
    expect(isConnectionLost(error)).toBe(false);
  });
});
