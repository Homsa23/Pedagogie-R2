# PUI — R2 Pédagogie

Portail Universitaire Interactif (PUI) de la faculté : emploi du temps,
assiduité par QR code, ressources pédagogiques, workflows d'exclusion et
transmission PROGRES.

- **Frontend** : React 19 + Vite + Tailwind CSS 4 (`Pedagogie-R2/`)
- **Backend** : Node.js + Express + Supabase (PostgreSQL), Firestore en option,
  avec repli JSON automatique (`backend/`)
- **Documentation API** : Swagger UI `http://localhost:8000/docs`
- **Spécification exportée** : [`docs/openapi.yaml`](./docs/openapi.yaml)

---

## 1. Démarrage rapide

Prérequis : **Node.js ≥ 20** et npm.

```bash
# 1. Installer les dépendances (racine + backend + frontend)
npm install
npm run install:all

# 2. Lancer les deux services (API :8000 + frontend :3000)
npm run dev
```

| Service | URL |
| --- | --- |
| Application | https://localhost:3000 (certificat auto-signé) |
| API REST | http://localhost:8000 |
| Swagger UI | http://localhost:8000/docs |
| OpenAPI YAML | http://localhost:8000/docs/openapi.yaml |

L'API s'amorce automatiquement au premier démarrage si la base est vide
(faculté, 2 départements, 3 groupes, ~30 étudiants, 8 enseignants, 6 modules,
10 salles dont `Salle S-10` en maintenance, EDT, absences, ressources, etc.).

```bash
# Amorçage manuel (idempotent : ne réécrit pas une base existante)
npm run seed

# Régénérer l'export de la spécification OpenAPI vers ./docs/openapi.yaml
npm run openapi
```

### Lancement séparé

```bash
npm run dev:backend    # http://localhost:8000
npm run dev:frontend   # https://localhost:3000
```

### Tester le scan QR depuis un téléphone

Le navigateur n'autorise la caméra qu'en HTTPS : le serveur de dev est donc
servi en HTTPS avec un certificat auto-signé, et le frontend appelle l'API via
le proxy Vite `/api` (même origine, pas de contenu mixte).

1. Lancez `npm run dev` sur le PC, puis relevez l'adresse **Network** affichée
   par Vite (ex. `https://10.151.61.133:3000`).
2. Sur le téléphone, connecté au **même réseau Wi-Fi**, ouvrez cette adresse.
3. Acceptez l'avertissement de certificat (« Paramètres avancés » →
   « Continuer vers le site »), connectez-vous en étudiant puis
   « Ouvrir la caméra ».

Pour revenir en HTTP : `DEV_HTTPS=false npm run dev:frontend`.

## 2. Comptes de démonstration

Mot de passe unique : **`demo1234`**

| Rôle | Matricule | Profil |
| --- | --- | --- |
| A1 | `202331045891` | Étudiant — Licence 3 · Groupe 1 |
| A1 | `202331045892` | Étudiant — Licence 3 · Groupe 2 |
| A1 | `202331045912` | Cherif Salima — étudiante endettée (dette de Licence 2 qui chevauche son EDT, RG-21) |
| A1 | `202331047001` | Brahimi Rayan — Licence 3 Mathématiques (2e département) |
| A1 | `202431048001` … `202431048016` | 16 étudiants de Licence 2 Informatique (Groupes 1 et 2), avec EDT, absences et relevé PROGRES |
| A2 | `ENS-2026-01` | Dr. Amine Benali — Enseignant (aucun vœu soumis : rattrapages bloqués jusqu'à l'étape 1) |
| A2 | `ENS-2026-09` | Dr. Nadia Khelifi — vœux en attente |
| A2 | `ENS-2026-10` | Pr. Rachid Meziane — vœux en attente |
| A2 | `ENS-2026-05` | Pr. Yacine Boudjema — enseignant permanent des départements Informatique et Mathématiques |
| N1 | `DEPT-2026-01` | Pr. Karim Mansouri — Chef du département Informatique |
| N1 | `DEPT-2026-02` | Pr. Leila Hamdi — Cheffe du département Mathématiques (ne voit que son département) |
| N2 | `FAC-2026-01` | Pr. Samira Boudiaf — Doyen |
| N3 | `REC-2026-01` | Pr. Abdelkader Belkacem — Recteur (supervision, lecture seule) |

Jeu de démonstration du CDC (§7), ajouté automatiquement au démarrage, y compris sur une base existante :

- **2 départements** isolés côté serveur : un chef ne voit et ne modifie que les niveaux, séances, absences, rattrapages et alertes de son département (`403` sinon) ; le doyen voit les deux.
- **3 étudiants endettés** : `202331045912` (chevauchement), `202331046003`, `202331046009`.
- **Historique d'appels sur 6 semaines** (Réseaux, matière comptée) : Khelifi Mehdi 4 absences, Mansouri Nadia 5 (préavis), Zerrouki Lila 6 (alerte chef) ; Boudjema Yacine 7 absences en *Communication professionnelle*, matière non comptée ; Ouali Sarah 6 dont 3 en CM.

