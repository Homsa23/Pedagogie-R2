# Schéma de base de données — PUI R2 Pédagogie

Le backend utilise **Firebase Firestore** lorsqu'il est configuré, sinon un
**stockage JSON local** (`backend/data/db.json`) avec la même structure. Les
collections ci-dessous sont créées automatiquement au premier démarrage
(amorçage si la base est vide).

## Diagramme entité-relation (Mermaid)

```mermaid
erDiagram
    FACULTY ||--o{ DEPARTMENT : "regroupe"
    DEPARTMENT ||--o{ LEVEL : "pilote"
    LEVEL ||--o{ GROUP : "contient"
    GROUP ||--o{ USER : "inscrit (A1)"
    DEPARTMENT ||--o{ USER : "emploie (A2/N1)"
    FACULTY ||--o{ USER : "supervise (N2)"

    LEVEL ||--o{ SESSION : "planifie"
    MODULE ||--o{ SESSION : "programme"
    ROOM ||--o{ SESSION : "accueille"
    TEACHER ||--o{ SESSION : "enseigne"

    SESSION ||--o{ ATTENDANCE : "fait l'objet"
    SESSION ||--o{ QR_SESSION : "émet"
    SESSION ||--o{ ABSENCE : "génère"
    USER ||--o{ ABSENCE : "cumule"
    ABSENCE ||--o{ JUSTIFICATIF : "reçoit"
    ABSENCE }o--|| MODULE : "concerne"

    USER ||--o{ EXCLUSION : "est visé"
    MODULE ||--o{ EXCLUSION : "porte"
    EXCLUSION ||--o{ TRANSMISSION : "est transmise"

    USER ||--o{ ANNOUNCEMENT : "rédige"
    USER ||--o{ RESOURCE : "publie"
    RESOURCE ||--o{ RESOURCE_VERSION : "versionne"
    USER ||--o{ MAKEUP : "demande"
    SESSION ||--o| MAKEUP : "devient"

    USER ||--o| WISH : "propose (A2)"
    WISH }o--o{ MODULE : "classe ≥ 3"
    MODULE ||--o| MODULE_ASSIGNMENT : "est attribué"
    USER ||--o{ MODULE_ASSIGNMENT : "enseigne"
    WISH ||--o{ MODULE_ASSIGNMENT : "justifie"

    SESSION ||--o{ TEACHER_ABSENCE : "non assurée"
    USER ||--o{ TEACHER_ABSENCE : "déclare / régularise (A2)"
    SESSION ||--o{ ROLL_CALL : "appel ouvert"
    MODULE ||--o{ EXAM_SESSION : "évalué (EMD)"
    ROOM ||--o{ EXAM_SESSION : "accueille"
    DEPARTMENT ||--o{ WEEKLY_REPORT : "reçoit (N1)"
    TEACHER_ABSENCE }o--o{ WEEKLY_REPORT : "agrégée"

    USER ||--o{ NOTIFICATION : "reçoit"
    AUDIT }o--|| USER : "trace"
    IDEMPOTENCY ||--o{ TRANSMISSION : "protège"

    FACULTY {
        string id PK
        string name
        string code
        string dean
    }
    DEPARTMENT {
        string id PK
        string name
        string code
        string head
        string facultyId FK
    }
    LEVEL {
        string id PK
        string name
        string status "brouillon | publie"
        array groups
        array modules
    }
    GROUP {
        string id PK
        string name
        string promo
        string level
        int studentCount
    }
    USER {
        string id PK
        string matricule UK
        string passwordHash
        string role "A1 | A2 | N1 | N2"
        string name
        string promo
        string group
        string department
    }
    MODULE {
        string id PK
        string code
        string name
        string promo
        int hours
        int totalSessions
        array types
    }
    ROOM {
        string id PK
        string code UK
        string type
        string building
        int capacity
        string status "available | maintenance"
        string note
    }
    SESSION {
        string id PK
        string day
        string slot
        string module FK
        string type "CM | TD | TP"
        string promo
        string group
        string room FK
        string teacher
        string status "brouillon | publiee | rattrapage"
    }
    ATTENDANCE {
        string id PK
        string sessionId FK
        string date "AAAA-MM-JJ — un appel par séance et par date"
        map records "userId -> present|absent"
        string closedAt
        int absents
    }
    QR_SESSION {
        string id PK
        string token UK
        string sessionId FK
        int expiresAt
        int ttlSeconds
    }
    ABSENCE {
        string id PK
        string studentMatricule FK
        string module FK
        string sessionId FK
        string date "libellé FR (01 déc. 2026)"
        string isoDate "AAAA-MM-JJ — unicité (étudiant, séance, date)"
        string status "non_justifiee | en_attente | justifiee | refusee"
        map justificatif
    }
    EXCLUSION {
        string id PK
        string studentMatricule FK
        string module FK
        int absenceCount
        int absenceRate
        string status "proposed_n2 | confirmed | rejected"
        string verificationCode UK
        bool progresSynced
    }
    TRANSMISSION {
        string id PK
        string key FK
        string status
        int count
        array payload
    }
    ANNOUNCEMENT {
        string id PK
        string category
        string message
        string promo
        string group
        string author
    }
    RESOURCE {
        string id PK
        string title
        string module FK
        string promo
        string group
        string type
        string storedFileName
        int version
        array history
    }
    RESOURCE_VERSION {
        int version
        string date
        string storedFileName
    }
    MAKEUP {
        string id PK
        string module FK
        string group
        string teacher
        string date
        string slot
        string status "pending | approved | rejected"
    }
    WISH {
        string id PK
        string teacherMatricule FK
        string teacherName
        string department
        array choices "moduleId, moduleName, year, type, rank (≥ 3 distincts)"
        array preferredSlots "day, slot (≥ 1)"
        array unavailableSlots
        string note
        string status "pending | approved | reassigned | rejected"
        array approvedModules
        array assignedModules "imposés par N1 (reassign)"
        string decisionNote
        string decidedBy
        string createdAt
        string updatedAt
    }
    MODULE_ASSIGNMENT {
        string id PK
        string moduleId FK
        string moduleName
        string year "Licence 1 … Master 2"
        string type "CM | TD | TP"
        string teacherMatricule FK
        string teacherName
        string assignedBy "auto | manual"
        int sourceRank
        array matchedSlots
        string wishId FK
        string assignedAt
    }
    NOTIFICATION {
        string id PK
        array targetRoles
        string targetMatricule
        string recipientMatricule
        string targetPromo
        string targetGroup
        string targetTeacher
        string targetTab
        string targetId
        string title
        string message
        string createdAt
        string createdAtIso
        array readBy
    }
    TEACHER_ABSENCE {
        string id PK
        string sessionId FK
        string teacherName
        string teacherMatricule FK
        string module
        string type
        string promo
        string group
        string day
        string slot
        string date
        string week
        string source "declared | auto"
        string status "presumee | confirmee | levee"
        string reason
        string makeUpStatus "a_rattraper | rattrapee | sans_objet"
        map regularization
        string decidedBy
    }
    ROLL_CALL {
        string id PK
        string sessionId FK
        string date
        string openedAt
    }
    EXAM_SESSION {
        string id PK
        string module FK
        string promo
        string group "Tous les groupes | Groupe n"
        string date
        string slot
        string room FK
        array proctors
        string kind "EMD"
        string status "brouillon | publie | annule"
    }
    WEEKLY_REPORT {
        string id PK "wr-YYYY-MM-DD"
        string week "dimanche ISO"
        string weekEnd
        string label
        string department
        array teachers
        map totals
        map weights "pondTD, pondTP"
        string generatedBy "N1 | auto"
        string sentAt
    }
    AUDIT {
        string id PK
        string action
        string actor FK
        string actorRole
        string target
        string detail
        string createdAt
    }
    IDEMPOTENCY {
        string key PK
        string scope
        map response
        string createdAt
    }
```

