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
        string date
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
        string title
        string message
        string createdAt
        array readBy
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
| `A2` | Séances de l'enseignant, QR/appel de ses séances, publication de ressources et d'annonces, vœux de modules (`wishes`, uniquement les siens), demandes de rattrapage (**409 tant qu'aucun vœu valide ≥ 3 modules n'est soumis**). |
| `N1` | Décision sur les vœux (approve / reassign / reject, motif obligatoire), attribution automatique ou manuelle des modules par année (`moduleAssignments`), CRUD EDT, validation R13, publication/verrouillage, revue des justificatifs, validation des rattrapages, propositions d'exclusion, transmission PROGRES. |
| `N2` | Décision d'exclusion, supervision, exports PDF (PV avec QR), audit, consultation des vœux et attributions (lecture seule). |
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
