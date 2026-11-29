# Go-live roadmap: from test to real data

Follow the phases in order. Real employee data goes in only in Phase D.
Replit's screens may look slightly different from what is written here: take a screenshot and ask if unsure.

## What "secrets" are
The code (on GitHub) is like an instruction manual: anyone with access to the repository can read it.
Secrets are the keys and personal settings (passwords, first HR admin, mailbox). They are never written in
the code: Replit keeps them in a locked drawer called **Secrets** and gives them to the app when it runs.

There are two separate drawers:
- **Development secrets**: the workspace used for building and testing (test login on, fake people).
- **Production secrets** (Publishing → Production app secrets): the published app real people use. Nothing is copied over.

### The production secrets
| Secret | Meaning | Who gives it |
|---|---|---|
| `SESSION_SECRET` | Long random password that keeps people signed in safely. New, not the test one. | Claude generates it |
| `APP_BASE_URL` | The app's address, e.g. `https://r3-performance-review.replit.app` | Chosen when publishing |
| `INITIAL_HR_ADMIN_EMAIL` / `INITIAL_HR_ADMIN_NAME` | `deg@r3robotics.ai` / `Daria Egorova` | Alessandro |
| `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | "Sign in with Microsoft" keys | Oybek (Entra) |
| `MS_ALLOWED_EMAIL_DOMAINS` | `r3robotics.ai` (only R3 accounts can sign in) | Alessandro |
| `MAIL_FROM` | Mailbox the emails are sent from | Oybek |
| `NOTION_TOKEN` | Read-only Notion key: copy it from the workspace Secrets, never paste it in a chat | Already exists |
| `ALLOW_TEST_LOGIN` | Only during Phase B (see below), then deleted | — |

## Phase A: before publishing
1. Oybek creates the R3 GitHub repository (ticket) and the code moves there.
2. The R3-owned paid Replit account is ready; import the project from the R3 GitHub.
3. In the workspace, check the app runs with fake data as usual.

## Phase B: first publish, fake data only (do this early, not the week of the cycle)
4. Replit → **Publish**:
   - Deployment type: **Reserved VM** (always on, so emails keep going out).
   - Advanced → Geography: **Europe**. It can never be changed afterwards.
   - Choose the address (e.g. `r3-performance-review.replit.app`) → this is `APP_BASE_URL`.
5. Production app secrets: add `SESSION_SECRET`, `APP_BASE_URL`, Daria's email and name,
   `MS_ALLOWED_EMAIL_DOMAINS`, `NOTION_TOKEN`.
   The Microsoft keys don't exist yet and the app needs a way to sign in, so **for this phase only** also add
   `ALLOW_TEST_LOGIN=true` and `ALLOW_TEST_LOGIN_ON_DEPLOYMENT=true`. Fake data only while these are on.
6. Publish. Check that the app opens, the database works and Daria (test login) is HR admin.
   Daria (test login) → HR admin → Access: add **Alessandro as HR admin with his real email** (apu@r3robotics.ai),
   so he can check everything end to end until step 12. HR admins are limited to two: Daria + Alessandro for now,
   the real backup replaces Alessandro in step 12.

## Phase C: Microsoft sign-in and email (Oybek, about one day)
7. Send Oybek the sign-in address: `APP_BASE_URL` + `/auth/microsoft/callback`.
   He registers the app in Microsoft Entra and sets up the mailbox, then gives the `MS_...` keys and the mailbox address.
8. Production app secrets: add `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MAIL_FROM`;
   **delete** `ALLOW_TEST_LOGIN` and `ALLOW_TEST_LOGIN_ON_DEPLOYMENT`. Publish again.
   From now on only "Sign in with Microsoft" exists.
9. Remove everything fake from Phase B (with Claude's help): test cycles and test people.

## Phase D: checks with Microsoft sign-in (Alessandro is still HR admin), then real data
10. Alessandro and Daria sign in with Microsoft and both see HR admin.
11. Mini test cycle with 2–3 real volunteers (e.g. Alessandro, Daria and one colleague) and made-up answers:
    initiate it, check the volunteers sign in with Microsoft and see the right pages, that the emails arrive
    (HR admin → Emails says "Sent"), submit, confirm, release. Then cancel the test cycle
    (HR admin → Cycles → Cancel cycle): it is deleted completely.
    Anyone told "isn't part of any review cycle" has a sign-in email different from the Excel: correct it.
12. All good → Daria → HR admin → Access: **removes Alessandro** as HR admin, adds the real backup HR admin,
    and sets **Antoine as CEO**. Antoine must be CEO before initiating (otherwise reviews written by the heads
    wait for him to confirm them).
    From here on there is real data: Alessandro keeps only his normal access (manager/employee).
13. Daria → set-up step 1: sync skills with Notion. Download the template, fill it, upload it, check the preview.
14. Daria initiates the cycle. Managers' emails go out one at a time (about 24 a minute): a few minutes later
    check HR admin → Emails, and use "Send failed emails again" if any failed.

## Changing the app later
Claude pushes to GitHub → `git pull` in the workspace → test with fake data → press **Publish** again.
Real data lives only in the published app; it is never copied into the workspace.
