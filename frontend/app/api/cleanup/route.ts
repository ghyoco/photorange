import { cleanupRooms, respond } from "@/lib/server/rooms";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  return respond(() => cleanupRooms(request));
}
