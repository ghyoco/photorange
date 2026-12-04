export const roomTopic = (id: string) => `photorange:${id}`;

export type RoomChange = "photo" | "timing";

export type RoomEventAccess = {
  url: string;
  publishableKey: string;
  topic: string;
  jwt: string;
  expiresAt: number;
};

export class RoomEvents extends EventTarget {
  connected = false;
}
