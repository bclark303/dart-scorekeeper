"use client";
import { useEffect,useRef,useState } from "react";
import { usePathname } from "next/navigation";
type Device={kind:"scorer"|"display";id:string;name:string;boardName:string|null;venueName:string|null};
export default function HardwareIdentification(){
 const path=usePathname();
 const [device,setDevice]=useState<Device|null>(null);
 const [visible,setVisible]=useState(false);
 const [info,setInfo]=useState(false);
 const seen=useRef("");
 useEffect(()=>{
   const eligible=path==="/board-device"||path==="/board-display"||(path==="/casual"&&new URLSearchParams(location.search).get("boardDevice")==="casual");
   if(!eligible)return;
   let stopped=false;let busy=false;let timer:ReturnType<typeof setTimeout>|undefined;
   async function poll(){
     const token=localStorage.getItem(path==="/board-display"?"dart-scorekeeper:display-credential":"dart-scorekeeper:board-device-key");
     if(!token){setDevice(null);setVisible(false);return;}
     if(busy)return;busy=true;
     try{
       const headers={Authorization:`Bearer ${token}`};
       const response=await fetch("/api/hardware-identify",{headers,cache:"no-store"});
       if(!response.ok)return;
       const result=await response.json() as {device:Device;command:{id:string;expiresAt:number}|null};
       if(stopped)return;
       setDevice(result.device);
       if(result.command&&result.command.expiresAt>Date.now()&&seen.current!==result.command.id){
         seen.current=result.command.id;setVisible(true);
         clearTimeout(timer);timer=setTimeout(()=>setVisible(false),10000);
         await fetch("/api/hardware-identify",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({commandId:result.command.id})});
       }
     }catch{/* keep scoring independent of identification */}finally{busy=false;}
   }
   void poll();const interval=setInterval(()=>void poll(),5000);
   return()=>{stopped=true;clearInterval(interval);clearTimeout(timer);};
 },[path]);
 if(!device||!["/board-device","/board-display","/casual"].includes(path))return null;
 return <>
  <button type="button" className="fixed bottom-1 left-1 z-40 rounded bg-slate-800 px-2 py-1 text-xs text-white opacity-80" onClick={()=>setInfo(v=>!v)} aria-label="Device information">{device.kind==="display"?"DSP":"PAD"}-{device.id.slice(0,8).toUpperCase()}</button>
  {(visible||info)&&<aside role="status" className={device.kind==="display"?"pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center bg-blue-950/95 p-5 text-center text-white":"pointer-events-none fixed top-2 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-2xl border-2 border-cyan-300 bg-blue-950 p-4 text-center text-white shadow-xl"}>
   <p className="text-sm font-bold uppercase tracking-widest">Device identification</p>
   <p className="break-all text-3xl font-black">{device.kind==="display"?"DSP":"PAD"}-{device.id.slice(0,8).toUpperCase()}</p>
   <p className="text-xl font-bold">{device.name}</p><p>{device.venueName??""} · {device.boardName??"Unassigned"}</p>
   <button type="button" className="pointer-events-auto mt-2 rounded border px-3 py-1" onClick={()=>{setVisible(false);setInfo(false);}}>Dismiss</button>
  </aside>}
 </>;
}
