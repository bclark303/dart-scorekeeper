"use client";
import { useCallback, useEffect, useState } from "react";
import type { LeagueMatchSummary,LeagueMatchTeamSummary } from "@/lib/league/matchContracts";
import { getCheckoutSuggestion } from "@/lib/scoring";
import { getDartLabel } from "@/lib/darts";
type Enrollment = { requestId: string; verifier: string; pin: string; expiresAt: number };
type Connection = { display: { id: string; name: string; boardNumber: number|null; boardName: string|null }; assignment: { gameNightName: string; roundNumber?: number } | null; match: LeagueMatchSummary | null };
const ENROLL_KEY = "dart-scorekeeper:display-enrollment";
const TOKEN_KEY = "dart-scorekeeper:display-credential";
function TeamChalkboard({team,match}:{team:LeagueMatchTeamSummary;match:LeagueMatchSummary}){
  const active=match.status==="active"&&match.currentTeamId===team.id;
  const checkout=match.status==="active"&&team.score>0&&match.finishRule==="double"?getCheckoutSuggestion(team.score):null;
  return <section className={`flex min-w-0 flex-col rounded-2xl border-4 p-3 sm:p-5 ${active?"border-emerald-300 bg-[#152d24]":"border-slate-600 bg-[#172722]"}`}>
    <div className="flex items-center justify-between gap-2"><h2 className="text-xl font-black sm:text-3xl">{team.name}</h2><span className="text-sm text-emerald-100">Legs: {team.legsWon}</span></div>
    <div className="my-2 text-center text-[clamp(3rem,9vw,8rem)] font-black leading-none tabular-nums">{team.score}</div>
    <div className="min-h-9 text-center text-xl font-black text-amber-200">{checkout?`CHECKOUT: ${checkout}`:match.finishRule==="straight"&&team.score>0&&team.score<=180&&match.status==="active"?`Straight out · ${team.score} remaining`:""}</div>
    <div className="mt-2 border-t border-white/30 pt-2 font-mono">
      <div className="grid grid-cols-[minmax(0,1.2fr)_repeat(3,minmax(0,1fr))] items-center gap-1 border-b border-white/30 pb-2 text-center text-xs font-bold uppercase tracking-wide text-emerald-100 sm:text-sm"><span className="text-left">Player</span><span>Latest</span><span>Previous</span><span>Third</span></div>
      {team.members.map(member=>{
        const turns=match.turns.filter(t=>t.teamId===team.id&&t.teamMemberId===member.id).slice().sort((a,b)=>b.turnIndex-a.turnIndex).slice(0,3);
        const throwing=active&&match.currentMemberId===member.id;
        return <div key={member.id} className={`grid grid-cols-[minmax(0,1.2fr)_repeat(3,minmax(0,1fr))] items-center gap-1 border-b border-dashed border-white/25 py-2 ${throwing?"bg-emerald-700/40":""}`}>
          <div className="break-words text-sm font-bold sm:text-lg">{throwing?"▶ ":""}{member.displayName}{member.isDummy&&<div className="text-xs text-amber-200">{team.score<=100?"DUMMY · OFF":"DUMMY"}</div>}</div>
          {[0,1,2].map(index=>{const turn=turns[index];return <div key={index} className="min-w-0 text-center">
            {turn?<><div className={`text-xl font-black tabular-nums sm:text-3xl ${turn.isBust?"text-red-300 line-through":turn.isCheckout?"text-amber-200":"text-white"}`}>{turn.scoreEntered}</div>
            <div className="text-[10px] leading-tight text-emerald-100 sm:text-xs">{turn.isBust?"BUST":turn.isCheckout?"CHECKOUT":turn.isDummy?"AUTO":turn.darts.length?turn.darts.map(d=>d.segment==="miss"?"×":d.segment==="outer-bull"?"25":getDartLabel(d)).join(" "):"Total entry"}</div></>:<span className="text-white/30">—</span>}
          </div>})}
        </div>;
      })}
    </div>
  </section>;
}
export default function BoardDisplayPage() {
  const [enrollment,setEnrollment] = useState<Enrollment | null>(null);
  const [token,setToken] = useState("");
  const [connection,setConnection] = useState<Connection | null>(null);
  const [error,setError] = useState("");
  const [stale,setStale] = useState(false);
  useEffect(() => {
    setToken(localStorage.getItem(TOKEN_KEY) ?? "");
    const raw = localStorage.getItem(ENROLL_KEY);
    if(raw) { try { setEnrollment(JSON.parse(raw) as Enrollment); } catch { localStorage.removeItem(ENROLL_KEY); } }
  },[]);
  const refresh = useCallback(async () => {
    try {
      if (token) {
        const response = await fetch("/api/display-device", { cache:"no-store", headers: { Authorization: `Bearer ${token}` } });
        if(response.status===401) {localStorage.removeItem(TOKEN_KEY);setToken("");setConnection(null);return;}
        if(!response.ok) throw new Error("Display service unavailable.");
        setConnection(await response.json() as Connection);setStale(false);setError("");return;
      }
      if(enrollment && enrollment.expiresAt>Date.now()) {
        const response=await fetch(`/api/display-enrollment?requestId=${encodeURIComponent(enrollment.requestId)}`,{cache:"no-store",headers:{"x-display-verifier":enrollment.verifier}});
        if(response.ok) {
          const result=await response.json() as {status:string;credential?:string};
          if(result.status==="paired" && result.credential) {
            localStorage.setItem(TOKEN_KEY,result.credential);localStorage.removeItem(ENROLL_KEY);
            setToken(result.credential);setEnrollment(null);setError("");
          }
          return;
        }
      }
      const response=await fetch("/api/display-enrollment",{method:"POST"});
      if(!response.ok)throw new Error("Could not create pairing PIN.");
      const result=await response.json() as Enrollment;
      localStorage.setItem(ENROLL_KEY,JSON.stringify(result));setEnrollment(result);setError("");
    } catch (cause) {setStale(true);setError(cause instanceof Error?cause.message:"Connection lost");}
  },[token,enrollment]);
  useEffect(()=>{const t=setTimeout(()=>void refresh(),0);const i=setInterval(()=>void refresh(),3000);return()=>{clearTimeout(t);clearInterval(i);};},[refresh]);
  const match=connection?.match;
  return <main className="flex min-h-screen flex-col bg-slate-950 p-3 text-white sm:p-5">
    {stale && <div role="alert" className="rounded-xl bg-amber-900 p-4 text-center text-2xl font-black">CONNECTION LOST — SCORES MAY BE STALE</div>}
    {error && !connection && <div role="alert" className="text-center text-amber-300">{error}</div>}
    {!token ? <section className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
      <h1 className="text-4xl font-black">PAIR THIS BOARD DISPLAY</h1>
      <p className="text-2xl">In League Manager, choose Pair Display and enter this code:</p>
      <div className="rounded-3xl border-4 border-emerald-400 px-12 py-8 font-mono text-7xl font-black tracking-widest">{enrollment?.pin ?? "······"}</div>
      <p className="text-lg text-slate-300">Code expires in five minutes. The display will connect automatically.</p>
    </section> : <>
      <header className="flex items-center justify-between border-b border-slate-600 pb-4"><h1 className="text-5xl font-black">BOARD {connection?.display.boardNumber ?? "—"}</h1><div className="text-right text-xl">{connection?.assignment?.gameNightName ?? "Waiting for game night"}<p className="text-sm text-slate-300">{connection?.assignment?.roundNumber ? `Round ${connection.assignment.roundNumber}` : "No active match"}</p></div></header>
      {match ? <><div className="mt-3 grid flex-1 grid-cols-2 gap-3">
        {[match.teamA,match.teamB].map(team=><TeamChalkboard key={team.id} team={team} match={match}/>)}
        </div><footer className="mt-3 rounded-xl bg-emerald-950 p-3 text-center text-2xl font-black">{match.status==="active" ? `NOW THROWING: ${match.currentMemberName ?? "—"}` : match.status==="completed"?"MATCH COMPLETE":"MATCH READY"}</footer></> :
        <section className="flex flex-1 items-center justify-center text-4xl font-black">Waiting for a match assignment</section>}
    </>}
  </main>;
}
