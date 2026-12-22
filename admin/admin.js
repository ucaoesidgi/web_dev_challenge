
const c = window.APP_CONFIG;

const ready =
  c?.SUPABASE_URL?.startsWith("https://") &&
  !c.SUPABASE_URL.includes("VOTRE-PROJET") &&
  c.SUPABASE_ANON_KEY &&
  !c.SUPABASE_ANON_KEY.includes("VOTRE_CLE");

const db = ready
  ? supabase.createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY)
  : null;

const el = (id) => document.getElementById(id);

let user = null;
let adminChannel = null;
let installPrompt = null;

// =====================================================
// INSTALLATION PWA
// =====================================================

if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      await navigator.serviceWorker.register("./sw-admin.js");
      console.log("Service Worker Admin enregistré.");
    } catch (error) {
      console.error("Erreur Service Worker :", error);
    }
  });
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;

  const installBtn = el("installAdminBtn");

  if (installBtn) {
    installBtn.hidden = false;
  }
});

el("installAdminBtn")?.addEventListener("click", async () => {
  if (!installPrompt) {
    alert(
      "Pour installer l'application, ouvrez le menu de votre navigateur puis choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil »."
    );
    return;
  }

  installPrompt.prompt();

  const result = await installPrompt.userChoice;

  if (result.outcome === "accepted") {
    el("installAdminBtn").hidden = true;
  }

  installPrompt = null;
});

window.addEventListener("appinstalled", () => {
  const installBtn = el("installAdminBtn");

  if (installBtn) {
    installBtn.hidden = true;
  }

  console.log("Application Admin installée.");
});

// =====================================================
// CONNEXION ET AUTHENTIFICATION
// =====================================================

async function init() {
  if (!db) {
    el("loginMsg").textContent = "Configurez ../config.js.";
    return;
  }

  const { data, error } = await db.auth.getSession();

  if (error) {
    el("loginMsg").textContent = error.message;
    return;
  }

  user = data.session?.user || null;

  await checkAdmin();

  db.auth.onAuthStateChange((_event, session) => {
    user = session?.user || null;

    if (!user) {
      stopAdminRealtime();
      el("loginPanel").classList.remove("hidden");
      el("dashboard").classList.add("hidden");
    }
  });
}

async function checkAdmin() {
  if (!user) {
    stopAdminRealtime();
    el("loginPanel").classList.remove("hidden");
    el("dashboard").classList.add("hidden");
    return;
  }

  const { data, error } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) {
    el("loginMsg").textContent =
      "Ce compte ne possède pas le rôle administrateur.";

    await db.auth.signOut();

    user = null;

    el("loginPanel").classList.remove("hidden");
    el("dashboard").classList.add("hidden");

    return;
  }

  el("loginPanel").classList.add("hidden");
  el("dashboard").classList.remove("hidden");

  await loadProjects();
  createActivityPanel();
  await loadAdminEvents();
  startAdminRealtime();
}

el("loginForm").onsubmit = async (e) => {
  e.preventDefault();

  const { data, error } = await db.auth.signInWithPassword({
    email: el("email").value,
    password: el("password").value,
  });

  el("loginMsg").textContent = error?.message || "";

  if (data?.user) {
    user = data.user;
    await checkAdmin();
  }
};

el("logout").onclick = async () => {
  if (db) {
    await db.auth.signOut();
  }

  user = null;
  stopAdminRealtime();

  await checkAdmin();
};

// =====================================================
// PUBLICATION DES PROJETS
// =====================================================

el("projectForm").onsubmit = async (e) => {
  e.preventDefault();

  if (!user) return;

  const status = el("status").value;

  const payload = {
    title: el("title").value.trim(),
    team_name: el("team").value.trim(),
    category: el("category").value.trim(),
    description: el("description").value.trim(),
    project_url: el("url").value.trim() || null,
    image_url: el("image").value.trim() || null,
    status,
    created_by: user.id,
    published_at:
      status === "published" ? new Date().toISOString() : null,
  };

  const { data, error } = await db
    .from("projects")
    .insert(payload)
    .select()
    .single();

  if (error) {
    el("projectMsg").textContent = error.message;
    return;
  }

  el("projectMsg").textContent = "Projet enregistré.";

  e.target.reset();

  await loadProjects();
  await loadAdminEvents();

  if (payload.status === "published") {
    const { error: pushError } = await db.functions.invoke("send-push", {
      body: { project_id: data.id },
    });

    if (pushError) {
      el("projectMsg").textContent +=
        " (Notification publique non envoyée : vérifiez la configuration push.)";
    }
  }
};

