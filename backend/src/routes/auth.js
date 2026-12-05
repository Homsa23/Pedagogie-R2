import { ownsStudent, userDepartments } from "../scope.js";
import { sameDepartment } from "../helpers.js";
import express from "express";
import bcrypt from "bcryptjs";
import { find, list } from "../db.js";
import { publicUser, requireAuth, requireRole, signToken, ALL_ROLES, SUPERVISION_ROLES } from "../auth.js";
import { DEMO_ACCOUNTS } from "../seed.js";
import { recordAudit } from "../audit.js";

const router = express.Router();

router.get("/demo-accounts", (_req, res) => {
  // Liste publique des comptes de démonstration : désactivée en production.
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_ACCOUNTS !== "true") {
    return res.status(404).json({ error: "Route inconnue." });
  }
  res.json(DEMO_ACCOUNTS);
});

router.post("/login", (req, res) => {
  const { matricule, password } = req.body ?? {};
  if (!matricule || !password) {
    return res
      .status(400)
      .json({ error: "Matricule et mot de passe requis." });
  }
  const user = find(
    "users",
    (item) =>
      item.matricule.toLowerCase() === String(matricule).trim().toLowerCase(),
  );
  if (!user || !bcrypt.compareSync(String(password), user.passwordHash)) {
    return res.status(401).json({ error: "INVALID_CREDENTIALS" });
  }
  const token = signToken(user);
  req.user = user;
  recordAudit({
    req,
    action: "AUTH_LOGIN",
    target: user.matricule,
    detail: `Connexion réussie (${user.role}).`,
  });
  return res.json({
    token,
    user: publicUser(user),
    expiresIn: 8 * 3600,
  });
});

router.get("/me", requireAuth, requireRole(...ALL_ROLES), (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.get("/users", requireAuth, requireRole(...SUPERVISION_ROLES), (req, res) => {
  let users = list("users");
  // N1 : étudiants de ses spécialités, enseignants de son département (dont ceux partagés).
  if (req.user.role === "N1") {
    users = users.filter((item) => {
      if (item.role === "A1") return ownsStudent(req.user, item.matricule);
      if (item.role === "A2" || item.role === "N1") return userDepartments(item).some((dep) => sameDepartment(dep, req.user.department));
      return true;
    });
  }
  res.json(users.map(publicUser));
});

export default router;
