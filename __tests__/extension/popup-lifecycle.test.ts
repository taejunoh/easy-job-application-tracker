import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as vm from "node:vm";
import { pairFromPopup } from "../../scripts/lib/pair-from-popup";

const popupScript = readFileSync(
  join(process.cwd(), "extension/popup.js"),
  "utf8"
);

const TOKEN_A =
  "jt_install_v1.018f9f72-f2e9-7c29-a6fc-001122334491." + "A".repeat(43);
const TOKEN_B =
  "jt_install_v1.018f9f72-f2e9-7c29-a6fc-001122334492." + "B".repeat(43);
const PAIRING_CODE_B =
  "jt_pair_v1.018f9f72-f2e9-7c29-a6fc-001122334488." + "C".repeat(43);

interface MockElement {
  value: string;
  style: Record<string, string>;
  textContent: string;
  innerHTML: string;
  className: string;
  disabled: boolean;
  dataset: Record<string, string>;
  addEventListener: jest.Mock;
  appendChild: jest.Mock;
  focus: jest.Mock;
  setAttribute: jest.Mock;
}

interface PopupApi {
  apiFetch(path: string, init?: RequestInit): Promise<Response>;
  connectServer(): Promise<void>;
  disconnectServer(): Promise<void>;
  initializationPromise?: Promise<void>;
  initializePopup(): Promise<void>;
  restoreConnection(result: Record<string, unknown>): void;
  runKeywordAnalysis(): Promise<void>;
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function successfulPairResponse(): Response {
  return {
    ok: true,
    status: 201,
    json: async () => ({
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      token: TOKEN_B,
      expiresAt: "2026-11-11T12:00:00.000Z",
    }),
  } as Response;
}

function createElement(value = ""): MockElement {
  return {
    value,
    style: { display: "" },
    textContent: "",
    innerHTML: "",
    className: "",
    disabled: false,
    dataset: {},
    addEventListener: jest.fn(),
    appendChild: jest.fn(),
    focus: jest.fn(),
    setAttribute: jest.fn(),
  };
}

function loadLifecyclePopup(options: {
  accessLevel?: "resolve" | "reject" | "defer";
  grantedOrigins?: Set<string>;
  permissionRemoval?: boolean | "reject";
  sessionState?: Record<string, unknown>;
  storageGetGate?: {
    promise: Promise<void>;
    resolve(value: void): void;
    reject(error: unknown): void;
  };
  storageState?: Record<string, unknown>;
} = {}) {
  const elements: Record<string, MockElement> = {};
  const getElement = (id: string) => {
    if (!elements[id]) {
      elements[id] = createElement(
        id === "serverUrl" ? "http://localhost:3000" : ""
      );
    }
    return elements[id];
  };

  const storageState = options.storageState ?? {};
  const sessionState = options.sessionState ?? {};
  const grantedOrigins = options.grantedOrigins ?? new Set<string>();
  const accessGate = deferred<void>();
  const accessLevel = options.accessLevel ?? "resolve";
  const setAccessLevel = jest.fn(() => {
    if (accessLevel === "reject") {
      return Promise.reject(new Error("trusted storage unavailable"));
    }
    if (accessLevel === "defer") return accessGate.promise;
    return Promise.resolve();
  });
  const storage = {
    get: jest.fn(async (keys: string[]) => {
      const snapshot = Object.fromEntries(
        keys.filter((key) => key in storageState).map((key) => [key, storageState[key]])
      );
      if (options.storageGetGate) await options.storageGetGate.promise;
      return snapshot;
    }),
    set: jest.fn(async (values: Record<string, unknown>) => {
      Object.assign(storageState, values);
    }),
    remove: jest.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        delete storageState[key];
      }
    }),
    setAccessLevel,
  };
  const session = {
    get: jest.fn(async (keys: string[]) => Object.fromEntries(
      keys.filter((key) => key in sessionState).map((key) => [key, sessionState[key]])
    )),
    set: jest.fn(async (values: Record<string, unknown>) => {
      Object.assign(sessionState, values);
    }),
    remove: jest.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        delete sessionState[key];
      }
    }),
  };
  const permissions = {
    contains: jest.fn(async ({ origins }: { origins: string[] }) =>
      origins.every((origin) => grantedOrigins.has(origin))
    ),
    request: jest.fn(async ({ origins }: { origins: string[] }) => {
      for (const origin of origins) grantedOrigins.add(origin);
      return true;
    }),
    remove: jest.fn(async ({ origins }: { origins: string[] }) => {
      if (options.permissionRemoval === "reject") {
        throw new Error("permission removal unavailable");
      }
      const removed = options.permissionRemoval ??
        origins.some((origin) => grantedOrigins.has(origin));
      if (removed) {
        for (const origin of origins) grantedOrigins.delete(origin);
      }
      return removed;
    }),
  };
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    status: 201,
    json: async () => ({
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      token: TOKEN_B,
      expiresAt: "2026-11-11T12:00:00.000Z",
    }),
  });
  const query = jest.fn().mockResolvedValue([]);
  const chrome = {
    permissions,
    scripting: { executeScript: jest.fn().mockResolvedValue(undefined) },
    storage: { local: storage, session },
    tabs: {
      create: jest.fn(),
      query,
      sendMessage: jest.fn(),
    },
  };
  const commonJsModule: { exports: Partial<PopupApi> } = { exports: {} };
  const context = vm.createContext({
    chrome,
    document: {
      createElement: jest.fn(() => createElement()),
      getElementById: jest.fn((id: string) => getElement(id)),
    },
    fetch: fetchMock,
    Headers,
    module: commonJsModule,
    AbortController,
    clearTimeout,
    setTimeout,
    URL,
  });

  new vm.Script(popupScript).runInContext(context);

  const api = commonJsModule.exports as PopupApi;
  const initialization = api.initializePopup();
  async function ready() {
    await initialization;
    await Promise.resolve();
    await Promise.resolve();
  }
  function establish(serverUrl: string, accessToken: string) {
    storageState.connection = {
      serverUrl,
      installationId: accessToken.split(".")[1],
      installationToken: accessToken,
      invalidated: false,
    };
    api.restoreConnection({
      connection: storageState.connection,
      serverUrl,
      installationToken: accessToken,
    });
    grantedOrigins.add(permissionFor(serverUrl));
  }
  function enterPair(serverUrl: string, token = PAIRING_CODE_B) {
    getElement("serverUrl").value = serverUrl;
    getElement("accessToken").value = token;
  }

  return {
    accessGate,
    api,
    chrome,
    enterPair,
    establish,
    fetchMock,
    getElement,
    grantedOrigins,
    permissions,
    ready,
    session,
    sessionState,
    storage,
    storageState,
  };
}