## Règles de sécurité appliquées côté serveur

| Rôle | Périmètre |
| --- | --- |
| `A1` | Ses séances, ses absences, ses justificatifs, ses ressources (promo + groupe). Scan QR uniquement pour son groupe. |
| `A2` | Séances de l'enseignant, déclaration / régularisation de ses absences (`teacherAbsences`), sa ligne du rapport hebdomadaire, ses surveillances EMD, QR/appel de ses séances, publication de ressources et d'annonces, vœux de modules (`wishes`, uniquement les siens), demandes de rattrapage (**409 tant qu'aucun vœu valide ≥ 3 modules n'est soumis**). |
| `N1` | Rapports hebdomadaires (génération / envoi), décision sur les absences enseignants, planning EMD (`examSessions`), statistiques du département, décision sur les vœux (approve / reassign / reject, motif obligatoire), attribution automatique ou manuelle des modules par année (`moduleAssignments`), CRUD EDT, validation R13, publication/verrouillage, revue des justificatifs, validation des rattrapages, propositions d'exclusion, transmission PROGRES. |
| `N2` | Décision d'exclusion, supervision, statistiques avec comparaison des départements, rapports hebdomadaires (lecture), exports PDF (PV avec QR), audit, consultation des vœux et attributions (lecture seule). |
| `N3` | Supervision globale en lecture seule (dont synthèse des vœux et attributions). |

