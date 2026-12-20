import type { NextRequest } from "next/server";

const apiOrigin = process.env.STGNF_API_ORIGIN ?? "http://127.0.0.1:8765";

function supportedPath(parts: string[]) {
  if (parts.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))) return false;
  if (parts.length === 1 && ["status", "clips"].includes(parts[0])) return true;
  if (parts.length === 1 && parts[0] === "jobs") return true;
  if (parts.length === 2 && parts[0] === "jobs") return true;
  return parts.length === 3 && parts[0] === "jobs" && parts[2] === "video";
}

async function proxy(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await context.params;
  if (!supportedPath(path)) return Response.json({ error: "Unsupported local API path" }, { status: 404 });

  const suffix = path.join("/");
  const url = `${apiOrigin}/api/${suffix}`;
  const body = request.method === "POST" ? await request.arrayBuffer() : undefined;
  try {
    const upstream = await fetch(url, {
      method: request.method,
      body,
      headers: request.method === "POST" ? { "content-type": request.headers.get("content-type") ?? "application/json" } : undefined,
      cache: "no-store",
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
        ...(upstream.headers.get("content-disposition") ? { "content-disposition": upstream.headers.get("content-disposition")! } : {}),
      },
    });
  } catch {
    return Response.json({ error: "STG-NF inference service is not running. Start the project with run_demo.bat." }, { status: 503 });
  }
}

export const GET = proxy;
export const POST = proxy;