function permissionFor(origin: string) {
  const url = new URL(origin);
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return `${url.protocol}//${url.hostname}:${port}/*`;
}

describe("trusted extension storage", () => {
  it("waits for startup before driving pairing when storage is slow", async () => {
    const gate = deferred<void>();
    const harness = loadLifecyclePopup({ storageGetGate: gate });
    const status = harness.getElement("connectionStatus");
    const html = readFileSync(join(process.cwd(), "extension/popup.html"), "utf8");
    const prompt = html.match(/<div id="connectionStatus" class="([^"]+)"[^>]*>([^<]*)</u);
    if (!prompt) throw new Error("Missing connection status in popup");
    [, status.className, status.textContent] = prompt;
    harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    // Complete startup at the first wait, or between input and click if
    // the driver mistakes the initial HTML for an initialized popup.
    async function finishStartup() {
      gate.resolve();
      await harness.ready();
    }
    const popup = {
      async waitForText(selector: string, text: string) {
        const [id, className] = selector.split(".");
        expect(id).toBe("#connectionStatus");
        const matches = () => status.textContent.includes(text) &&
          (!className || status.className.split(" ").includes(className));
        if (!matches()) await finishStartup();
        expect(matches()).toBe(true);
      },
      async fill(selector: string, value: string) {
        harness.getElement(selector.slice(1)).value = value;
      },
      async click(selector: string) {
        expect(selector).toBe("#connectBtn");
        await finishStartup();
        await harness.api.connectServer();
      },
    };

    await pairFromPopup(popup, "https://jobs.example.com", "fictional");
    expect(harness.fetchMock).toHaveBeenCalledTimes(1);
    expect(status.textContent).toContain("not accepted");
  });

  it("treats a fresh installation as ready for pairing, not as legacy", async () => {
    const harness = loadLifecyclePopup();

    await harness.ready();

    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /disconnected.*pairing code/i,
    );
    expect(harness.getElement("connectionStatus").textContent).not.toMatch(
      /legacy/i,
    );
    expect(harness.storage.remove).not.toHaveBeenCalled();
  });

  it("purges a legacy root-token record and requires re-pairing", async () => {
    const storageState = {
      connection: {
        serverUrl: "https://jobs.example.com",
        accessToken: TOKEN_A,
        invalidated: false,
      },
    };
    const harness = loadLifecyclePopup({ storageState });
    harness.grantedOrigins.add(permissionFor("https://jobs.example.com"));

    await harness.ready();

    expect(harness.fetchMock).not.toHaveBeenCalled();
    expect(storageState.connection).toEqual({
      serverUrl: "https://jobs.example.com",
      invalidated: true,
    });
    expect(harness.getElement("connectionStatus").textContent).toMatch(/pair/i);
  });

  it("exchanges a one-time code and persists only the installation credential", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.enterPair("https://jobs.example.com", "jt_pair_v1.selector.secret");
    harness.fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334499",
        token: TOKEN_B,
        expiresAt: "2026-11-11T12:00:00.000Z",
      }),
    });

    await harness.api.connectServer();

    expect(harness.fetchMock).toHaveBeenCalledWith(
      "https://jobs.example.com/api/extension/pair",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ code: "jt_pair_v1.selector.secret" }),
      }),
    );
    expect(harness.storageState.connection).toEqual({
      serverUrl: "https://jobs.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334499",
      installationToken: TOKEN_B,
      invalidated: false,
    });
    expect(JSON.stringify(harness.storageState)).not.toContain(
      "jt_pair_v1.selector.secret",
    );
  });

  it("revokes remotely before purging the local token and host permission", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.storageState.connection = {
      serverUrl: "https://jobs.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334499",
      installationToken: TOKEN_B,
      invalidated: false,
    };
    harness.api.restoreConnection({ connection: harness.storageState.connection });
    harness.grantedOrigins.add(permissionFor("https://jobs.example.com"));
    harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());

    await harness.api.disconnectServer();

    expect(harness.fetchMock).toHaveBeenCalledWith(
      "https://jobs.example.com/api/extension/revoke",
      expect.objectContaining({ method: "POST" }),
    );
    expect(harness.fetchMock.mock.invocationCallOrder[0]).toBeLessThan(
      harness.permissions.remove.mock.invocationCallOrder[0],
    );
    expect(JSON.stringify(harness.storageState)).not.toContain(
      TOKEN_B,
    );
  });

  it("marks an offline revocation unconfirmed without retaining a secret", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.storageState.connection = {
      serverUrl: "https://jobs.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334499",
      installationToken: TOKEN_B,
      invalidated: false,
    };
    harness.api.restoreConnection({ connection: harness.storageState.connection });
    harness.grantedOrigins.add(permissionFor("https://jobs.example.com"));
    harness.fetchMock.mockRejectedValueOnce(new Error("offline"));
    harness.session.remove.mockRejectedValueOnce(
      new Error("session tombstone unavailable")
    );

    await harness.api.disconnectServer();

    expect(harness.storageState.connection).toEqual({
      serverUrl: "https://jobs.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334499",
      invalidated: true,
      remoteRevocationUnconfirmed: true,
    });
    expect(JSON.stringify(harness.storageState)).not.toContain(
      TOKEN_B,
    );
    expect(harness.getElement("connectionStatus").textContent).toContain(
      "018f9f72-f2e9-7c29-a6fc-001122334499",
    );

    await eventHandler(harness.getElement("openTracker"), "click")({
      preventDefault: jest.fn(),
    });
    expect(harness.chrome.tabs.create).toHaveBeenCalledWith({
      url: "https://jobs.example.com/settings#extension-installations",
    });

    const reopened = loadLifecyclePopup({
      sessionState: harness.sessionState,
      storageState: harness.storageState,
    });
    await reopened.ready();
    expect(reopened.storageState.connection).toEqual({
      serverUrl: "https://jobs.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334499",
      invalidated: true,
      remoteRevocationUnconfirmed: true,
    });
    expect(reopened.getElement("connectionStatus").textContent).toContain(
      "018f9f72-f2e9-7c29-a6fc-001122334499",
    );
    await eventHandler(reopened.getElement("openTracker"), "click")({
      preventDefault: jest.fn(),
    });
    expect(reopened.chrome.tabs.create).toHaveBeenCalledWith({
      url: "https://jobs.example.com/settings#extension-installations",
    });
    expect(JSON.stringify(reopened.storageState)).not.toContain(TOKEN_B);
  });

  it("awaits trusted-context access before reading stored credentials", async () => {
    const { accessGate, ready, storage } = loadLifecyclePopup({
      accessLevel: "defer",
    });

    await Promise.resolve();
    expect(storage.setAccessLevel).toHaveBeenCalledWith({
      accessLevel: "TRUSTED_CONTEXTS",
    });
    expect(storage.get).not.toHaveBeenCalled();

    accessGate.resolve();
    await ready();
    expect(storage.setAccessLevel.mock.invocationCallOrder[0]).toBeLessThan(
      storage.get.mock.invocationCallOrder[0]
    );
  });

  it("fails closed without reading or using a token when access-level setup fails", async () => {
    const { api, getElement, ready, storage } = loadLifecyclePopup({
      accessLevel: "reject",
      storageState: {
        connection: {
          serverUrl: "https://jobs.example.com",
          installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
          installationToken: TOKEN_A,
          invalidated: false,
        },
      },
    });

    await ready();

    expect(storage.get).not.toHaveBeenCalled();
    expect(storage.remove).toHaveBeenCalledWith([
      "connection",
      "serverUrl",
      "accessToken",
      "installationId",
      "installationToken",
    ]);
    expect(getElement("connectionStatus").textContent).toMatch(/storage|chrome 102/i);
    await expect(api.apiFetch("/api/settings")).rejects.toThrow(/storage|connect/i);
  });

  it("fails closed and warns when trusted-storage credential purge also fails", async () => {
    const harness = loadLifecyclePopup({
      accessLevel: "reject",
      storageState: {
        connection: {
          serverUrl: "https://jobs.example.com",
          installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
          installationToken: TOKEN_A,
          invalidated: false,
        },
      },
    });
    harness.storage.remove.mockRejectedValueOnce(new Error("storage unavailable"));

    await harness.ready();

    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /purge|remove|credential/i
    );
    expect(harness.fetchMock).not.toHaveBeenCalled();
    await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow();
  });

  it("does not verify or store a new token when trusted storage is unavailable", async () => {
    const harness = loadLifecyclePopup({ accessLevel: "reject" });
    await harness.ready();
    harness.enterPair("https://jobs.example.com", TOKEN_A);

    await harness.api.connectServer();

    expect(harness.fetchMock).not.toHaveBeenCalled();
    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /storage|chrome 102/i
    );
  });

  it("revalidates a stored token before reporting it connected", async () => {
    const state = {
      connection: {
        serverUrl: "https://jobs.example.com",
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
        installationToken: TOKEN_A,
        invalidated: false,
      },
    };
    const harness = loadLifecyclePopup({ storageState: state });
    harness.grantedOrigins.add(permissionFor("https://jobs.example.com"));
    harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    await harness.ready();

    expect(harness.getElement("connectionStatus").textContent).toMatch(/reconnect/i);
    expect((state.connection as Record<string, unknown>).accessToken).toBeUndefined();
    expect((state.connection as Record<string, unknown>).invalidated).toBe(true);
  });

  it("does not activate a stored token after host access was revoked", async () => {
    const state = {
      connection: {
        serverUrl: "https://jobs.example.com",
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
        installationToken: TOKEN_A,
        invalidated: false,
      },
    };
    const harness = loadLifecyclePopup({ storageState: state });

    await harness.ready();

    expect(harness.fetchMock).not.toHaveBeenCalled();
    expect(state.connection).toEqual({
      serverUrl: "https://jobs.example.com",
      invalidated: true,
    });
    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /host access|connect again|reconnect/i
    );
  });

  it("keeps a rejected startup credential inactive but available to Disconnect for purge", async () => {
    const state = {
      connection: {
        serverUrl: "https://jobs.example.com",
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
        installationToken: TOKEN_A,
        invalidated: false,
      },
    };
    const harness = loadLifecyclePopup({ storageState: state });
    harness.grantedOrigins.add(permissionFor("https://jobs.example.com"));
    harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });

    await harness.ready();

    expect(harness.getElement("disconnectBtn").disabled).toBe(false);
    await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow(/connect/i);
    await harness.api.disconnectServer();
    expect((state.connection as Record<string, unknown>).accessToken).toBeUndefined();
    expect((state.connection as Record<string, unknown>).invalidated).toBe(true);
  });
});