> Astuce démonstration M3 : connectez-vous avec `202331045892` (Groupe 2),
> onglet **Ressources**, puis cliquez sur **« Tester l'accès direct »**. L'API
> renvoie `403` avec `Accès refusé : vous n'êtes pas inscrit à ce module` pour la
> ressource `res-1` réservée au Groupe 1.

## 3. Architecture

```
.
├── Pedagogie-R2/            # Frontend React/Vite
│   └── src/
│       ├── services/api.js  # Client HTTP centralisé (JWT, uploads, exports)
│       ├── i18n.jsx         # FR | AR | EN + RTL
│       ├── AppData.jsx      # État métier + synchronisation API
│       ├── Login.jsx        # Authentification (API + repli hors-ligne)
│       └── *Dashboard.jsx   # A1, A2, N1, N2, N3
├── backend/
│   ├── src/
│   │   ├── server.js        # Express, CORS, Swagger, erreurs
│   │   ├── db.js            # Supabase, Firestore ou JSON local
│   │   ├── supabase.js      # Stockage PostgreSQL (Supabase)
│   │   ├── seed.js          # Jeu de démonstration
│   │   ├── auth.js          # JWT + RBAC
│   │   ├── qr.js            # Jetons QR signés (60 s)
│   │   ├── upload.js        # Multer 20 Mo (PDF/PPT/MP4)
│   │   └── routes/          # Auth, EDT, présences, ressources, W3/W4...
│   ├── docs/openapi.yaml
│   └── data/db.json         # Généré au premier lancement (repli JSON)
├── docs/
│   ├── database-schema.md   # ERD Mermaid + règles RBAC
│   └── openapi.yaml         # Copie exportée de la spécification
├── docker-compose.yml
└── package.json
```

### Mode de stockage

1. **Supabase (PostgreSQL, recommandé)** : dans Supabase, *Project Settings →
   Database → Connection string* (URI, « Session pooler »), puis dans
   `backend/.env` :
   ```
   DATABASE_URL=postgresql://postgres.<ref>:<mot-de-passe>@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```
   Variante sans mot de passe de base : `SUPABASE_URL` + `SUPABASE_SECRET_KEY`
   (clé `sb_secret_…`, *Project Settings → API Keys* ; jamais la clé
   publishable) — exécuter alors une fois `backend/supabase/schema.sql` dans le
   *SQL Editor*.
   Au démarrage, le backend crée la table `pui_documents` (RLS activé : pas
   d'accès via l'API publique Supabase) et, si elle est vide, y importe
   `backend/data/db.json`. Les tests automatisés n'utilisent jamais cette base.
2. **Firestore** : définir `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` et
   `FIREBASE_PRIVATE_KEY` dans `backend/.env` (voir `.env.example`).
3. **Repli JSON** : sans ces variables, tout est persisté dans
   `backend/data/db.json`. Aucune configuration requise.

## 4. API — aperçu

Toutes les routes `/api/*` (hors `/api/auth/login` et `/api/health`) exigent
`Authorization: Bearer <JWT>`. Le contrôle RBAC est appliqué côté serveur.

| Domaine | Endpoints principaux |
| --- | --- |
| Auth | `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/demo-accounts` |
| EDT (M1/W1) | `GET/POST /api/sessions`, `PUT/DELETE /api/sessions/:id`, `POST /api/sessions/validate`, `POST /api/sessions/bulk`, `POST /api/sessions/publish` |
| Référentiels | `GET /api/levels`, `POST /api/levels`, `POST /api/levels/:id/groups`, `GET /api/rooms`, `PATCH /api/rooms/:code` |
| Présences (M2) | `POST /api/attendance/sessions/:id/qr`, `POST /api/attendance/scan`, `POST /api/attendance/sessions/:id/close`, `POST /api/absences/:id/review` |
| Ressources (M3) | `GET/POST /api/resources`, `POST /api/resources/:id/versions`, `GET /api/resources/:id/download` |
| W3/W4 | `GET/POST /api/exclusions`, `POST /api/exclusions/:id/decision`, `GET/POST /api/makeups`, `POST /api/makeups/:id/review` |
| Notifications | `GET /api/notifications`, `POST /api/notifications/read-all` |
| PROGRES | `POST /api/progres/transmissions` (en-tête `Idempotency-Key`) |
| Exports | `GET /api/exports/edt.pdf`, `GET /api/exports/edt.ics`, `GET /api/exports/exclusions/:id.pdf` |
| Audit | `GET /api/audit` |
| Mocks | `GET /mock/r13/salles/disponibilite`, `GET /mock/progres/groupes`, `POST /mock/progres/absences` |

