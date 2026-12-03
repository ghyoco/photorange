import { Booth } from "@/components/booth";

export default async function RoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <Booth roomId={id} />;
}