// =====================================================
// LISTE DES PROJETS
// =====================================================

async function loadProjects() {
  const { data, error } = await db
    .from("projects")
    .select("id,title,status,vote_count,published_at")
    .order("created_at", { ascending: false });

  el("adminProjects").innerHTML = error
    ? safe(error.message)
    : (data || [])
        .map(
          (p) => `
            <div class="rank-row">
              <div>
                <b>${safe(p.title)}</b><br>
                <small>
                  ${safe(p.status)} · ${p.vote_count || 0} vote(s)
                </small>
              </div>

              <button
                class="like-btn"
                data-delete="${safe(p.id)}"
                type="button"
              >
                Supprimer
              </button>
            </div>
          `
        )
        .join("") || '<div class="empty">Aucun projet.</div>';
}

el("adminProjects").onclick = async (e) => {
  const b = e.target.closest("[data-delete]");

  if (!b || !confirm("Supprimer ce projet et ses votes ?")) return;

  const { error } = await db
    .from("projects")
    .delete()
    .eq("id", b.dataset.delete);

  if (error) {
    alert(error.message);
  } else {
    await loadProjects();
    await loadAdminEvents();
  }
};

// =====================================================
// PANNEAU DES ACTIVITÉS ADMIN
// =====================================================

function createActivityPanel() {
  if (el("adminActivity")) return;

  const panel = document.createElement("section");

  panel.id = "adminActivity";
  panel.className = "modal-card";
  panel.style.maxWidth = "720px";
  panel.style.marginTop = "25px";

  panel.innerHTML = `
    <h2>Activités de la plateforme</h2>

    <p class="muted">
      Inscriptions, publications et votes reçus.
    </p>

    <div id="adminEventList">
      Chargement des activités...
    </div>
  `;

  el("dashboard").appendChild(panel);
}

// =====================================================
// HISTORIQUE DES ÉVÉNEMENTS
// =====================================================

async function loadAdminEvents() {
  if (!user || !el("adminEventList")) return;

  const { data, error } = await db
    .from("admin_events")
    .select(
      "id,event_type,user_email,project_title,created_at,read_at"
    )
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    el("adminEventList").textContent =
      "Impossible de charger les activités : " + error.message;
    return;
  }

  if (!data || data.length === 0) {
    el("adminEventList").innerHTML =
      '<div class="empty">Aucune activité pour le moment.</div>';
    return;
  }

  el("adminEventList").innerHTML = data
    .map((event) => {
      let title = "Nouvelle activité";
      let detail = "";

      if (event.event_type === "signup") {
        title = "Nouvelle inscription";
        detail = event.user_email || "E-mail non disponible";
      }

      if (event.event_type === "project_published") {
        title = "Projet publié";
        detail = event.project_title || "Projet sans titre";
      }

      if (event.event_type === "vote") {
        title = "Nouveau vote";
        detail = event.project_title || "Projet non précisé";
      }

      const date = new Date(event.created_at).toLocaleString("fr-FR");

      return `
        <div class="rank-row">
          <div>
            <b>${safe(title)}</b><br>
            <small>${safe(detail)}</small><br>
            <small>${safe(date)}</small>
          </div>

          <span class="badge">
            ${event.read_at ? "Consulté" : "Nouveau"}
          </span>
        </div>
      `;
    })
    .join("");
}

// =====================================================
// NOTIFICATIONS EN TEMPS RÉEL SUPABASE
// =====================================================

function startAdminRealtime() {
  if (!db || !user) return;

  stopAdminRealtime();

  adminChannel = db
    .channel("admin-events-live")
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "admin_events",
      },
      async (payload) => {
        console.log("Nouvelle activité :", payload.new);

        await loadAdminEvents();

        if (payload.new.event_type === "signup") {
          alert("Nouvelle inscription sur Dev Web Challenge !");
        }

        if (payload.new.event_type === "project_published") {
          alert("Un nouveau projet vient d'être publié !");
        }

        if (payload.new.event_type === "vote") {
          alert("Un nouveau vote vient d'être enregistré !");
        }
      }
    )
    .subscribe((status) => {
      console.log("État Realtime Admin :", status);
    });
}

function stopAdminRealtime() {
  if (adminChannel && db) {
    db.removeChannel(adminChannel);
    adminChannel = null;
  }
}

// =====================================================
// SÉCURISATION DES TEXTES AFFICHÉS
// =====================================================

function safe(s = "") {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c]
  );
}

// =====================================================
// DÉMARRAGE
// =====================================================

init();
