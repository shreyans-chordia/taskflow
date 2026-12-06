# TaskFlow privacy policy

_Last updated: 6 December 2026_

TaskFlow is a free personal task manager. It collects only what it needs to run your account. It doesn't sell data, show ads or use analytics or tracking.

## What TaskFlow stores

- **Account details**: your name, your email address and a bcrypt hash of your password. The password itself is never stored.
- **Your desk**: tasks, subtasks, deadlines, categories and priority levels you create.
- **Sign-in records**: hashed session tokens (deleted automatically when they expire, after at most 30 days), hashed one-time codes (deleted after 10 minutes), and counters used to stop password guessing.
- **Your browser**: two session cookies that keep you signed in, and your light or dark theme choice in local storage. No other cookies are used.
- **Server logs**: request details such as your IP address, kept by the hosting provider for troubleshooting and abuse prevention.

## How it's used

Your data is used only to run TaskFlow for you: signing you in, showing your tasks, and emailing you sign-in codes, password reset codes and a notice when your password changes. It is never used for marketing.

## Who processes it

TaskFlow runs on these providers, which handle data only to provide their service:

- **Vercel** serves the web app and passes requests to the API.
- **Render** runs the API.
- **MongoDB Atlas** stores the database, in AWS Mumbai (India).
- **Google (Gmail API)** sends TaskFlow's emails. TaskFlow can only send mail through it; it can't read any inbox.

Data travels over HTTPS and is stored encrypted at rest by the database provider.

## Your choices

- You can delete your account, which permanently removes your account and everything on your desk.
- You can ask for a copy of your data, or for your account to be deleted, by replying to any email TaskFlow sent you.

## Changes

If this policy changes, the date at the top changes too. Significant changes will also be announced in the app.
