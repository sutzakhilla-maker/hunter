import { NextRequest, NextResponse } from "next/server";
import { splitActivity } from "../../../lib/activity";
import { discover } from "../../../lib/discover";
import { hasSession } from "../../../lib/auth";
import { wakeCodespace } from "../../../lib/codespace";
import { linkJob, saveExchange } from "../../../lib/memory";

export const runtime = "nodejs";
export const maxDuration = 60;

const HELP = `Use natural language for research and analysis. Optional commands:
 /find <topic> [@ecosystem]  search public sources
 /audit <target> <instruction>  run a local audit
 /jobs  list recent audit jobs
 /report <job id>  show a job's report`;

async function db(path: string, method = "GET", body?: unknown) {
  const url=process.env.SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.");
  const r=await fetch(`${url.replace(/\/$/,"")}/rest/v1/${path}`,{method,cache:"no-store",
    headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json",Prefer:"return=representation"},
    body:body===undefined?undefined:JSON.stringify(body)});
  if(!r.ok) throw new Error(`Hunter storage returned ${r.status}. Apply the required Supabase migrations.`);
  return r.json();
}
async function run(text: string): Promise<{reply:string; job?:{id:string;target:string;status:string}}> {
  const [cmd,...rest]=text.trim().split(/\s+/);
  if(cmd==="/find"){
    const tag=rest.find(w=>w.startsWith("@"));
    const topic=rest.filter(w=>w!==tag).join(" ").slice(0,120);
    return {reply:topic?await discover(topic,tag?tag.slice(1).toLowerCase():"all"):HELP};
  }
  if(cmd==="/audit"){
    const [target,...words]=rest, instruction=words.join(" ");
    if(!/^[A-Za-z0-9_-]{1,48}$/.test(target||"")||!instruction||instruction.length>500) return {reply:HELP};
    const [job]=await db("hunter_jobs","POST",{target_name:target,instruction,status:"queued",access_grant_type:"once"});
    try{ await wakeCodespace(); }catch{ /* The job stays queued. */ }
    return {reply:`Queued job ${job.id.slice(0,8)} for a local audit of targets/${target}.`,job:{id:job.id,target,status:"queued"}};
  }
  if(cmd==="/jobs"||cmd==="/report"){
    const jobs:any[]=await db("hunter_jobs?order=created_at.desc&limit=20");
    if(cmd==="/jobs") return {reply:jobs.map(j=>`${j.id.slice(0,8)}  ${j.status}  ${j.target_name}: ${j.instruction}`).join("\n")||"No jobs yet."};
    const job=rest[0]&&jobs.find(j=>j.id.startsWith(rest[0]));
    if(!job) return {reply:"No recent job with that id. Try /jobs."};
    const {report,steps}=splitActivity(job.result);
    if(job.status!=="done") return {reply:`${job.status}\n\n${report||steps[steps.length-1]||"No report yet."}`};
    return {reply:`${report||"No report."}\n\nReview findings before disclosure or action.`};
  }
  return {reply:HELP};
}
export async function POST(req:NextRequest){
  if(!(await hasSession())) return NextResponse.json({error:"Your session has expired. Sign in again."},{status:401});
  try{
    const {text,conversationId}=await req.json();
    if(typeof text!=="string"||text.length>700) return NextResponse.json({error:"Command too long."},{status:400});
    const result=await run(text);
    let saved:string|null=typeof conversationId==="string"?conversationId:null;
    if(result.job){
      try{ saved=await saveExchange(saved,text,result.reply); await linkJob(result.job.id,saved); }catch{ /* The job stays queued. */ }
    }
    return NextResponse.json({...result,conversationId:saved});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Command failed."},{status:500});}
}
