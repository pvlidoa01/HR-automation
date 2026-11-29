# Go-live checklist (real data)

Do these in order. Nothing real goes into the app before step 6.

## Before publishing
1. The code is in R3's GitHub (not the personal repo) and the app runs in the Replit account owned by R3.
2. Decide the database with IT: Replit's own production database, or R3's AWS Postgres in the EU.
3. Never upload the real employee Excel in the development version: its address has test login on.

## Publishing (Replit → Publish)
4. Advanced → Geography: **Europe**. This can only be chosen at the first publish and never changed.
5. Deployment type: a **Reserved VM** (always on) for the cycle, so emails keep going out in the background.
   Autoscale can pause the app between visits.
6. Production secrets (Publishing → Production app secrets), never in the code:
   - `SESSION_SECRET`: a new random string of 40+ characters (not the development one)
   - `APP_BASE_URL`: the published address (or the company address, if IT sets one up)
   - `INITIAL_HR_ADMIN_EMAIL` = deg@r3robotics.ai, `INITIAL_HR_ADMIN_NAME` = Daria Egorova
   - `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_ALLOWED_EMAIL_DOMAINS` = r3robotics.ai (from IT)
   - `MAIL_FROM`: the shared mailbox IT allowed the app to send from
   - `NOTION_TOKEN`
   - `ALLOW_TEST_LOGIN` **not set** (or `false`)
7. Give IT the sign-in address for Entra: `<APP_BASE_URL>/auth/microsoft/callback`.

## First checks on the published app
8. Daria signs in with Microsoft. She sees HR admin.
9. Antoine, one manager and someone who uses an email alias sign in. Anyone who gets
   "isn't part of any review cycle" has a sign-in email different from the Excel: fix the email in the Excel.
10. Send one test email (e.g. reopen and approve a test review) and check HR admin → Emails says "Sent".
11. Delete any test cycle created during these checks (HR admin → Cycles → Cancel cycle).

## Before initiating the cycle
12. HR admin → Access: add the backup HR admin, and set **Antoine as CEO**. Do this before initiating:
    otherwise reviews written by the heads wait for Antoine to confirm them.
13. Set-up step 1: sync the skills with Notion. Then download the template, fill it, upload it, check the preview.
14. Initiate. The managers' emails go out one at a time (about 24 a minute): check HR admin → Emails
    a few minutes later. Use "Send failed emails again" if any failed.