## Index recommandés (Firestore)

- `sessions` : `promo`, `group`, `teacher`, `day + slot`
- `absences` : `studentMatricule + module`, `sessionId`
- `notifications` : `targetRoles` (array-contains), `createdAtIso`
- `resources` : `promo`, `group`, `module`
- `qrSessions` : `token`, `sessionId`
- `idempotency` : `key + scope`
- `wishes` : `teacherMatricule` (unique par enseignant), `department + status`
- `moduleAssignments` : `moduleName` (unique), `teacherMatricule`, `year`

## Vœux enseignants & attribution des modules (M0)

1. **A2** soumet `POST /api/wishes` : ≥ 3 modules distincts classés (toutes années L1 → M2),
   type CM/TD/TP, ≥ 1 créneau souhaité. Statut `pending`, N1 notifié, audit `WISH_SUBMIT`.
2. **N1** tranche `POST /api/wishes/:id/decision` : `approve`, `reassign` (autre module +
   motif ≥ 4 caractères, attribution immédiate) ou `reject` (motif obligatoire).
3. **N1** lance `POST /api/wishes/auto-assign` (une année, un module ou tout) : pour chaque
   module non attribué, le candidat au meilleur score est retenu — proposition approuvée
   avant en attente, rang du vœu, créneaux souhaités encore libres (EDT existant), puis
   équilibrage de charge (−12 par module déjà attribué). Les modules ayant le moins de
   candidats sont traités en premier ; une attribution manuelle n'est jamais écrasée.
4. Les demandes de rattrapage (`POST /api/makeups`) exigent un vœu valide (non refusé).

## Rapports hebdomadaires, absences enseignants, EMD et statistiques

- **Semaine** : du dimanche au jeudi (ISO `YYYY-MM-DD` du dimanche). Les séances de l'EDT
  sont hebdomadaires (jour + créneau) : elles sont datées via la semaine demandée.
- **Heures** : 1 séance = 1,5 h. Heures pondérées = `(CM + TD × pondTD + TP × pondTP) × 1,5`
  (`meta.pondTD` = 0,75, `meta.pondTP` = 0,5 par défaut).
- **`teacherAbsences`** : déclarée par l'enseignant (`declared`, `confirmee`) ou détectée
  par le planificateur quand aucun appel (`rollCalls`, alimenté par QR / marquage / clôture)
  n'est ouvert 15 min après le début de la séance (`auto`, `presumee`). L'enseignant
  régularise, N1 confirme ou lève (`levee` → `makeUpStatus: sans_objet`). Un rattrapage
  validé solde la plus ancienne séance `a_rattraper` correspondante.
