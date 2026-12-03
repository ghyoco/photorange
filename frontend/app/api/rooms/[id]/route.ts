import { getRoom, respond, submitRoom } from "@/lib/server/rooms";

export const runtime = "nodejs";
export const maxDuration = 30;

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return respond(() => getRoom(request, id));
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return respond(() => submitRoom(request, id));
}
