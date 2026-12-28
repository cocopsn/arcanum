// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { GATE_COOKIE, gateToken } from "@/lib/access";

const bucket = vi.hoisted(() => ({ list: vi.fn(), createSignedUrl: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: () => bucket } }) }));

function get(key: string, query = "", login = true) {
  vi.stubEnv("ARCANUM_ACCESS_PASSWORD", "test-only");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fake.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
  const req = new NextRequest(`https://arcanum.test/api/forge-media/${key}${query}`);
  if (login) req.cookies.set(GATE_COOKIE, gateToken()!);
  return GET(req, { params: { key } });
}

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("Multimedia de Forge", () => {
  it("no publica una URL sin sesión o para rutas y formatos ajenos al curso", async () => {
    expect((await get("f0", "?file=audio", false)).status).toBe(401);
    expect((await get("otro", "?file=audio")).status).toBe(404);
    expect((await get("F0-01", "?file=otro")).status).toBe(404);
    expect(bucket.createSignedUrl).not.toHaveBeenCalled();
  });

  it("distingue la lección del módulo y no ofrece un video ausente", async () => {
    bucket.list.mockResolvedValue({ data: [{ name: "audio.m4a", metadata: { size: 23840 } }] });
    expect(await (await get("F0-01")).json()).toEqual({ audio: 23840, video: 0 });
    expect(bucket.list).toHaveBeenCalledWith("F0-01");
    bucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://fake.supabase.co/ejemplo" } });
    const download = await get("f0", "?file=video&download=1");
    expect(download.status).toBe(307);
    expect(download.headers.get("cache-control")).toContain("no-store");
    expect(bucket.createSignedUrl).toHaveBeenCalledWith("f0/video.mp4", expect.any(Number), { download: "Arcanum-f0-video.mp4" });
  });
});
