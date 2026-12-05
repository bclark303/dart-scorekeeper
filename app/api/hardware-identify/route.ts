import { getRequestSession } from "@/lib/auth/server";
import { authenticateBoardDeviceCredential } from "@/lib/db/repositories/boardDevices";
import { authenticateDisplayCredential } from "@/lib/db/repositories/displayEnrollment";
import { getIdentification, acknowledgeIdentification, requestIdentification, identificationStatus } from "@/lib/db/repositories/deviceIdentification";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function device(request:Request) {
  const token=/^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization")??"")?.[1]??"";
  if(token.startsWith("dsk_")) {
    const d=await authenticateBoardDeviceCredential(token);
    return {kind:"scorer" as const,id:d.id,name:d.name,boardName:d.boardName,venueName:d.venueName};
  }
  if(token.startsWith("dsd_")) {
    const {device:d,boardName,venueName}=await authenticateDisplayCredential(token);
    return {kind:"display" as const,id:d.id,name:d.name,boardName,venueName};
  }
  throw new Error("Invalid device credential.");
}
export async function GET(request:Request) {
  try {
    if(request.headers.has("authorization")){
      const d=await device(request);
      return json({device:d,command:await getIdentification(d.kind,d.id)});
    }
    const session=await getRequestSession(request);
    if(!session?.user)return json({error:"Authentication required."},401);
    const p=new URL(request.url).searchParams;
    return json({devices:await identificationStatus(session.user.id,p.get("venueId")??"",p.get("commandId")??"")});
  }catch{return json({error:"Identification unavailable or access denied."},403);}
}
export async function POST(request:Request) {
  try {
    const input=await request.json();
    if(request.headers.has("authorization")){
      const d=await device(request);
      if(typeof input.commandId!=="string")return json({error:"Command ID required."},400);
      await acknowledgeIdentification(d.kind,d.id,input.commandId);
      return json({ok:true});
    }
    const session=await getRequestSession(request);
    if(!session?.user)return json({error:"Authentication required."},401);
    if(!["scorer","display","all"].includes(input.kind)||typeof input.venueId!=="string")return json({error:"Invalid target."},400);
    return json(await requestIdentification(session.user.id,input.venueId,input.kind,input.id));
  }catch{return json({error:"Could not identify device; check venue access and device status."},400);}
}
