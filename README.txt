MY MONEY v2 — Shared Budget

Upload all 8 extracted files to the root of the my-money GitHub repository.
Enable Settings > Pages > Deploy from a branch > main > / (root).
Open the deployed HTTPS URL in Safari and add it to Home Screen.

Supabase tables required: budget_members, budget_categories, budget_entries.
Create two Auth users, authorize only their UIDs in budget_members, and keep RLS enabled.
This app includes the publishable key only. Never upload a database password,
secret/service_role key, user credentials or private backup files.

Use the per-row Save button; data is fetched every 10 seconds when not editing,
and when opening the app. Internet is required for reading/writing shared data.
Concurrent edits to the same field: last successful write wins.
Archive categories rather than deleting historical transactions. JSON backup is
export-only (no restore UI). CSV exports the selected year. v1 local data is
not migrated. The optional remember-login setting stores the session locally;
use it only on a trusted personal device. Sign out on shared devices.
