# PUI — R2 Pédagogie

Interface du **Portail Universitaire Interactif** (module R2 — Pédagogie) :
page de connexion puis tableau de bord **étudiant** (`A1`) ou **enseignant**
(`A2`).

Stack : React 19, Vite, Tailwind CSS 4, Lucide React et `qrcode.react`.

## Démarrage

```bash
npm install
npm run dev
```

Build de production :

```bash
npm run build
npm run preview
```

## Comptes de démonstration

Mot de passe commun : `pui2026`.

| Rôle       | Matricule      |
| ---------- | -------------- |
| Étudiant   | `202331045892` |
| Enseignant | `ENS-2026-01`  |

La connexion est simulée (`src/Login.jsx`) et le rôle est porté par le champ
`role` de l'utilisateur (`A1` étudiant, `A2` enseignant). Une connexion réussie
ouvre le tableau de bord correspondant sans rechargement de page.

## État partagé

`src/AppData.jsx` expose un contexte (`AppDataProvider` / `useAppData`) partagé
par les deux rôles :

- absences par module ;
- annonces enseignantes ;
- ressources pédagogiques et historique de versions ;
- demandes de rattrapage.

Les actions de l'enseignant se répercutent immédiatement côté étudiant :
clôture d'appel → compteur d'absences, publication d'une annonce → bannière sur
l'accueil, dépôt d'une ressource → onglet `Ressources` de la promo/groupe ciblé.

## Espace étudiant (`src/Dashboard.jsx`)

- **Accueil `Aujourd'hui`** (vue par défaut) : programme du jour, prochaine
  séance, absences du prochain module, puis annonces des enseignants.
- Le logo `PUI — R2 Pédagogie` ramène toujours à l'accueil.
- **Barre fixe** : `Justificatifs`, `Emploi du temps`, `Ressources`, `Profil`.
- **Emploi du temps** : vue semaine (dimanche–jeudi, 08:00–17:30, pause
  12:30–13:00) et vue semestre, avec sélecteur de jour sous 1024 px.
- **Ressources** : documents filtrés par promo et groupe.

## Espace enseignant (`src/TeacherDashboard.jsx`)

- **Bandeau enseignant** : nom, département/grade, modules et volume horaire.
- **Accueil** (vue par défaut) : programme du jour, prochaine séance avec
  `Lancer l'appel`, formulaire et liste d'annonces, demande de rattrapage `N1`
  avec statuts `En attente` / `Validé`.
- **Barre fixe** : `Présences`, `Emploi du temps`, `Ressources`, `Profil`.
- **Présences** : sélecteur de séance, QR code dynamique (rotation toutes les
  30 s, compte à rebours `JetBrains Mono`, code de secours), simulation de scan,
  toggles présent/absent et clôture d'appel synchronisée avec l'état partagé.
- **Emploi du temps** : uniquement les séances de l'enseignant, vues semaine et
  semestre, badges `CM`/`TD`/`TP`, promo, groupe et salle.
- **Ressources** : dépôt d'un document (titre, module, promo, groupe, fichier
  validé), filtres promo/groupe, bouton `Nouvelle version` et historique
  dépliable.
- **Profil** : identité, modules assurés et déconnexion. Aucune saisie ni
  modification de notes : le suivi des notes reste exclusivement dans PROGRES.

## Design system

Flat Clean SaaS, sans aucune ombre (`shadow-*` / `box-shadow`) :

- fond `#F8FAFC`, cartes blanches, bordures `1px solid #E2E8F0` ;
- Night Blue `#0F172A`, accent `#2563EB` ;
- polices `Inter` (interface) et `JetBrains Mono` (QR codes, compte à rebours) ;
- interface française, responsive jusqu'à 360 px ;
- barre de navigation fixe avec `pb-24` pour ne jamais masquer le contenu.

## Personnalisation

- **Écran de connexion** : `src/Login.jsx` (comptes, textes, validation, états).
- **Tableau de bord étudiant** : `src/Dashboard.jsx`.
- **Tableau de bord enseignant** : `src/TeacherDashboard.jsx`.
- **Données partagées** : `src/AppData.jsx`.
- **Couleurs et polices** : tokens dans `src/index.css` et imports Google Fonts
  dans `index.html`.
- **Authentification** : remplacez `mockAuthenticate` par votre API, ou passez
  vos propres callbacks à `<Login />` :

```jsx
<Login
  onSubmit={async ({ matricule, password }) => {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matricule, password }),
    });
    if (!response.ok) throw new Error("INVALID_CREDENTIALS");
    return response.json();
  }}
  onSuccess={(user) => {
    // Navigation, stockage du jeton, etc.
    console.log(user);
  }}
/>
```

Sans `onSubmit`, la page utilise un faux appel réseau de 950 ms. Les erreurs
`INVALID_CREDENTIALS` affichent le message d'identifiants incorrects ; toute
autre erreur affiche un message générique.
