import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { generarAudio, transcribirAudio } from "./nucleo";

const audio = new Blob(["x"], { type: "audio/webm" });

describe("errores del proveedor de voz", () => {
  const log = vi.fn();
  beforeEach(() => {
    vi.stubEnv("GROQ_API_KEY", "k");
    vi.stubEnv("DEEPGRAM_API_KEY", "k");
    vi.spyOn(console, "error").mockImplementation(log);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    log.mockClear();
  });

  it.each([
    ["transcribir", () => transcribirAudio(audio, "audio/webm")],
    ["hablar", () => generarAudio("hola")],
  ])("%s: el cuerpo del proveedor va al log, no al cliente", async (_, llamar) => {
    vi.stubGlobal("fetch", async () => new Response("org_123 quota secreta", { status: 429 }));
    expect(JSON.stringify(await llamar())).not.toContain("org_123");
    expect(JSON.stringify(log.mock.calls)).toContain("org_123");
    vi.stubGlobal("fetch", async () => {
      throw new Error("ECONNRESET interno");
    });
    expect(JSON.stringify(await llamar())).not.toContain("ECONNRESET");
  });
});
