# Install the app on your Samsung phone

The phone version is the same application, installed from the browser as a **web app**. It gets a home-screen icon, opens full-screen without a browser bar and works offline. No Play Store and no "install unknown apps" permission are needed.

You need two files:

| File | What it is | Where it goes |
|---|---|---|
| `web/` folder (in `Personal-Finance-Phone-WebApp-v1.1.0.zip`) | The app, with **no financial data in it** | Uploaded once to a free web host, so the phone can install it over https |
| `my-profile.json` | Your private financial profile (balances, salary, loans, cards, budgets) | **Only** onto your phone. Never upload it to the host. |

## Step 1 — Put the app online (once, on your computer, about 5 minutes)

1. Unzip `Personal-Finance-Phone-WebApp-v1.1.0.zip`. You get a folder called `web`.
2. Create a free account at **netlify.com** and sign in. (You can drop without an account, but unclaimed sites are deleted, so sign in first.)
3. Open **app.netlify.com/drop** and drag the `web` folder onto the page.
4. Netlify gives you an address such as `https://something-random-1234.netlify.app`. Write it down. It contains only the app code, never your figures.

*Alternatives:* Cloudflare Pages or GitHub Pages work the same way. Any static https host will do.

## Step 2 — Install on the phone

1. Open the address in **Chrome** or **Samsung Internet** on the phone.
2. Chrome: menu ⋮ → **Add to Home screen** → **Install**.
   Samsung Internet: menu ☰ → **Add page to** → **Home screen**, or tap the install icon in the address bar.
3. Open **Finance** from the home screen.

## Step 3 — Load your profile

1. Copy `my-profile.json` to the phone, for example by USB cable into *Download*, or through your own Google Drive.
2. In the app, tap **Choose file** and select `my-profile.json`. Then tap **Replace current data with this backup** and confirm.
3. The confirmation screen opens. Check the items and tap **Save and open the dashboard**.
4. Delete the leftover copy of `my-profile.json` from Downloads, Drive or email.

**Already using the app on your computer?** Use **Backup and restore → Download full backup** there, and load that file on the phone instead of `my-profile.json`. Your transactions come across too.

## Important: phone and computer do not sync

Each device keeps its own data. Pick **one main device** (the phone is the natural choice for daily entries). To move data between devices, use Backup and restore.

## Keeping the phone data safe

- **Back up weekly:** Backup and restore → Download full backup. The file goes to the phone's *Download* folder. Copy it somewhere else as well (a computer or USB drive). Add a passphrase if the file will be stored online.
- **Do not** use Chrome's "Clear browsing data → Site data", or *Settings → Apps → Chrome → Storage → Clear storage*. Either one deletes the app's data.
- Uninstalling the home-screen icon may delete the data in some browser versions. Back up first.
- Use the phone's screen lock. The app's optional PIN only hides the screens; it does not encrypt the data.

## Updating the app later

Drag the new `web` folder onto the same site in Netlify (Deploys → drag and drop). The phone picks up the new version the next time the app is opened online, and your data stays on the phone. Back up before updating, just in case.
