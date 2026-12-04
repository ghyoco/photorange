import { getRoomArtwork, respond } from "@/lib/server/rooms";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return respond(() => getRoomArtwork(request, id));
}
