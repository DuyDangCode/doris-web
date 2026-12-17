import { NextResponse } from "next/server";
import { isRedisConfigured } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "doris-web-api",
    storage: isRedisConfigured() ? "redis" : "memory",
    timestamp: Math.floor(Date.now() / 1000),
  });
}