- **`weeklyReports`** : circuit hiérarchique enseignant (A2) → chef de département (N1) → doyen (N2).
  - `kind: "teacher_submission"`, id `wr-t-<matricule>-<département>-<semaine>` : rapport d'un
    enseignant pour un département (`POST /api/reports/weekly/submit`, A2 seul ; un enseignant
    partagé en envoie un par département). Statut `submitted_to_n1` puis `forwarded_to_n2` ;
    notification au N1 du département et audit `WEEKLY_REPORT_SUBMIT`.
  - `kind: "dean_forward"`, id `wr-dean-<département>-<semaine>` : rapport consolidé des
    enseignants ayant envoyé le leur, transmis par le N1 (`POST /api/reports/weekly/forward`,
    409 si aucun rapport reçu) ; notification au doyen (jamais au N1 lui-même) et audit
    `WEEKLY_REPORT_FORWARD_DEAN`.
  - Le N1 ne peut plus générer ni s'envoyer de rapport (`/send` → 403). Le jeudi ≥ 17:30, le
    planificateur envoie seulement un rappel unique aux enseignants qui n'ont pas envoyé le leur.
- **`rooms`** : `departments: string[]` = départements autorisés à programmer la salle, fixés
  par le doyen (`POST /api/rooms`, `PATCH /api/rooms/:code/departments`, audits `ROOM_CREATE` /
  `ROOM_ALLOCATION_UPDATE`). Plusieurs départements = salle partagée. Un N1 ne voit et ne
  programme que les salles de son département (403 sinon) ; le conflit de salle RG-05 reste
  contrôlé sur toutes les séances de la faculté (`GET /api/rooms/availability`).
- **`meta` `settings::<Département>` → `timeGrid`** (RG-02) : `mode` normal | ramadan,
  `dayStart`/`dayEnd` (08:00 → 17:30), `normalDurationMinutes` (90), `lunchBreak`
  (12:30, 30 min, ignorée en Ramadan), `ramadanDurationMinutes` (75). Les séances gardent
  l'identifiant de leur position (`08:00` = 1re séance…) ; la grille active ne change que les
  heures affichées. Une grille trop courte pour les séances existantes est refusée (409).
- **`examSessions`** (EMD) : refus 409 en cas de conflit de salle, de surveillant ou de
  section (même promo, groupe identique ou « Tous les groupes ») sur le même créneau, et
  pour une salle en maintenance (R13). Une fois publié, toute modification exige un motif
  et notifie étudiants et surveillants.
- **Statistiques** (`GET /api/stats/overview`, calculées à la volée) : taux d'absentéisme
  = Σ absences non justifiées / Σ (étudiants × séances du module sur la période) ; taux
  d'absence enseignant = séances manquées / séances prévues ; taux de réservation d'une
  salle = créneaux réservés / 30 (45 h), global hors salles en maintenance.
- **Notifications** : `targetTab` / `targetId` servent au lien profond (clic → onglet),
  `targetPromo` / `targetGroup` restreignent les A1, `targetTeacher` restreint les A2.

## Appel et absences étudiants (séances hebdomadaires)

Les séances de l'EDT reviennent chaque semaine : l'appel (`attendance`) est donc identifié par
`(sessionId, date)`. La clôture crée une absence `non_justifiee` par étudiant absent, unique pour
`(studentMatricule, sessionId, isoDate)` — la même séance manquée deux semaines de suite compte
deux absences. Chaque clôture recalcule le compteur et le taux du module (`GET
/api/absences/stats/:matricule`), notifie l'étudiant et, au seuil (≥ 3 non justifiées ou ≥ 20 %
du volume horaire), l'étudiant et N1. Le frontend relit `GET /api/absences` toutes les 5 s : le
profil étudiant et les écrans N1 se mettent à jour sans rechargement, sur tout appareil.
