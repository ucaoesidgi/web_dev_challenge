const cfg = window.APP_CONFIG;
const configured =
  cfg?.SUPABASE_URL?.startsWith("https://") &&
  !cfg.SUPABASE_URL.includes("VOTRE-PROJET") &&
  cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_ANON_KEY.includes("VOTRE_CLE");
const sb = configured
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;
let currentUser = null,
  signup = false,
  projects = [];
const $ = (id) => document.getElementById(id);
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2600);
}
function escapeHTML(s = "") {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
async function load() {
  if (!sb) {
    $("projects").innerHTML =
      '<div class="empty">Configurez d’abord <b>config.js</b> et exécutez <b>supabase/schema.sql</b> (voir README).</div>';
    $("projectCount").textContent = "Configuration requise";
    return;
  }
  const { data, error } = await sb
    .from("projects")
    .select(
      "id,title,description,team_name,category,project_url,image_url,published_at,vote_count",
    )
    .eq("status", "published")
    .order("published_at", { ascending: false });
  if (error) {
    $("projects").innerHTML =
      '<div class="empty">Impossible de charger les projets. Vérifiez la configuration Supabase.</div>';
    return;
  }
  projects = data || [];
  $("projectCount").textContent = `${projects.length} projet(s) publié(s)`;
  const { data: votes } = currentUser
    ? await sb.from("votes").select("project_id").eq("user_id", currentUser.id)
    : { data: [] };
  const voted = new Set((votes || []).map((v) => v.project_id));
  $("projects").innerHTML = projects.length
    ? projects
        .map(
          (p) =>
            `<article class="project-card"><div class="project-cover">${p.image_url ? `<img src="${escapeHTML(p.image_url)}" alt="">` : "&lt;/&gt;"}</div><div class="project-body"><div class="eyebrow">${escapeHTML(p.category || "PROJET")}</div><h3>${escapeHTML(p.title)}</h3><p>${escapeHTML(p.description || "Aucune description disponible.")}</p><div class="project-meta">${escapeHTML(p.team_name || "Équipe du challenge")} · ${p.published_at ? new Date(p.published_at).toLocaleDateString("fr-FR") : ""}</div><div class="card-actions"><button class="like-btn ${voted.has(p.id) ? "liked" : ""}" data-vote="${p.id}">♥ ${p.vote_count || 0} J’aime</button>${p.project_url ? `<a class="project-link" href="${escapeHTML(p.project_url)}" target="_blank" rel="noopener">Voir le projet ↗</a>` : ""}</div></div></article>`,
        )
        .join("")
    : '<div class="empty">Aucun projet publié pour le moment. Revenez mercredi !</div>';
  $("ranking").innerHTML =
    projects
      .slice()
      .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0))
      .slice(0, 5)
      .map(
        (p, i) =>
          `<div class="rank-row"><div class="rank-left"><span class="rank-number">0${i + 1}</span><div><b>${escapeHTML(p.title)}</b><br><small>${escapeHTML(p.team_name || "Équipe")}</small></div></div><b>♥ ${p.vote_count || 0}</b></div>`,
      )
      .join("") ||
    '<div class="empty">Le classement apparaîtra avec les premiers projets.</div>';
}
async function vote(id) {
  if (!currentUser) {
    openAuth();
    toast("Connectez-vous pour voter.");
    return;
  }
  const { data: existing } = await sb
    .from("votes")
    .select("id")
    .eq("project_id", id)
    .eq("user_id", currentUser.id)
    .maybeSingle();
  if (existing) {
    const { error } = await sb.from("votes").delete().eq("id", existing.id);
    if (error) toast(error.message);
    else toast("Votre vote a été retiré.");
  } else {
    const { error } = await sb
      .from("votes")
      .insert({ project_id: id, user_id: currentUser.id });
    if (error)
      toast(
        error.message.includes("duplicate")
          ? "Vous avez déjà voté."
          : error.message,
      );
    else toast("Vote enregistré. Merci !");
  }
  await load();
}
function openAuth() {
  $("authModal").classList.remove("hidden");
}
function closeAuth() {
  $("authModal").classList.add("hidden");
}
$("authBtn").onclick = () => (currentUser ? signOut() : openAuth());
$("closeAuth").onclick = closeAuth;
$("toggleAuth").onclick = () => {
  signup = !signup;
  $("authTitle").textContent = signup ? "Créer un compte" : "Connexion";
  $("authSubmit").textContent = signup ? "Créer mon compte" : "Se connecter";
  $("toggleAuth").textContent = signup
    ? "J’ai déjà un compte"
    : "Créer un compte";
  $("authMessage").textContent = "";
};
$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!sb) return;
  const email = $("email").value,
    password = $("password").value;
  $("authMessage").textContent = "Traitement…";
  const result = signup
    ? await sb.auth.signUp({ email, password })
    : await sb.auth.signInWithPassword({ email, password });
  $("authMessage").textContent = result.error
    ? result.error.message
    : signup
      ? "Compte créé. Vérifiez votre e-mail si la confirmation est activée."
      : "Connexion réussie.";
  if (!result.error && !signup) closeAuth();
};
$("projects").addEventListener("click", (e) => {
  const b = e.target.closest("[data-vote]");
  if (b) vote(b.dataset.vote);
});
async function signOut() {
  await sb.auth.signOut();
  toast("Déconnexion effectuée.");
}
async function enablePush() {
  if (!sb || !currentUser) return toast("Connectez-vous d’abord.");
  if (!("serviceWorker" in navigator) || !("PushManager" in window))
    return toast("Notifications push non prises en charge par ce navigateur.");
  if (!cfg.VAPID_PUBLIC_KEY || cfg.VAPID_PUBLIC_KEY.includes("VOTRE_"))
    return toast("Configurez la clé VAPID dans config.js.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    return toast("Autorisation de notification refusée.");
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(cfg.VAPID_PUBLIC_KEY),
  });
  const { error } = await sb
    .from("push_subscriptions")
    .upsert(
      { user_id: currentUser.id, subscription: sub.toJSON() },
      { onConflict: "user_id,endpoint" },
    );
  toast(error ? "Enregistrement impossible." : "Notifications activées !");
}
function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
if (sb) {
  sb.auth.getSession().then(({ data }) => {
    currentUser = data.session?.user || null;
    refreshAuth();
    load();
  });
  sb.auth.onAuthStateChange((_e, session) => {
    currentUser = session?.user || null;
    refreshAuth();
    load();
  });
} else load();
function refreshAuth() {
  $("authBtn").textContent = currentUser ? "Déconnexion" : "Connexion";
}
if ("serviceWorker" in navigator)
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("./sw.js").catch(() => {}),
  );
// Accès possible depuis la console ou un futur bouton de profil : enablePush()
window.enablePush = enablePush;
