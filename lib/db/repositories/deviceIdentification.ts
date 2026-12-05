import { eq } from "drizzle-orm";
import { getDatabase } from "@/lib/db/client";
import { appMetadata } from "@/lib/db/schema";
import { boardDevices } from "@/lib/db/board-device-schema";
import { venues } from "@/lib/db/venue-schema";
import { requireVenueAdminForUser } from "./venueHardware";
import { listDisplaysForVenue } from "./displayEnrollment";

type Kind = "scorer" | "display";
type Command = { id: string; expiresAt: number; acknowledgedAt?: number };
const key = (kind: Kind, id: string) => `hardware-identify:${kind}:${id}`;
async function read(kind: Kind, id: string): Promise<Command | null> {
  const [row] = await getDatabase().select({value:appMetadata.value}).from(appMetadata).where(eq(appMetadata.key,key(kind,id))).limit(1);
  if (!row) return null;
  try { return JSON.parse(row.value) as Command; } catch { return null; }
}
export async function requestIdentification(userId: string, venueId: string, kind: Kind | "all", id?: string) {
  await requireVenueAdminForUser(venueId,userId);
  const [venue] = await getDatabase().select().from(venues).where(eq(venues.id,venueId)).limit(1);
  if (!venue || venue.status !== "active") throw new Error("Venue is unavailable.");
  const scorers = await getDatabase().select().from(boardDevices).where(eq(boardDevices.venueId,venueId));
  const displays = await listDisplaysForVenue({venueId,userId});
  const targets = [
    ...scorers.filter(d=>d.status==="active" && (kind==="all" || (kind==="scorer" && d.id===id))).map(d=>({kind:"scorer" as const,id:d.id})),
    ...displays.filter(d=>d.status==="active" && (kind==="all" || (kind==="display" && d.id===id))).map(d=>({kind:"display" as const,id:d.id})),
  ];
  if (!targets.length) throw new Error("No eligible devices found.");
  const now=Date.now();
  const command:Command={id:crypto.randomUUID(),expiresAt:now+20000};
  await getDatabase().transaction(async tx=>{
    for (const target of targets) await tx.insert(appMetadata).values({key:key(target.kind,target.id),value:JSON.stringify(command),updatedAt:now}).onConflictDoUpdate({target:appMetadata.key,set:{value:JSON.stringify(command),updatedAt:now}});
  });
  return {commandId:command.id,targets};
}
export async function getIdentification(kind:Kind,id:string) {
  const command=await read(kind,id);
  return command && command.expiresAt>Date.now()?command:null;
}
export async function acknowledgeIdentification(kind:Kind,id:string,commandId:string) {
  const command=await getIdentification(kind,id);
  if (!command || command.id!==commandId) return;
  await getDatabase().update(appMetadata).set({value:JSON.stringify({...command,acknowledgedAt:Date.now()}),updatedAt:Date.now()}).where(eq(appMetadata.key,key(kind,id)));
}
export async function identificationStatus(userId:string,venueId:string,commandId:string) {
  await requireVenueAdminForUser(venueId,userId);
  const scorers=await getDatabase().select().from(boardDevices).where(eq(boardDevices.venueId,venueId));
  const displays=await listDisplaysForVenue({venueId,userId});
  const results=await Promise.all([...scorers.map(d=>({kind:"scorer" as const,id:d.id,name:d.name})),...displays.map(d=>({kind:"display" as const,id:d.id,name:d.name}))].map(async d=>({...d,command:await read(d.kind,d.id)})));
  return results.filter(d=>d.command?.id===commandId).map(d=>({id:d.id,name:d.name,acknowledged:Boolean(d.command?.acknowledgedAt),expired:(d.command?.expiresAt??0)<=Date.now()}));
}
