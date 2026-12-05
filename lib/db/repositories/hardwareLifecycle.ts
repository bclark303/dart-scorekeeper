import { and, eq } from "drizzle-orm";
import { getDatabase } from "@/lib/db/client";
import { appMetadata } from "@/lib/db/schema";
import { boardDevices } from "@/lib/db/board-device-schema";
import { physicalBoards, venues } from "@/lib/db/venue-schema";
import { gameNightBoards, gameNights } from "@/lib/db/game-night-schema";
import { requireVenueAdminForUser } from "./venueHardware";

export async function changeHardwareLifecycle(input:{venueId:string;userId:string;kind:"board"|"scorer"|"display";id:string;action:"retire"|"delete"|"restore"}) {
  await requireVenueAdminForUser(input.venueId,input.userId);
  const db=getDatabase();
  const [venue]=await db.select().from(venues).where(eq(venues.id,input.venueId)).limit(1);
  if(!venue||venue.status!=="active")throw new Error("Restore the venue first.");
  const now=Date.now();
  // Display registrations are stored in app_metadata by the existing enrollment implementation.
  return db.transaction(async tx=>{
    const boards=await tx.select().from(physicalBoards).where(eq(physicalBoards.venueId,input.venueId));
    const scorers=await tx.select().from(boardDevices).where(eq(boardDevices.venueId,input.venueId));
    const metadata=await tx.select().from(appMetadata);
    const displayRows=metadata.flatMap(row=>{
      if(!row.key.startsWith("display-device:"))return [];
      try {const d=JSON.parse(row.value);return d.venueId===input.venueId?[{row,d}]:[];}catch{return [];}
    });
    const board=input.kind==="board"?boards.find(b=>b.id===input.id):null;
    const scorer=input.kind==="scorer"?scorers.find(d=>d.id===input.id):null;
    const display=input.kind==="display"?displayRows.find(x=>x.d.id===input.id):null;
    if(!board&&!scorer&&!display)throw new Error("Hardware not found at this venue.");
    const boardId=board?.id??scorer?.physicalBoardId??display?.d.physicalBoardId??null;
    if(boardId&&input.action!=="restore"){
      const active=await tx.select({id:gameNightBoards.id}).from(gameNightBoards).innerJoin(gameNights,eq(gameNightBoards.gameNightId,gameNights.id)).where(and(eq(gameNightBoards.physicalBoardId,boardId),eq(gameNights.status,"active"))).limit(1);
      if(active.length)throw new Error("Cancel the active game and release this board before removing hardware.");
    }
    if(board){
      if(input.action==="delete"){
        const history=await tx.select({id:gameNightBoards.id}).from(gameNightBoards).where(eq(gameNightBoards.physicalBoardId,board.id)).limit(1);
        if(history.length||scorers.some(d=>d.physicalBoardId===board.id)||displayRows.some(x=>x.d.physicalBoardId===board.id))throw new Error("Board has game records or assigned devices. Retire it instead, or unassign unused hardware first.");
        await tx.delete(physicalBoards).where(eq(physicalBoards.id,board.id));
      }else{
        if(input.action==="retire"&&(scorers.some(d=>d.physicalBoardId===board.id)||displayRows.some(x=>x.d.physicalBoardId===board.id)))throw new Error("Unassign the scorepad and displays before retiring this board.");
        await tx.update(physicalBoards).set({status:input.action==="retire"?"retired":"active",updatedAt:now}).where(eq(physicalBoards.id,board.id));
      }
    }else if(scorer){
      if(input.action==="delete"){
        if(scorer.lastSeenAt!=null)throw new Error("This scorer has previously connected. Retire it to preserve its record.");
        // A registration or unused pairing code is not evidence of scoring activity.
        // Remove pending pairing records and identification commands atomically.
        const pairingKey="board-device-pair-device:"+scorer.id;
        const pendingCode=metadata.find(r=>r.key===pairingKey)?.value;
        for(const row of metadata){
          let belongs=row.key===pairingKey||row.key==="hardware-identify:scorer:"+scorer.id;
          if(row.key.startsWith("board-device-pair:")){
            try{belongs=belongs||JSON.parse(row.value).deviceId===scorer.id;}catch{/* malformed pairing */}
            if(pendingCode&&row.key==="board-device-pair:"+pendingCode)belongs=true;
          }
          if(belongs)await tx.delete(appMetadata).where(eq(appMetadata.key,row.key));
        }
        await tx.delete(boardDevices).where(eq(boardDevices.id,scorer.id));
      }else{
        await tx.update(boardDevices).set({status:input.action==="retire"?"retired":"active",physicalBoardId:null,updatedAt:now}).where(eq(boardDevices.id,scorer.id));
      }
    }else if(display){
      if(input.action==="delete"){
        // Legacy display records do not track historical usage reliably. Preserve them.
        throw new Error("Display history cannot be verified. Retire this display instead.");
      }
      await tx.update(appMetadata).set({value:JSON.stringify({...display.d,status:input.action==="retire"?"retired":"active",physicalBoardId:null,updatedAt:now}),updatedAt:now}).where(eq(appMetadata.key,display.row.key));
    }
    return {ok:true,action:input.action};
  });
}
