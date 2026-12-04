import express from "express";
import { recentAudit } from "../audit.js";
import { requireAuth, requireRole } from "../auth.js";

const router = express.Router();

router.get("/audit", requireAuth, requireRole("N1", "N2", "N3"), (req, res) => {
  const limit = Math.min(200, Number(req.query.limit ?? 50));
  res.json(recentAudit(limit));
});

export default router;