describe("connection generations", () => {
  it("newest generation wins when startup storage.get returns an old A snapshot after B pairing", async () => {
    const storageGate = deferred<void>();
    const state = {
      connection: {
        serverUrl: "https://a.example.com",
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
        installationToken: TOKEN_A,
        invalidated: false,
      },
    };
    const harness = loadLifecyclePopup({
      storageGetGate: storageGate,
      storageState: state,
    });
    harness.grantedOrigins.add(permissionFor("https://a.example.com"));
    harness.fetchMock.mockResolvedValue(successfulPairResponse());
    for (let index = 0; index < 20 && !harness.storage.get.mock.calls.length; index += 1) {
      await Promise.resolve();
    }
    expect(harness.storage.get).toHaveBeenCalled();

    harness.enterPair("https://b.example.com");
    await harness.api.connectServer();
    storageGate.resolve();
    await harness.ready();

    expect(state.connection).toEqual({
      serverUrl: "https://b.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
    });
    expect(harness.getElement("connectionStatus").textContent).toContain(
      "https://b.example.com"
    );
    await harness.api.apiFetch("/api/settings");
    const request = harness.fetchMock.mock.calls.at(-1)?.[1] as RequestInit;
    expect(new Headers(request.headers).get("Authorization")).toBe(
      `Bearer ${TOKEN_B}`
    );
  });

  it("does not let stale startup verification clear a newly paired connection", async () => {
    const state = {
      connection: {
        serverUrl: "https://a.example.com",
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
        installationToken: TOKEN_A,
        invalidated: false,
      },
    };
    const harness = loadLifecyclePopup({ storageState: state });
    harness.grantedOrigins.add(permissionFor("https://a.example.com"));
    const startupResponse = deferred<Response>();
    harness.fetchMock
      .mockReturnValueOnce(startupResponse.promise)
      .mockResolvedValueOnce(successfulPairResponse());
    for (let index = 0; index < 50 && !harness.fetchMock.mock.calls.length; index += 1) {
      await Promise.resolve();
    }
    expect(harness.fetchMock).toHaveBeenCalledTimes(1);

    harness.enterPair("https://b.example.com");
    await harness.api.connectServer();
    startupResponse.resolve({ ok: false, status: 401 } as Response);
    await harness.ready();

    expect(state.connection).toEqual({
      serverUrl: "https://b.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
    });
  });

  it("does not let a stale 401 from A clear a successfully paired B", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    const responseA = deferred<Response>();
    harness.fetchMock
      .mockReturnValueOnce(responseA.promise)
      .mockResolvedValueOnce(successfulPairResponse());

    const requestA = harness.api.apiFetch("/api/settings");
    harness.enterPair("https://b.example.com");
    await harness.api.connectServer();
    responseA.resolve({ ok: false, status: 401 } as Response);

    await expect(requestA).rejects.toThrow(/reconnect|expired/i);
    expect(harness.storageState.connection).toEqual({
      serverUrl: "https://b.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
    });
    expect(harness.permissions.remove).toHaveBeenCalledTimes(1);
    expect(harness.permissions.remove).toHaveBeenCalledWith({
      origins: [permissionFor("https://a.example.com")],
    });

    harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    await harness.api.apiFetch("/api/settings");
    const lastInit = harness.fetchMock.mock.calls[2][1] as RequestInit;
    expect(new Headers(lastInit.headers).get("Authorization")).toBe(
      `Bearer ${TOKEN_B}`
    );
  });

  it("newest generation wins when same-origin reconnect races an old 401", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    const oldResponse = deferred<Response>();
    const pairResponse = deferred<Response>();
    harness.fetchMock
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(pairResponse.promise);

    const oldRequest = harness.api.apiFetch("/api/settings");
    harness.enterPair("https://a.example.com", TOKEN_B);
    const reconnect = harness.api.connectServer();
    oldResponse.resolve({ ok: false, status: 401 } as Response);
    await Promise.resolve();
    pairResponse.resolve(successfulPairResponse());

    await reconnect;
    await expect(oldRequest).rejects.toThrow(/reconnect|expired/i);
    expect(harness.storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
    });
    expect(harness.grantedOrigins).toContain(permissionFor("https://a.example.com"));
    expect(harness.getElement("connectionStatus").textContent).toMatch(/connected/i);
  });

  it("newest generation status wins when B gets 401 during A permission cleanup", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    const oldCleanup = deferred<boolean>();
    harness.permissions.remove.mockImplementationOnce(async ({ origins }) => {
      const removed = await oldCleanup.promise;
      if (removed) origins.forEach((origin: string) => harness.grantedOrigins.delete(origin));
      return removed;
    });
    harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    harness.enterPair("https://b.example.com");

    const reconnect = harness.api.connectServer();
    for (let index = 0; index < 50 && !harness.permissions.remove.mock.calls.length; index += 1) {
      await Promise.resolve();
    }
    expect(harness.permissions.remove).toHaveBeenCalledWith({
      origins: [permissionFor("https://a.example.com")],
    });

    harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
    const requestB = harness.api.apiFetch("/api/settings");
    await Promise.resolve();
    oldCleanup.resolve(true);
    await reconnect;
    await expect(requestB).rejects.toThrow(/reconnect|expired/i);

    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /expired|reconnect/i
    );
    expect((harness.storageState.connection as Record<string, unknown>).invalidated)
      .toBe(true);
  });

  it("does not store a token when commit-time host access is missing", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.permissions.contains
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false);
    harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    harness.enterPair("https://b.example.com");

    await harness.api.connectServer();

    expect(harness.storageState.connection).toBeUndefined();
    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /click connect again|server access.*changed/i
    );
    expect(harness.permissions.request.mock.invocationCallOrder[0]).toBeLessThan(
      harness.fetchMock.mock.invocationCallOrder[0]
    );
  });

  it("invalidates storage and permission once for concurrent same-generation 401s", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    const first = deferred<Response>();
    const second = deferred<Response>();
    harness.fetchMock
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const requests = [
      harness.api.apiFetch("/api/settings"),
      harness.api.apiFetch("/api/applications"),
    ];
    first.resolve({ ok: false, status: 401 } as Response);
    second.resolve({ ok: false, status: 401 } as Response);

    await Promise.all(requests.map((request) => expect(request).rejects.toThrow()));
    // Persist cleanup intent before attempting permission removal, then clear
    // the intent after the removal succeeds.
    expect(harness.storage.set).toHaveBeenCalledTimes(2);
    expect(harness.permissions.remove).toHaveBeenCalledTimes(1);
    expect(harness.storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      invalidated: true,
    });
  });

  it("does not revive a stale saved-application target after reconnect", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.getElement("jobTitle").value = "Engineer";
    harness.getElement("company").value = "Example";
    harness.getElement("jobUrl").value = "https://jobs.example.test/1";
    const responseA = deferred<Response>();
    harness.fetchMock
      .mockReturnValueOnce(responseA.promise)
      .mockResolvedValueOnce(successfulPairResponse());

    const save = eventHandler(harness.getElement("saveBtn"), "click")();
    harness.enterPair("https://b.example.com");
    await harness.api.connectServer();
    responseA.resolve({
      ok: true,
      status: 200,
      json: async () => ({ id: 17, result: "created" }),
    } as Response);
    await save;

    expect(harness.getElement("openTracker").dataset.appUrl).toBeUndefined();
  });

  it("uses the keyword request's captured origin for the no-resume Settings link", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.getElement("description").value = "TypeScript and security";
    harness.fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ error: "no_resume" }),
    });

    await harness.api.runKeywordAnalysis();
    eventHandler(harness.getElement("openSettings"), "click")({
      preventDefault: jest.fn(),
    });

    expect(harness.chrome.tabs.create).toHaveBeenCalledWith({
      url: "https://a.example.com/settings",
    });
  });

  it("does not let stale A keyword results overwrite B UI", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.getElement("description").value = "TypeScript and security";
    harness.getElement("analysisSection").style.display = "block";
    harness.getElement("analysisPrompt").style.display = "block";
    harness.getElement("analysisPrompt").innerHTML = "A prompt";
    harness.getElement("analysisBadge").textContent = "80%";
    harness.getElement("analysisSummary").textContent = "A result";
    harness.getElement("progressFill").style.width = "80%";
    harness.getElement("matchedSection").style.display = "block";
    harness.getElement("matchedPills").innerHTML = "A matched";
    harness.getElement("missingSection").style.display = "block";
    harness.getElement("missingPills").innerHTML = "A missing";
    const analysisResponse = deferred<Response>();
    harness.fetchMock
      .mockReturnValueOnce(analysisResponse.promise)
      .mockResolvedValueOnce(successfulPairResponse());

    const analysis = harness.api.runKeywordAnalysis();
    expect(harness.getElement("analyzeBtn").textContent).toBe("Analyzing...");
    expect(harness.getElement("analyzeBtn").disabled).toBe(true);
    harness.enterPair("https://b.example.com");
    await harness.api.connectServer();

    expect(harness.getElement("analysisSection").style.display).toBe("none");
    expect(harness.getElement("analysisPrompt").style.display).toBe("none");
    expect(harness.getElement("analysisPrompt").innerHTML).toBe("");
    expect(harness.getElement("analysisBadge").textContent).toBe("");
    expect(harness.getElement("analysisSummary").textContent).toBe("");
    expect(harness.getElement("progressFill").style.width).toBe("");
    expect(harness.getElement("matchedSection").style.display).toBe("none");
    expect(harness.getElement("matchedPills").innerHTML).toBe("");
    expect(harness.getElement("missingSection").style.display).toBe("none");
    expect(harness.getElement("missingPills").innerHTML).toBe("");
    expect(harness.getElement("analyzeBtn").style.display).toBe("block");
    expect(harness.getElement("analyzeBtn").textContent).toBe("Analyze Keywords");
    expect(harness.getElement("analyzeBtn").disabled).toBe(false);

    analysisResponse.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        matchPercentage: 80,
        matchedKeywords: [{ keyword: "TypeScript" }],
        missingKeywords: [],
        totalJobKeywords: 1,
      }),
    } as Response);
    await analysis;

    expect(harness.getElement("analysisSection").style.display).not.toBe("block");
    expect(harness.getElement("analysisBadge").textContent).toBe("");
    expect(harness.getElement("analysisPrompt").innerHTML).toBe("");
    expect(harness.getElement("analyzeBtn").textContent).toBe("Analyze Keywords");
    expect(harness.getElement("analyzeBtn").disabled).toBe(false);
  });

  it.each(["request", "json"] as const)(
    "does not let a rejected A keyword %s mutate B UI",
    async (failure) => {
      const harness = loadLifecyclePopup();
      await harness.ready();
      harness.establish("https://a.example.com", TOKEN_A);
      harness.getElement("description").value = "TypeScript and security";
      const requestResponse = deferred<Response>();
      const jsonResponse = deferred<Record<string, unknown>>();
      if (failure === "request") {
        harness.fetchMock.mockReturnValueOnce(requestResponse.promise);
      } else {
        harness.fetchMock.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => jsonResponse.promise,
        });
      }
      harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());

      const analysis = harness.api.runKeywordAnalysis();
      harness.enterPair("https://b.example.com");
      await harness.api.connectServer();
      const statusForB = harness.getElement("connectionStatus").textContent;
      harness.getElement("analyzeBtn").textContent = "B owned";
      harness.getElement("analyzeBtn").disabled = true;
      harness.getElement("analysisPrompt").innerHTML = "B prompt";

      if (failure === "request") {
        requestResponse.reject(new Error("A request failed"));
      } else {
        jsonResponse.reject(new Error("A JSON parse failed"));
      }
      await analysis;

      expect(harness.getElement("connectionStatus").textContent).toBe(statusForB);
      expect(harness.getElement("analyzeBtn").textContent).toBe("B owned");
      expect(harness.getElement("analyzeBtn").disabled).toBe(true);
      expect(harness.getElement("analysisPrompt").innerHTML).toBe("B prompt");
    }
  );
});

