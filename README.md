# انميسا Anmessa web app

## Local development

Requires Node.js 24.12 or newer and npm.

```sh
npm install
npm run dev
```

Build the static site with:

```sh
npm run build
```

The existing app UI and local account cache remain in place. New social posts, comments, likes, follows, reports, admin content, roles, audit logs, and device tokens use Firebase. Existing local data is not deleted or silently migrated.

## Firebase project and deployment

The client is configured for Firebase project `animesta-60ab4`; `.firebaserc` selects the same project for Firebase CLI commands. Client web configuration is public, while Admin SDK credentials are available only to Cloud Functions through Firebase's managed runtime identity.

Before deploying:

1. Enable Google sign-in in Firebase Authentication and add `localhost` and `anmessa.netlify.app` to Authorized domains.
2. Create/enable Firestore, Cloud Storage, Cloud Functions (region `us-central1`) and Firebase Cloud Messaging in that project. Functions deployment may require a billing-enabled Firebase/Google Cloud plan.
3. Generate a Web Push certificate key pair in Firebase Cloud Messaging and set `VITE_FIREBASE_VAPID_KEY` in the build environment. Push registration requires HTTPS and browser permission.
4. Install the Functions dependencies and deploy the Firebase configuration:

   ```sh
   cd functions && npm install
   cd ..
   npx firebase-tools deploy --only functions,firestore:rules,firestore:indexes,storage --project animesta-60ab4
   ```

### Phone-friendly deployment through GitHub Actions

The manual workflow in `.github/workflows/firebase-deploy.yml` is deliberately restricted to the `main` branch and has no automatic push trigger. After the workflow PR is merged:

1. In GitHub repository **Settings → Secrets and variables → Actions**, add a repository secret named `FIREBASE_SERVICE_ACCOUNT`. Its value must be the JSON key for a dedicated Google Cloud service account authorized to deploy Firebase resources to `animesta-60ab4`. Never commit this key or paste it into chat. Grant only the deployment permissions required by Firebase Functions, Firestore rules/indexes, and Storage rules.
2. In GitHub **Actions**, choose **Deploy Firebase backend → Run workflow** on `main` and confirm the production checkbox. The workflow verifies the checked-in project IDs, runs the Functions checks/tests, confirms the service account can access the expected Firebase project, then deploys and lists the Functions.
3. This workflow deploys Firebase backend resources only; it does not publish the static site to Netlify. A successful run is required before describing Firebase as deployed.

The owner bootstrap has not been run or verified against the live Firebase project. Never paste service-account JSON or Admin SDK credentials into the client or this repository.

The owner bootstrap has not been run or verified against the live Firebase project. Never paste service-account JSON or Admin SDK credentials into the client or this repository.

## App hosting

Netlify uses `netlify.toml`, `npm run build`, and `dist`. Configure the Netlify site to deploy this branch or repository and set the VAPID build variable above. The desired public URL is `https://anmessa.netlify.app/`; the repository change alone does not publish to Netlify. Confirm the deployed URL and add its hostname to Firebase Authentication Authorized domains after deployment.

Vercel configuration is retained for existing previews. No Supabase dependency or connection is used.
