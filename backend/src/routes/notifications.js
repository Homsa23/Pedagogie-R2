import express from "express";
import { filter, find, list, update } from "../db.js";
import { ALL_ROLES, requireAuth, requireRole } from "../auth.js";

const router = express.Router();

function visibleNotifications(user) {
  return list("notifications")
    .filter((item) => {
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

router.get("/notifications", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  res.json(visibleNotifications(req.user));
});

router.post("/notifications/read-all", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const visible = filter("notifications", (item) =>
    visibleNotifications(req.user).some((entry) => entry.id === item.id),
  );
  visible.forEach((item) => {
    if (!(item.readBy ?? []).includes(req.user.role)) {
      update("notifications", item.id, {
        readBy: [...(item.readBy ?? []), req.user.role],
      });
    }
  });
  res.json({ ok: true, count: visible.length });
});

router.post("/notifications/:id/read", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  const notification = find(
    "notifications",
    (item) => item.id === req.params.id,
  );
  if (!notification) {
    return res.status(404).json({ error: "Notification introuvable." });
  }
  const updated = update("notifications", notification.id, {
    readBy: [...new Set([...(notification.readBy ?? []), req.user.role])],
  });
  res.json(updated);
});

export default router;
