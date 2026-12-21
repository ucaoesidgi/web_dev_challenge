
# Dev Web Challenge — plateforme PWA

Plateforme de présentation des projets du Club de Développement : galerie publique, votes « J’aime », classement, PWA installable, notifications push et administration séparée.

## 1. Technologies
- HTML5, CSS3, JavaScript vanilla
- Supabase Auth, PostgreSQL et Row Level Security
- Progressive Web App (manifest + service worker)
- Supabase Edge Function + Web Push (VAPID)

## 2. Installation locale
1. Décompressez le ZIP.
2. Créez un projet sur https://supabase.com/.
3. Dans `config.js`, remplacez `SUPABASE_URL` et `SUPABASE_ANON_KEY` par les valeurs de **Project Settings > API**. La clé anon/publishable peut être utilisée côté navigateur. Ne mettez jamais la clé `service_role` dans ce fichier.
4. Ouvrez Supabase > SQL Editor et exécutez tout le fichier `supabase/schema.sql`.
5. Créez votre compte depuis la page d'accueil. Dans Supabase > Authentication > Users, copiez son UUID.
6. Dans SQL Editor, exécutez : `insert into public.admin_users(user_id) values ('VOTRE-UUID');`
7. Hébergez le dossier à la racine d'un site HTTPS (Netlify, Vercel ou autre). Pour tester localement, utilisez un serveur local, pas `file://` : par exemple l'extension Live Server de VS Code.

## 3. Utilisation
- Public : `https://votre-site/`
- Administration : `https://votre-site/admin/`
- L'admin se connecte avec son compte autorisé et publie les projets.
- Les visiteurs créent un compte / se connectent pour voter. Un compte ne peut voter qu'une fois par projet ; il peut retirer son vote.
- Le classement est calculé à partir du nombre de votes.
- L'admin peut enregistrer un brouillon ou publier immédiatement.

## 4. Notifications push (configuration nécessaire)
Les notifications web push exigent HTTPS (localhost accepté pour le développement), l'autorisation explicite du visiteur, et une configuration VAPID.
1. Générez une paire de clés VAPID avec un outil fiable tel que `web-push generate-vapid-keys` sur votre ordinateur.
2. Ajoutez la clé publique dans `config.js` (`VAPID_PUBLIC_KEY`).
3. Déployez la fonction `send-push` avec Supabase CLI : `supabase functions deploy send-push`.
4. Définissez les secrets de fonction : `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (ex. `mailto:admin@votre-domaine.tg`) et `SITE_URL` (URL HTTPS de la plateforme). Ne publiez jamais la clé privée.
5. Dans l'application, l'utilisateur doit se connecter puis activer les notifications. Pour cette première version, appelez `enablePush()` depuis la console du navigateur après connexion. Un bouton de réglage pourra être ajouté ensuite.
6. La fonction vérifie le rôle admin avant l'envoi. Les navigateurs peuvent limiter les notifications selon leurs réglages et les appareils.

## 5. Sécurité et limites à connaître
- L'espace admin est dans un dossier distinct et protégé par vérification de rôle côté serveur Supabase (RLS), pas simplement caché par l'interface.
- La clé publique Supabase est prévue pour le navigateur ; la sécurité repose sur les politiques RLS. Ne partagez jamais une clé `service_role`.
- La page admin ne doit pas être considérée comme secrète parce que son URL est séparée : c'est la table `admin_users` et les politiques SQL qui autorisent les actions.
- Les votes sont limités à un par compte et par projet. Un système de vote par compte ne peut pas empêcher totalement la création de plusieurs comptes.
- Hébergez impérativement en HTTPS pour l'installation PWA et les notifications sur les appareils.
- Ce ZIP est une base V1 prête à configurer, pas un service déjà connecté : les identifiants Supabase et les clés push doivent être fournis par le propriétaire du projet.

## 6. Calendrier éditorial proposé
- Mercredi : dépôt / publication du projet dans l'espace admin.
- Jeudi : présentation du projet au club et partage du lien de la plateforme.
- La galerie conserve les projets publiés et leur classement.
#
