// Les deux attributs que le serveur meet pose dans le jeton de chaque participant
// (`generate_token`, `core/utils.py`), et que LiveKit rediffuse. Le client web
// décide des mêmes actions sur les mêmes attributs (`ParticipantMenu.tsx`).
const ROLE_ATTRIBUTE = 'room_role';
const ACCOUNT_ATTRIBUTE = 'is_authenticated';

const ROOM_ROLES = ['owner', 'administrator', 'member'] as const;
export type RoomRole = (typeof ROOM_ROLES)[number];

type Attributes = Readonly<Record<string, string>> | undefined;

export function readRoomRole(attributes: Attributes): RoomRole | null {
  const raw = attributes?.[ROLE_ATTRIBUTE];
  return ROOM_ROLES.find((role) => role === raw) ?? null;
}

export function readHasAccount(attributes: Attributes): boolean {
  return attributes?.[ACCOUNT_ATTRIBUTE] === 'true';
}
