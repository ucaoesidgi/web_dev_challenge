// Supabase Edge Function. Configurez VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT dans les secrets du projet Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type"};
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try{
  const auth=req.headers.get("Authorization")||"";
  const supabase=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:userErr}=await supabase.auth.getUser();if(userErr||!user)return new Response("Unauthorized",{status:401,headers:cors});
  const {data:admin}=await supabase.from("admin_users").select("user_id").eq("user_id",user.id).maybeSingle();
  if(!admin)return new Response("Forbidden",{status:403,headers:cors});
  const {project_id}=await req.json();
  const {data:project,error}=await supabase.from("projects").select("id,title,status").eq("id",project_id).single();
  if(error||!project||project.status!=="published")return new Response("Published project not found",{status:404,headers:cors});
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")!,Deno.env.get("VAPID_PUBLIC_KEY")!,Deno.env.get("VAPID_PRIVATE_KEY")!);
  const {data:subs}=await supabase.from("push_subscriptions").select("id,subscription");
  const results=await Promise.all((subs||[]).map(async s=>{try{await webpush.sendNotification(s.subscription,JSON.stringify({title:"Nouveau projet : "+project.title,body:"Un nouveau projet vient d’être publié sur le Dev Web Challenge.",url:Deno.env.get("SITE_URL")||"/"}));return null}catch(e){if(e.statusCode===404||e.statusCode===410)await supabase.from("push_subscriptions").delete().eq("id",s.id);return String(e)}}));
  return new Response(JSON.stringify({sent:(results||[]).filter(x=>x===null).length}),{headers:{...cors,"Content-Type":"application/json"}});
 }catch(e){return new Response(JSON.stringify({error:String(e)}),{status:500,headers:{...cors,"Content-Type":"application/json"}})}
});