# Aperture

Aperture takes an imaging order from booking to a versioned, signed PDF that a patient can download. The front desk, radiologist and patient each see a different view of the same study.

## Run the review copy

Use macOS or Linux on x64 or arm64, Node.js 22 or newer, npm, and OpenSSL on PATH. Run as a regular user. Installation downloads the dependencies and native PostgreSQL binaries. Allow about 1 GB of free disk space for the app, or several GB to run the benchmark.

```sh
git clone https://github.com/Murarisingh46/aperture-takehome.git
cd aperture-takehome
npm ci
npm run review
```

Open the **Reviewer URL** printed in the terminal. The command starts a new loopback PostgreSQL database and an Express server on available ports, creates two fictional centres, and prints a newly generated password shared by the three demo logins for this run. All configuration is local. Keep the terminal open while reviewing. Ctrl-C stops the instance. A subsequent run starts with fresh data.

| Staff account | Username | What to try |
| --- | --- | --- |
| Northbank Imaging | `northbank` | Book a scan, assign it, filter the queue and edit templates |
| Lakeside Imaging | `lakeside` | Check that a Northbank study stays private |
| Dr Ananya Iyer | `iyer` | Draft, sign, amend and share an assigned report |

## Follow one order

1. Sign in to Northbank and choose **Book a study**. Select **Maya Rao** and **CT brain**. The confirmation shows a study reference. Search for it and open its side panel.
2. Choose **Dr Ananya Iyer** and save the assignment. Refresh the same search to check the owner. In a separate browser profile, sign in to Lakeside and search for that reference. Its worklist is scoped to Lakeside.
3. Sign in as Dr Iyer. Open the assigned study and choose **Start draft**. Enter fictional text, including a typo, and **Save draft**. The saved time is shown in IST. To try a stale save, open the same saved draft in two tabs, save an edit in one, then try to save a different edit in the other.
4. **Sign report**, open **PDF v1**, then **Amend report**, correct the typo and **Sign amendment**. Both PDFs appear under **Signed versions**. The Northbank **Amended** filter now includes this study.
5. Beside v2, choose **Patient link → Create patient link**. Copy the address and open it in a private window on the same computer. Download the signed PDF, revoke the link as Dr Iyer, then retry both page and download. Each returns 404. An active link expires after 168 hours.
6. To test template editing, open **Report templates** as Northbank and change the MRI knee wording. As Dr Iyer, open the seeded MRI knee study **ST-10013** and start a draft. Saved drafts keep their own text.

For an invited account, run the **invite command printed at startup** in another terminal. Use `NB` or `LK` and `desk` or `radiologist`. Choose **Create account** under **Open worklist**, redeem the one-time code, and set a name, username and password. On the sign-in screen choose **Use my own username**. Invites expire after 24 hours.

## Engineering and verification

- [Design, measured results and limitations](docs/DESIGN.md)

```sh
npm run check
npm run bench
```

The benchmark creates a separate disposable local database. It can run independently of the review instance. For a deliberately configured persistent installation, the existing `db:target`, `db:setup`, `db:doctor` and `npm start` commands use `CLARIS_DATABASE_URL` with verified TLS. The setup commands show the database target before writing. Generated desk and doctor credentials for that setup are kept under the ignored `.local/` directory.
