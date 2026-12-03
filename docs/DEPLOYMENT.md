# Deployment (Vercel + Neon), separate from the website

1. **Repository:** push this project to its own GitHub repo (`hassanfish-pos`).
2. **Vercel:** Add New → Project → import `hassanfish-pos` (a new project, not the website's).
3. **Database:** in the new project, Storage → Neon → create a **new** database (for example `hfs-pos`). Do not reuse the website database.
4. **Environment variables** (Production):
   - `SESSION_SECRET`: 64 random characters (`openssl rand -hex 32`).
   - `NEXT_PUBLIC_SITE_URL`: `https://pos.hassanfishstore.com`.
   - First deploy only: `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` (12+ characters), `SEED_ADMIN_NAME`.
   - Remove the two SEED values after the first successful sign-in.
5. **Build:** Vercel runs `vercel-build`, which is `prisma migrate deploy && prisma db seed && next build`. The seed only creates the first Super Admin when none exists; it never creates products or sales.
6. **Domain:** Vercel → Domains → add `pos.hassanfishstore.com`. In Cloudflare → DNS, add a CNAME with name `pos` and the target Vercel shows, set to **DNS only** (grey cloud).
7. **Deployment Protection:** Standard (production public, previews private).
8. **Plan:** a commercial POS should run on Vercel Pro. Neon backups are covered in `BACKUP_RECOVERY.md` (Phase 5).