describe("connection teardown", () => {
  it("removes the active origin from same-origin pending cleanup before reopen", async () => {
    const storageState: Record<string, unknown> = {};
    const grantedOrigins = new Set([permissionFor("https://a.example.com")]);
    const first = loadLifecyclePopup({ grantedOrigins, storageState });
    await first.ready();
    storageState.connection = {
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      installationToken: TOKEN_A,
      invalidated: false,
      pendingCleanupOrigins: ["https://a.example.com"],
    };
    first.api.restoreConnection({ connection: storageState.connection });
    first.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    first.enterPair("https://a.example.com", TOKEN_B);
    await first.api.connectServer();

    const reopened = loadLifecyclePopup({ grantedOrigins, storageState });
    reopened.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    await reopened.ready();

    expect(grantedOrigins).toContain(permissionFor("https://a.example.com"));
    expect(reopened.fetchMock).toHaveBeenCalledWith(
      "https://a.example.com/api/auth/verify",
      expect.any(Object)
    );
    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
    });
    expect(reopened.getElement("connectionStatus").textContent).toMatch(/connected/i);
  });

  it("clears an absent permission marker on reopen after record persistence failed", async () => {
    const storageState: Record<string, unknown> = {
      connection: {
        serverUrl: "https://a.example.com",
        invalidated: true,
        pendingCleanupOrigins: ["https://a.example.com"],
      },
    };
    const grantedOrigins = new Set([permissionFor("https://a.example.com")]);
    const first = loadLifecyclePopup({ grantedOrigins, storageState });
    first.storage.set.mockRejectedValueOnce(new Error("record persistence failed"));
    await first.ready();
    expect(grantedOrigins).not.toContain(permissionFor("https://a.example.com"));
    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      invalidated: true,
      pendingCleanupOrigins: ["https://a.example.com"],
    });

    const reopened = loadLifecyclePopup({ grantedOrigins, storageState });
    await reopened.ready();

    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      invalidated: true,
    });
  });

  it("treats remove false followed by contains false as clean", async () => {
    const storageState: Record<string, unknown> = {
      connection: {
        serverUrl: "https://a.example.com",
        invalidated: true,
        pendingCleanupOrigins: ["https://a.example.com"],
      },
    };
    const grantedOrigins = new Set([permissionFor("https://a.example.com")]);
    const harness = loadLifecyclePopup({ grantedOrigins, storageState });
    harness.permissions.remove.mockImplementationOnce(async ({ origins }) => {
      origins.forEach((origin: string) => grantedOrigins.delete(origin));
      return false;
    });

    await harness.ready();

    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      invalidated: true,
    });
  });

  it("fails closed when cleanup permission state cannot be read", async () => {
    const storageState: Record<string, unknown> = {
      connection: {
        serverUrl: "https://a.example.com",
        invalidated: true,
        pendingCleanupOrigins: ["https://a.example.com"],
      },
    };
    const grantedOrigins = new Set([permissionFor("https://a.example.com")]);
    const harness = loadLifecyclePopup({ grantedOrigins, storageState });
    harness.permissions.contains.mockRejectedValueOnce(
      new Error("permission state unavailable")
    );

    await harness.ready();

    expect(grantedOrigins).toContain(permissionFor("https://a.example.com"));
    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      invalidated: true,
      pendingCleanupOrigins: ["https://a.example.com"],
    });
  });

  it("moves a failed session-only A cleanup into B and retries it on reopen", async () => {
    const storageState: Record<string, unknown> = {};
    const sessionState: Record<string, unknown> = {
      connectionTombstone: {
        serverUrl: "https://a.example.com",
        invalidated: true,
      },
    };
    const grantedOrigins = new Set([permissionFor("https://a.example.com")]);
    const first = loadLifecyclePopup({
      grantedOrigins,
      permissionRemoval: false,
      sessionState,
      storageState,
    });
    await first.ready();
    first.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    first.enterPair("https://b.example.com", TOKEN_B);

    await first.api.connectServer();

    expect(sessionState.connectionTombstone).toBeUndefined();
    expect(storageState.connection).toEqual({
      serverUrl: "https://b.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
      pendingCleanupOrigins: ["https://a.example.com"],
    });
    expect(grantedOrigins).toContain(permissionFor("https://a.example.com"));

    const reopened = loadLifecyclePopup({ grantedOrigins, storageState });
    reopened.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    await reopened.ready();

    expect(grantedOrigins).not.toContain(permissionFor("https://a.example.com"));
    expect(grantedOrigins).toContain(permissionFor("https://b.example.com"));
    expect(storageState.connection).toEqual({
      serverUrl: "https://b.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
    });
  });

  it("disconnects atomically, retains the URL draft, and removes host access", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.getElement("openTracker").dataset.appUrl =
      "https://a.example.com/applications/17";

    await harness.api.disconnectServer();

    expect(harness.storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      invalidated: true,
    });
    expect(harness.getElement("serverUrl").value).toBe("https://a.example.com");
    expect(harness.getElement("openTracker").dataset.appUrl).toBeUndefined();
    expect(harness.permissions.remove).toHaveBeenCalledWith({
      origins: [permissionFor("https://a.example.com")],
    });
    await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow();
  });

  it.each([false, "reject"] as const)(
    "warns but stays disconnected when permission removal is %s",
    async (permissionRemoval) => {
      const harness = loadLifecyclePopup({ permissionRemoval });
      await harness.ready();
      harness.establish("https://a.example.com", TOKEN_A);

      await harness.api.disconnectServer();

      expect(harness.getElement("connectionStatus").textContent).toMatch(
        /could not remove|host access/i
      );
      expect((harness.storageState.connection as Record<string, unknown>).accessToken)
        .toBeUndefined();
      await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow();
    }
  );

  it("disconnects and warns when 401 persistence fails", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.storage.set.mockRejectedValueOnce(new Error("storage unavailable"));
    harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow(/reconnect/i);

    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /expired|reconnect/i
    );
    await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow();

    const reopened = loadLifecyclePopup({ storageState: harness.storageState });
    await reopened.ready();
    expect(reopened.getElement("connectionStatus").textContent).toMatch(
      /disconnected/i
    );
    expect(reopened.fetchMock).not.toHaveBeenCalled();
  });

  it("explicit disconnect stays durable after local tombstone set and purge both fail", async () => {
    const storageState: Record<string, unknown> = {};
    const sessionState: Record<string, unknown> = {};
    const grantedOrigins = new Set<string>();
    const harness = loadLifecyclePopup({
      grantedOrigins,
      sessionState,
      storageState,
    });
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.storage.set.mockRejectedValueOnce(new Error("set unavailable"));
    harness.storage.remove.mockRejectedValueOnce(new Error("remove unavailable"));

    await harness.api.disconnectServer();

    expect(sessionState).toEqual(expect.objectContaining({
      connectionTombstone: expect.objectContaining({
        serverUrl: "https://a.example.com",
      }),
    }));
    expect(harness.getElement("connectionStatus").textContent).toMatch(/storage|purge/i);

    const reopened = loadLifecyclePopup({
      grantedOrigins,
      sessionState,
      storageState,
    });
    reopened.fetchMock.mockResolvedValue({ ok: true, status: 200 });
    await reopened.ready();

    expect(reopened.fetchMock).not.toHaveBeenCalled();
    expect(reopened.getElement("connectionStatus").textContent).toMatch(/disconnected/i);
    await expect(reopened.api.apiFetch("/api/settings")).rejects.toThrow();
  });

  it("retries a persisted disconnect permission cleanup on next startup", async () => {
    const storageState: Record<string, unknown> = {};
    const sessionState: Record<string, unknown> = {};
    const grantedOrigins = new Set<string>();
    const first = loadLifecyclePopup({
      grantedOrigins,
      permissionRemoval: false,
      sessionState,
      storageState,
    });
    await first.ready();
    first.establish("https://a.example.com", TOKEN_A);

    await first.api.disconnectServer();

    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      invalidated: true,
      pendingCleanupOrigins: ["https://a.example.com"],
    });
    expect(grantedOrigins).toContain(permissionFor("https://a.example.com"));

    const reopened = loadLifecyclePopup({
      grantedOrigins,
      sessionState,
      storageState,
    });
    await reopened.ready();

    expect(reopened.permissions.remove).toHaveBeenCalledWith({
      origins: [permissionFor("https://a.example.com")],
    });
    expect(grantedOrigins).not.toContain(permissionFor("https://a.example.com"));
    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      invalidated: true,
    });
  });

  it("persists and retries old-origin cleanup after a successful server change", async () => {
    const storageState: Record<string, unknown> = {};
    const grantedOrigins = new Set<string>();
    const first = loadLifecyclePopup({
      grantedOrigins,
      permissionRemoval: false,
      storageState,
    });
    await first.ready();
    first.establish("https://a.example.com", TOKEN_A);
    first.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    first.enterPair("https://b.example.com");

    await first.api.connectServer();

    expect(storageState.connection).toEqual({
      serverUrl: "https://b.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
      pendingCleanupOrigins: ["https://a.example.com"],
    });

    const reopened = loadLifecyclePopup({ grantedOrigins, storageState });
    reopened.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    await reopened.ready();

    expect(grantedOrigins).not.toContain(permissionFor("https://a.example.com"));
    expect(storageState.connection).toEqual({
      serverUrl: "https://b.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
      installationToken: TOKEN_B,
      invalidated: false,
    });
  });

  it("persists and retries cleanup after a newly granted connection fails verification", async () => {
    const storageState: Record<string, unknown> = {};
    const grantedOrigins = new Set<string>();
    const first = loadLifecyclePopup({
      grantedOrigins,
      permissionRemoval: false,
      storageState,
    });
    await first.ready();
    first.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
    first.enterPair("https://new.example.com");

    await first.api.connectServer();

    expect(storageState.connection).toEqual({
      serverUrl: "https://new.example.com",
      invalidated: true,
      pendingCleanupOrigins: ["https://new.example.com"],
    });

    const reopened = loadLifecyclePopup({ grantedOrigins, storageState });
    await reopened.ready();
    expect(grantedOrigins).not.toContain(permissionFor("https://new.example.com"));
    expect(storageState.connection).toEqual({
      serverUrl: "https://new.example.com",
      invalidated: true,
    });
  });

  it("persists and retries 401 permission cleanup on next startup", async () => {
    const storageState: Record<string, unknown> = {};
    const grantedOrigins = new Set<string>();
    const first = loadLifecyclePopup({
      grantedOrigins,
      permissionRemoval: false,
      storageState,
    });
    await first.ready();
    first.establish("https://a.example.com", TOKEN_A);
    first.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    await expect(first.api.apiFetch("/api/settings")).rejects.toThrow();

    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      invalidated: true,
      pendingCleanupOrigins: ["https://a.example.com"],
    });

    const reopened = loadLifecyclePopup({ grantedOrigins, storageState });
    await reopened.ready();
    expect(grantedOrigins).not.toContain(permissionFor("https://a.example.com"));
    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      invalidated: true,
    });
  });

  it("handles a false legacy cleanup result during successful startup migration", async () => {
    const storageState: Record<string, unknown> = {
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      installationToken: TOKEN_A,
    };
    const grantedOrigins = new Set([permissionFor("https://a.example.com")]);
    const harness = loadLifecyclePopup({ grantedOrigins, storageState });
    harness.storage.remove.mockRejectedValueOnce(new Error("legacy cleanup failed"));
    harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());

    await harness.ready();

    expect(storageState.accessToken).toBeUndefined();
    expect(storageState.connection).toEqual({
      serverUrl: "https://a.example.com",
      installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
      installationToken: TOKEN_A,
      invalidated: false,
    });
    expect(harness.getElement("connectionStatus").textContent).toMatch(/connected/i);
  });

  it("does not report Connected when an unsafe session tombstone cannot be cleared", async () => {
    const storageState: Record<string, unknown> = {};
    const sessionState: Record<string, unknown> = {};
    const harness = loadLifecyclePopup({ sessionState, storageState });
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.storage.set.mockRejectedValueOnce(new Error("set unavailable"));
    harness.storage.remove.mockRejectedValueOnce(new Error("purge unavailable"));
    await harness.api.disconnectServer();
    expect(sessionState.connectionTombstone).toBeDefined();

    harness.session.remove.mockRejectedValueOnce(new Error("session unavailable"));
    harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());
    harness.enterPair("https://a.example.com", TOKEN_B);
    await harness.api.connectServer();

    expect(harness.getElement("connectionStatus").textContent).not.toMatch(/^Connected/i);
    expect(sessionState.connectionTombstone).toBeDefined();
    expect((storageState.connection as Record<string, unknown>).accessToken).toBeUndefined();
    expect((storageState.connection as Record<string, unknown>).invalidated).toBe(true);
    await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow();
  });

  it("handles failed legacy-key cleanup while persisting a 401 invalidation", async () => {
    const storageState: Record<string, unknown> = {};
    const harness = loadLifecyclePopup({ storageState });
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    storageState.serverUrl = "https://a.example.com";
    storageState.accessToken = TOKEN_A;
    harness.storage.remove.mockRejectedValueOnce(new Error("legacy cleanup failed"));
    harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow();

    expect(storageState.accessToken).toBeUndefined();
    expect(harness.getElement("connectionStatus").textContent).toMatch(
      /expired|reconnect/i
    );
  });

  it("does not revive a stale saved-application target after disconnect", async () => {
    const harness = loadLifecyclePopup();
    await harness.ready();
    harness.establish("https://a.example.com", TOKEN_A);
    harness.getElement("jobTitle").value = "Engineer";
    harness.getElement("company").value = "Example";
    harness.getElement("jobUrl").value = "https://jobs.example.test/1";
    const response = deferred<Response>();
    harness.fetchMock
      .mockReturnValueOnce(response.promise)
      .mockResolvedValueOnce({ ok: true, status: 200 });

    const save = eventHandler(harness.getElement("saveBtn"), "click")();
    for (
      let index = 0;
      index < 20 && harness.fetchMock.mock.calls.length === 0;
      index += 1
    ) {
      await Promise.resolve();
    }
    expect(harness.fetchMock).toHaveBeenCalledTimes(1);
    await harness.api.disconnectServer();
    response.resolve({
      ok: true,
      status: 200,
      json: async () => ({ id: 17, result: "created" }),
    } as Response);
    await save;

    expect(harness.getElement("openTracker").dataset.appUrl).toBeUndefined();
  });

  it.each([false, "reject"] as const)(
    "keeps a 401-invalidated connection disconnected when host cleanup is %s",
    async (permissionRemoval) => {
      const harness = loadLifecyclePopup({ permissionRemoval });
      await harness.ready();
      harness.establish("https://a.example.com", TOKEN_A);
      harness.getElement("openTracker").dataset.appUrl =
        "https://a.example.com/applications/17";
      harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

      await expect(harness.api.apiFetch("/api/settings")).rejects.toThrow();

      expect(harness.getElement("connectionStatus").textContent).toMatch(
        /host access/i
      );
      expect(harness.getElement("openTracker").dataset.appUrl).toBeUndefined();
      expect(harness.storageState.connection).toEqual({
        serverUrl: "https://a.example.com",
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334491",
        invalidated: true,
        pendingCleanupOrigins: ["https://a.example.com"],
      });
    }
  );

  it.each([false, "reject"] as const)(
    "surfaces failed cleanup of a newly granted permission (%s)",
    async (permissionRemoval) => {
      const harness = loadLifecyclePopup({ permissionRemoval });
      await harness.ready();
      harness.fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
      harness.enterPair("https://new.example.com");

      await harness.api.connectServer();

      expect(harness.getElement("connectionStatus").textContent).toMatch(
        /could not remove|host access/i
      );
    }
  );

  it.each([false, "reject"] as const)(
    "keeps a successful new connection and warns when old access cleanup is %s",
    async (permissionRemoval) => {
      const harness = loadLifecyclePopup({ permissionRemoval });
      await harness.ready();
      harness.establish("https://a.example.com", TOKEN_A);
      harness.getElement("openTracker").dataset.appUrl =
        "https://a.example.com/applications/17";
      harness.fetchMock.mockResolvedValueOnce(successfulPairResponse());
      harness.enterPair("https://b.example.com");

      await harness.api.connectServer();

      expect(harness.storageState.connection).toEqual({
        serverUrl: "https://b.example.com",
        installationId: "018f9f72-f2e9-7c29-a6fc-001122334492",
        installationToken: TOKEN_B,
        invalidated: false,
        pendingCleanupOrigins: ["https://a.example.com"],
      });
      expect(harness.getElement("connectionStatus").textContent).toMatch(
        /connected.*could not remove|host access/i
      );
      expect(harness.getElement("openTracker").dataset.appUrl).toBeUndefined();
    }
  );
});

function eventHandler(element: MockElement, eventName: string) {
  const registration = element.addEventListener.mock.calls.find(
    ([registeredEvent]) => registeredEvent === eventName
  );
  if (!registration) throw new Error(`Missing ${eventName} event handler`);
  return registration[1] as (event?: { preventDefault(): void }) => Promise<void> | void;
}
