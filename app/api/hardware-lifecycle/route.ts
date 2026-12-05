import { getRequestSession } from "@/lib/auth/server";
import { changeHardwareLifecycle } from "@/lib/db/repositories/hardwareLifecycle";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getRequestSession(request);
 if(!session?.user)return Response.json({error:"Sign in required."},{status:401});
 try{
 const body=await request.json();
 if(!["board","scorer","display"].includes(body.kind)||!["retire","restore","delete"].includes(body.action)||typeof body.id!=="string"||typeof body.venueId!=="string")return Response.json({error:"Invalid hardware action."},{status:400});
 return Response.json(await changeHardwareLifecycle({kind:body.kind,action:body.action,id:body.id,venueId:body.venueId,userId:session.user.id}));
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Hardware action failed."},{status:409});}
}
