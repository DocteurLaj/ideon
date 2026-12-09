# Ideon

Une bibliothèque personnelle d’idées de projets, avec une sélection des idées à développer et un océan de projets publiés par leurs auteurs.

## Développement

Node.js 22.12+ ou 24, puis :

```sh
npm ci
npm run dev
```

L’interface est accessible sur `http://127.0.0.1:5173`. Sans configuration Supabase, une démo locale utilise IndexedDB ; ses données restent dans le navigateur et ne sont pas transférées automatiquement dans un compte.

## Supabase

Le projet **Ideon** est déployé en Irlande (`eu-west-1`) : [tableau de bord](https://supabase.com/dashboard/project/mluxqztlvgrfcnwukeci). Son API est `https://mluxqztlvgrfcnwukeci.supabase.co/rest/v1/`. La configuration locale est dans `.env.local`, ignoré par Git. La migration initiale a déjà été appliquée le 5 décembre 2026 via l’éditeur SQL ; ne pas la réexécuter sur ce projet. Voir `supabase/deployment.json`.

Pour installer une **autre instance** :

1. Créer un projet Supabase dédié à Ideon.
2. Appliquer les fichiers de `supabase/migrations/` dans l’ordre de leur nom, chacun une seule fois.
3. Copier `.env.example` dans `.env.local` et renseigner l’URL du projet et sa clé **publishable** (ou sa clé publique historique `anon`). Ne jamais placer une clé `service_role` ou une clé secrète dans une variable `VITE_*`.
4. Définir `VITE_AUTH_REDIRECT_URL` vers l’origine publique de l’application (par défaut `https://ideon-amber.vercel.app`) afin que les liens de confirmation et de récupération reviennent toujours sur le site hébergé, même pendant un essai local. Dans Authentication → URL Configuration, autoriser cette origine et, pour le développement, `http://127.0.0.1:5173/`. Configurer l’envoi d’e-mails pour un usage réel.
5. Redémarrer Vite. L’application présente alors la connexion, l’inscription et la récupération de mot de passe.

L’API REST est fournie par Supabase sous `https://<project-ref>.supabase.co/rest/v1/`. Les tables `projects` et `project_resources` sont accessibles avec une session utilisateur et des règles RLS par propriétaire. Retenir une idée change `retained` et conserve la même ligne dans la bibliothèque.

Le bucket privé `project-assets` contient les logos et documents sous `<user-id>/<project-id>/<random-id>-<filename>`. Les images acceptées sont PNG, JPEG et WebP (5 Mo) ; les documents PDF, TXT et DOCX (10 Mo). Les règles de stockage limitent les écritures au propriétaire et vérifient l’existence du projet lors de l’envoi. La lecture publique est autorisée seulement pour les fichiers actuellement attachés à un projet publié. Les objets orphelins restent privés.

## Océan public

La migration `20261205000200_public_ocean.sql` a été appliquée le 6 décembre 2026. Les projets existants et nouveaux sont privés par défaut (`is_public = false`). Depuis sa fiche, l’auteur choisit **Mettre dans l’océan**, puis confirme la publication de la présentation **et de tous les documents et liens**. Les modifications et les nouvelles ressources d’un projet public sont publiques. **Retirer de l’océan** conserve le projet dans la bibliothèque et coupe les nouvelles lectures publiques.

La route `#ocean` est accessible sans compte : recherche sans accents, catégories et pagination. `#ocean/<id>` affiche une fiche publique et ses ressources. Les fonctions RPC `ocean_projects` et `ocean_resources` exposent uniquement les champs nécessaires, sans identifiant de propriétaire ni sélection personnelle. Les tables restent protégées par les politiques de propriétaire ; les visiteurs ne peuvent rien modifier. Ces fonctions en `security definer` ont un `search_path` vide et filtrent systématiquement sur `is_public`.

L’interface génère des liens de fichiers de 60 secondes dans l’océan, contre 10 minutes dans l’espace personnel. Après retrait, les liens déjà générés restent utilisables jusqu’à expiration ; une copie déjà téléchargée ne peut pas être récupérée. Le mode démonstration possède un océan local distinct, jamais publié sur Supabase.

## Description enrichie

La description d’un projet s’écrit dans un mini éditeur (Tiptap) : titres, paragraphes, gras/italique/souligné/barré, listes, citations, séparateurs, liens, couleurs d’une palette fixe et images. Le document est enregistré en JSON dans `projects.description_doc` ; `description` garde le texte brut pour la recherche et les cartes. Les anciennes descriptions s’affichent telles quelles.

Le contenu est nettoyé à l’enregistrement et à l’affichage (`src/rich-text.ts`) : seuls les éléments connus sont gardés, les liens doivent être HTTP(S), les couleurs appartenir à la palette, et une image n’est conservée que par son chemin privé `<auteur>/<projet>/inline/<fichier>`. Son adresse temporaire est recalculée à chaque affichage. Les images ajoutées sont envoyées seulement à l’enregistrement ; celles retirées de la description sont supprimées du stockage. Elles deviennent publiques avec le projet lorsqu’il est dans l’océan.

## Espaces privés

Un utilisateur crée un espace (nom et logo modifiables) et invite des collaborateurs par e-mail. L’invitation est enregistrée, puis l’Edge Function `space-invite-email` envoie l’e-mail avec l’envoi configuré dans Supabase Auth (elle vérifie d’abord que l’appelant gère l’espace ; la clé serveur ne quitte jamais Supabase) :

- adresse sans compte : e-mail **Invite user**. En ouvrant le lien, la personne choisit son mot de passe puis arrive sur l’invitation ;
- compte existant : e-mail **Magic Link**, qui la connecte et ouvre l’invitation.

Le lien revient sur `https://ideon-amber.vercel.app/?invitation=<id>` : ajouter `https://ideon-amber.vercel.app/**` dans Authentication → URL Configuration → Redirect URLs (sinon la personne arrive sur l’accueil et retrouve l’invitation dans « Mes espaces privés »). Les modèles **Invite user** et **Magic Link** se traduisent dans Authentication → Emails ; le modèle d’invitation peut afficher `{{ .Data.ideon_space }}` (nom de l’espace) et `{{ .Data.ideon_invited_by }}`. Si l’envoi échoue, l’invitation reste valable et son lien peut être copié ou l’e-mail renvoyé depuis les réglages de l’espace. En démo, aucun e-mail n’est envoyé.

Chaque membre a un rôle prédéfini (Lecteur, Contributeur, Éditeur, Administrateur) et des droits ajustables un par un : ajouter des projets, modifier tous les projets, retenir, repêcher depuis l’océan, publier dans l’océan, gérer l’espace et les membres. Le créateur a tous les droits ; lui seul peut supprimer l’espace, et personne ne peut modifier ou retirer son rôle. L’auteur d’un projet peut toujours le modifier et le déplacer entre sa bibliothèque et ses espaces. Dans un espace, « Retenu » est une sélection partagée par l’équipe.

**Repêcher** ajoute un projet public de l’océan à un espace (onglet « Repêchés »), sans le copier. Si l’auteur le retire de l’océan, il disparaît aussi des espaces. Cela remplace l’ancienne sélection commune à tous les comptes (`company_picks`), supprimée par la migration.

Tout est vérifié par la base, pas seulement par l’interface : règles RLS fondées sur `ideon_space_can`, déclencheur `ideon_guard_project_update` pour les droits fins, droits de colonne (le créateur d’un espace ou l’auteur d’un projet ne peuvent pas être changés), et stockage ouvert aux seuls membres. La migration `20261209000100_private_spaces.sql` a été appliquée sur Supabase le 9 décembre 2026.

Les suppressions en base précèdent le nettoyage des fichiers : si celui-ci échoue, l’application signale le problème. En production, prévoir un nettoyage périodique des fichiers orphelins, notamment après suppression d’un compte.

## Vérification

```sh
npm test
npm run build
npm run check:api
```

Les tests PostgreSQL locaux utilisent PGlite avec les rôles et fonctions Auth/Storage simulés. Ils vérifient les contraintes et politiques de la migration. Ils ne remplacent pas les essais d’authentification, d’envoi et de téléchargement sur le projet Supabase déployé.

Vérifications effectuées sur l’instance hébergée : RLS activé et quatre politiques par table ; stockage privé ; refus HTTP 401 des deux tables sans session ; connexion par e-mail activée avec confirmation obligatoire. Une transaction annulée a vérifié la création, la lecture, la sélection et l’ajout d’un lien par le propriétaire, puis le refus des lectures, modifications et ressources depuis un autre compte. Aucun compte de test n’a été conservé.

Les parcours d’interface ont été vérifiés en démo locale, y compris l’ajout/téléchargement d’un document, la persistance après rechargement et l’affichage mobile. Un essai de bout en bout avec un vrai compte confirmé et des fichiers Supabase reste à faire. L’utilisateur crée son compte depuis **Créer un compte** puis confirme son e-mail. Le compte de l’application est distinct du compte du tableau de bord Supabase.

L’océan a aussi été vérifié via son API anonyme et une transaction PostgreSQL annulée sur Supabase : confidentialité initiale, publication, recherche, ressources, autorisation du logo et retrait. Les 19 tests locaux incluent l’interdiction de publication par un autre compte, les fichiers non attachés et la pagination. Le parcours publication → recherche → fiche publique → retrait a été vérifié dans l’interface en démo locale.

## Hébergement de l’interface

`npm run build` produit `dist/`, déployable sur un hébergement statique HTTPS. Définir les deux variables publiques Supabase au moment du build, puis autoriser cette origine dans les URL de retour Auth. Les routes utilisent des fragments (`#projects`, `#retained`, etc.). Supabase héberge la base, l’authentification, le stockage et l’API ; aucun serveur applicatif supplémentaire n’est nécessaire pour ces opérations.
