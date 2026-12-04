import { respond, roomTiming } from "@/lib/server/rooms";

export const runtime = "nodejs";

async function timing(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return respond(() => roomTiming(request, id));
}

export { timing as GET, timing as POST, timing as DELETE };
