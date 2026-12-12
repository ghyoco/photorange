import { liveRoomSignal, respond } from "@/lib/server/rooms";

export const runtime = "nodejs";

async function live(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return respond(() => liveRoomSignal(request, id));
}

export { live as GET, live as POST };