### Exemples

```bash
# Connexion
curl -s -X POST http://localhost:8000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"matricule":"202331045891","password":"demo1234"}'

# Disponibilité R13
curl -s http://localhost:8000/mock/r13/salles/disponibilite

# Contrôle M3 (attendu : 403 pour un étudiant du Groupe 2)
curl -i http://localhost:8000/api/resources/res-1/download \
  -H "Authorization: Bearer <TOKEN>"

# Transmission PROGRES idempotente (N1)
curl -i -X POST http://localhost:8000/api/progres/transmissions \
  -H "Authorization: Bearer <TOKEN_N1>" \
  -H "Idempotency-Key: N1-2026-001"
```

## 5. Docker

```bash
docker compose up --build
```

- Frontend : http://localhost:3000
- API + Swagger : http://localhost:8000/docs

Les variables Firestore peuvent être injectées via l'environnement
(`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`).

## 6. Fonctionnalités

### MVP

- [x] Authentification JWT et **RBAC serveur** `A1`, `A2`, `N1`, `N2`, `N3`.
- [x] **M1 — EDT** : CRUD, contrôle conflits enseignant/salle/groupe (E-02),
      contrôle R13 (Salle S-10 en maintenance), publication et verrouillage
      (E-06), journal d'audit, notifications.
- [x] **M2 — Présences QR** : jetons signés HMAC de **60 s**, validation du
      scan, contrôle du groupe (P-02), clôture d'appel, création des absences,
      alertes de seuil (`≥ 3 absences` ou `≥ 20 %`), justificatifs (dépôt,
      acceptation/refus).
- [x] **M3 — Ressources** : upload PDF/PPT/MP4 **20 Mo max**, versions,
      téléchargement protégé avec **403** exact
      `Accès refusé : vous n'êtes pas inscrit à ce module`.
- [x] **W1/W2/W3** : timelines horodatées, notifications temps réel.
- [x] **Mocks** : `GET /mock/r13/salles/disponibilite`,
      `GET /mock/progres/groupes`,
      `POST /mock/progres/absences` (idempotent via `Idempotency-Key`).
- [x] **Swagger UI** `/docs` + export `./docs/openapi.yaml`.
- [x] Frontend relié à l'API via `src/services/api.js`, avec repli local si
      l'API est indisponible.
- [x] **M3 — test 403** intégré à l'écran Ressources A1.
- [x] Cloche de notifications branchée sur le backend.
- [x] Timeline W1 dans l'éditeur EDT N1 (W2 et W3 déjà présentes).

### Bonus

- [x] Export **PDF** et **iCalendar `.ics`** de l'EDT pour A1/A2/N1.
- [x] **N2** : PV d'exclusion PDF avec **QR code** de vérification.
- [x] Workflow **W4 rattrapage** complet (A2 → N1 → séance ajoutée à l'EDT →
      notification A1).
- [x] **N1** : bouton de transmission PROGRES avec statut
      **« Transmis — Idempotent »** au rejeu.
- [x] **Notes PROGRES en lecture seule** (`GET /api/progres/grades`, périmètre
      par rôle ; toute écriture renvoie `405`) pour A1, A2, N1 et le Recteur.
- [x] **Recteur (N3)** : supervision globale en lecture seule (toute écriture
      refusée côté serveur, hormis la messagerie).
- [x] **Messagerie hiérarchique** N3 → N2 → N1 → A2 avec pièces jointes
      (PDF, DOC/DOCX, PPT/PPTX, JPG, PNG — 20 Mo), réponses vers le niveau
      supérieur, notifications et fonctionnement hors ligne.
- [x] Sélecteur **FR | AR | EN** avec passage automatique en **RTL** pour l'arabe.
- [x] `docker-compose.yml`, `docs/database-schema.md` (ERD Mermaid), README.

## 7. Notes de conception

- Design **Flat Clean SaaS** conservé : aucune ombre portée, bordures `1px`
  `#E2E8F0`, fond `#F8FAFC`, cartes blanches, Night Blue `#0F172A`, accent
  `#2563EB`, police Inter (JetBrains Mono pour QR et minuteurs), responsive
  jusqu'à `360px` avec barre d'onglets fixe (`pb-24`).
- **Aucune saisie ni modification de note** : PROGRES reste la seule source des
  notes et relevés (lecture seule dans R2).
- Les données locales du frontend restent la source d'affichage immédiate ; les
  mutations sont synchronisées en arrière-plan vers l'API. En cas d'API
  indisponible, l'application reste utilisable avec le jeu de démonstration
  embarqué (connexion hors-ligne incluse).
