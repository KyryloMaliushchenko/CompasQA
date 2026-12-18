import process from "node:process";
import { test as setup } from "@playwright/test";
import { authStateFile } from "./auth-state.js";

/**
 * Signs in once and saves the browser state, so every test starts signed in instead of repeating
 * the login.
 *
 * How an application signs in is the application's own — a form, an SSO redirect, a test-only
 * route — so the steps are yours to write here, followed by the `storageState` line at the end.
 * Until they are written this step fails and says so: the run is then reported as "nothing was
 * checked", never as a suite that passed while looking at a sign-in page. An application that
 * needs no sign-in says so with APP_NO_LOGIN=1 in .env.
 */
setup("sign in", async ({ page, baseURL }) => {
  const response = await page.goto("/");

  // Checked first: a host that answers with an error is down or not deployed, and a failure about
  // a login field would send someone to debug a selector on an environment that is not there. The
  // wording is what the reporter files under "environment" (reporting/classify.ts).
  if (response && response.status() >= 400) {
    throw new Error(
      `The environment did not serve the app: ${response.status()} ${response.statusText()} from ${response.url()} — nothing was tested.`,
    );
  }

  if (process.env["APP_NO_LOGIN"]?.trim() !== "1") {
    throw new Error(
      "No sign-in step is written for this application yet — write it in automation/setup/auth.setup.ts, " +
        "or set APP_NO_LOGIN=1 in .env if the application needs none. Nothing was tested.",
    );
  }

  await page.context().storageState({ path: authStateFile(baseURL ?? "") });
});
