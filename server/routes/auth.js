import express from "express";
import { createId, hashPassword } from "../db.js";

export function createAuthRouter(db) {
  const router = express.Router();

  router.get("/users", (_req, res) => {
    const users = db
      .prepare("SELECT id, name, email, role, avatar_color, online, created_at FROM users ORDER BY created_at ASC")
      .all()
      .map((u) => ({ ...u, online: Boolean(u.online) }));
    res.json({ users });
  });

  router.post("/users", (req, res) => {
    const { name, email, password = "agent123", role = "agent" } = req.body || {};
    if (!name || !email) {
      return res.status(400).json({ error: "Name and email are required." });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
    if (existing) return res.status(409).json({ error: "Email already exists." });

    const id = createId("usr");
    const colors = ["#10b981", "#6366f1", "#f59e0b", "#0ea5e9", "#ec4899"];
    const color = colors[Math.floor(Math.random() * colors.length)];
    db.prepare(
      "INSERT INTO users (id, name, email, password_hash, role, avatar_color, online, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)"
    ).run(id, name.trim(), cleanEmail, hashPassword(password), role, color, new Date().toISOString());

    const created = db
      .prepare("SELECT id, name, email, role, avatar_color, online, created_at FROM users WHERE id = ?")
      .get(id);
    res.status(201).json({ user: { ...created, online: Boolean(created.online) } });
  });

  router.put("/users/:userId/online", (req, res) => {
    const { userId } = req.params;
    const { online } = req.body || {};
    db.prepare("UPDATE users SET online = ? WHERE id = ?").run(online ? 1 : 0, userId);
    const updated = db
      .prepare("SELECT id, name, email, role, avatar_color, online, created_at FROM users WHERE id = ?")
      .get(userId);
    if (!updated) return res.status(404).json({ error: "User not found." });
    res.json({ user: { ...updated, online: Boolean(updated.online) } });
  });

  router.post("/login", (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }
    const user = db
      .prepare("SELECT id, name, email, password_hash, role, avatar_color, online FROM users WHERE email = ?")
      .get(String(email).trim().toLowerCase());
    if (!user || user.password_hash !== hashPassword(password)) {
      return res.status(401).json({ error: "Invalid credentials." });
    }
    const { password_hash: _, ...safeUser } = user;
    res.json({ user: { ...safeUser, online: Boolean(safeUser.online) }, token: `local_session_${user.id}` });
  });

  return router;
}
