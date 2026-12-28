import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { FORGE_CELL_CODES, FORGE_PATHS } from "@/forge/ids";
import { GATE_COOKIE, gateToken } from "@/lib/access";

export const dynamic = "force-dynamic";
const validKeys = new Set([...FORGE_PATHS.map(p => p.slug), ...FORGE_CELL_CODES]);
const files = { audio: "audio.m4a", video: "video.mp4" };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

// Let Storage handle byte ranges, seeking and downloads, without proxying large files through Vercel.
export async function GET(req: NextRequest, { params }: { params: { key: string } }) {
  const fail = (status: number) => new NextResponse(null, { status, headers });
  const token = gateToken();
  if (!token || req.cookies.get(GATE_COOKIE)?.value !== token) return fail(401);
  const { key } = params;
  const kind = req.nextUrl.searchParams.get("file");
  if (!validKeys.has(key) || (kind !== null && kind !== "audio" && kind !== "video")) return fail(404);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) return fail(503);
  const bucket = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from("arcanum-forge-media");
  if (kind) {
    const name = files[kind];
    const download = req.nextUrl.searchParams.has("download") ? `Arcanum-${key}-${name}` : false;
    const { data, error } = await bucket.createSignedUrl(`${key}/${name}`, 7200, { download });
    if (error || !data?.signedUrl) return fail(404);
    return NextResponse.redirect(data.signedUrl, { headers, status: 307 });
  }
  const { data, error } = await bucket.list(key);
  if (error || !data) return fail(503);
  const bytes = (name: string) => Number(data.find(item => item.name === name)?.metadata?.size) || 0;
  return NextResponse.json({ audio: bytes(files.audio), video: bytes(files.video) }, { headers });
}
