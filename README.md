# InkRoute Africa — starter build

This is the first working foundation for InkRoute Africa:
- Responsive homepage and genre browsing
- Initial catalogue entries: **Almost, Then Always** and **Fallen**
- Reader/writer sign-up and sign-in (Supabase Auth)
- Author dashboard and book submission form
- New books are submitted as `pending`; only approved books are publicly listed
- Database schema with Row Level Security policies

## 1. Requirements
Install Node.js (LTS) and npm. You can check with:
```bash
node -v
npm -v
```

## 2. Run the website locally
Extract this ZIP, open a terminal in the `inkroute-africa` folder, then run:
```bash
npm install
npm run dev
```
Open the local URL printed by Vite (usually http://localhost:5173).

The homepage and the two initial catalogue entries work in preview mode without Supabase. Authentication and submissions need Supabase configured.

## 3. Connect Supabase
1. Create a project at https://supabase.com.
2. In Project Settings > API, copy the Project URL and anon/publishable key.
3. Copy `.env.example` to a new file named `.env` in the project root.
4. Put your project URL and key in `.env`:
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```
5. In Supabase Dashboard > SQL Editor, run all of `supabase/schema.sql`.
6. For an existing database, also run `supabase/security_hardening.sql` to prevent users from assigning themselves the admin role.
7. Restart the dev server after changing `.env`.

Never put a Supabase service-role key in frontend code. The anon/publishable key is designed for browser use when Row Level Security is correctly configured.

## 4. Make your account an administrator
After you create your account, run the final SQL update shown at the bottom of `supabase/schema.sql`, replacing `YOUR_EMAIL_HERE` with your sign-up email. This enables the profile to be an admin. Do not share your password or service-role key.

## 5. Important current limitations
This is a foundation, not the complete platform yet:
- Book cover field currently accepts a public image URL; secure image uploads/storage are a next step.
- Book reader, chapter uploads, subscriptions/M-Pesa, discussion rooms, competitions, moderation screen and notifications are not implemented yet.
- The initial two book cards are catalogue previews, not the full manuscripts. Add the correct descriptions, covers and chapters when ready.
- The admin approval workflow is enforced at database level, but the admin review dashboard still needs to be built.
- For production, add email verification, password reset, stronger profile validation, abuse reporting, and review the RLS policies before launch.

## 6. Build for deployment
```bash
npm run build
```
The production site is generated in `dist/`. It can be deployed to Vercel, Netlify or another static frontend host. Configure the same environment variables in the hosting dashboard.
