import express from "express";
import { filter, find, list, update } from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";
import { audienceMatches } from "../r2/services.js";

const ROLES = [...ALL_ROLES, "A3"];

const router = express.Router();

function visibleNotifications(user) {
  return list("notifications")
    .filter((item) => {
      // M4 : notifications ciblées (destinataires, groupes, rôle dans un département).
      if (item.audience) return audienceMatches(item.audience, user);
      if (!(item.targetRoles ?? []).includes(user.role)) return false;
      if (
        item.targetMatricule &&
        user.role === "A1" &&
        item.targetMatricule !== user.matricule
      ) {
        return false;
      }
      if (item.recipientMatricule && item.recipientMatricule !== user.matricule) {
        return false;
      }
      return true;
    })
    .sort((a, b) =>
      String(b.createdAtIso ?? b.createdAt).localeCompare(
        String(a.createdAtIso ?? a.createdAt),
      ),
    );
}

router.get("/notifications", requireAuth, requireRole(...ROLES), (req, res) => {
  res.json(visibleNotifications(req.user));
});

router.post("/notifications/read-all", requireAuth, requireRole(...ROLES), (req, res) => {
  const visible = filter("notifications", (item) =>
    visibleNotifications(req.user).some((entry) => entry.id === item.id),
  );
  visible.forEach((item) => {
    if (!(item.readBy ?? []).includes(req.user.matricule)) {
      update("notifications", item.id, {
        readBy: [...(item.readBy ?? []), req.user.matricule],
      });
    }
  });
  res.json({ ok: true, count: visible.length });
});

router.post("/notifications/:id/read", requireAuth, requireRole(...ROLES), (req, res) => {
  const notification = find(
    "notifications",
    (item) => item.id === req.params.id,
  );
  if (!notification) {
    return res.status(404).json({ error: "Notification introuvable." });
  }
  const updated = update("notifications", notification.id, {
    readBy: [...new Set([...(notification.readBy ?? []), req.user.matricule])],
  });
  res.json(updated);
});

export default router;
