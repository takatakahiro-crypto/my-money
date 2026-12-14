MY MONEY — v1

1. Mac Terminal: cd ~/Downloads/my-money (adjust folder if needed)
2. python3 -m http.server 8000
3. Open http://localhost:8000 in a browser.
4. For iPhone, publish static files via an HTTPS host, e.g. GitHub Pages (public source code). Open its URL in Safari > Share > Add to Home Screen > Open as Web App.
5. For offline use, first open the installed app online. Data is separate for each browser/device/origin. Export JSON regularly. Do not publish backups or CSV files.

No API, accounts, analytics, or external dependencies. Data is stored in IndexedDB. No bank connection. Amounts are monthly totals, not automatic bank imports. Payment checkboxes do not change the expense total. Editing category names affects all months; deleting a category deletes its historical entries after confirmation. JSON restore replaces all current data.
