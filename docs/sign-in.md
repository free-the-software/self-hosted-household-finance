# Sign-in, users and single sign-on

Django requires a logged-in session for every `/api` and `/media` request. The reverse proxy does no authentication of its own.

* **With single sign-on** (behind Traefik, see [Ways to run it](running-it.md)): sign-in goes through Authentik (OIDC). The React app redirects to `/oidc/authenticate/`, Authentik sends the browser back to `/oidc/callback/`, and Django creates the session.
* **On its own, or in dev:** with the OIDC variables blank, the app shows its own sign-in page (username and password). Sign-in attempts are rate limited per address (`RATE_LIMIT_SIGN_IN`).

## Users and passwords

Without single sign-on, the login made by `setup.sh` (`admin`) is the first **admin**. Everyone signed in sees and edits the same ledger; admins can also manage users, backups and storage.

* **Change your own password:** Settings → My account.
* **Add people, switch an account off, make someone an admin, or set a new password for someone:** Settings → Users (admins only). There is always at least one active admin: you can't switch off or demote yourself, or the last admin.
* **One-time passwords:** a password someone else chose (the first admin's, a new user's, or one an admin set) must be changed at the next sign-in; until then nothing else in the app works.
* **Forgot your password?** Another admin can set a new one in Settings → Users. If you are the only admin, run this on the machine the app runs on, and sign in with the one-time password it prints:

  ```bash
  docker compose exec backend python manage.py reset_password <your-username>
  ```

Passwords must be at least 8 characters, not a common password, and not like the username. With single sign-on, people and passwords are managed in the identity provider instead; users appear in Settings → Users after their first sign-in, where an admin can still make them admins or switch them off.

## Single sign-on with Authentik

Set up once:

1. *Applications → Providers → Create → OAuth2/OpenID Provider.* Client type **Confidential**, redirect URI `https://<DOMAIN_NAME>/oidc/callback/` (strict), a signing key selected (RS256), scopes `openid`, `email`, `profile`.
2. *Applications → Create*, attach the provider. The application **slug** is your `OIDC_APP_SLUG`.
3. On the application, add a **policy/group/user binding** for the people allowed in. An application with no bindings is open to every Authentik user.
4. Add to the server's `.env`, then `docker compose up -d --build`:

```bash
BASE_DOMAIN=example.com                    # the domain, defined once
DOMAIN_NAME=finance.${BASE_DOMAIN}         # where this app is served
AUTH_DOMAIN=https://auth.${BASE_DOMAIN}    # Authentik base URL, no trailing path
OIDC_APP_SLUG=finance
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
# SITE_URL defaults to https://<DOMAIN_NAME>; DEBUG must be absent or False
```

`BASE_DOMAIN` has to come before the lines that use it. To see the values Compose resolves, without restarting anything: `docker compose config | grep -E "DOMAIN_NAME|AUTH_DOMAIN|Host\("`.

**The backend container must be able to reach `AUTH_DOMAIN`.** During login Django calls Authentik directly (token, userinfo, JWKS). If Authentik sits behind a Traefik that has its own LAN address (macvlan), containers on the same host cannot reach that address and the login fails with a 500 on `/oidc/callback/`. Fix it by giving Traefik a network alias for the Authentik hostname on the Docker network it shares with the backend:

```yaml
# in the Traefik compose file, on the traefik service
    networks:
      default:            # the network the finance backend joins as traefik_default
        aliases:
          - auth.example.com
```

Check from the server with `docker compose exec backend python -c "import requests; print(requests.get('<AUTH_DOMAIN>/application/o/<slug>/jwks/', timeout=10).status_code)"` — it should print `200`. Errors from a failed login are written to `docker compose logs backend`.

A login lasts `SESSION_COOKIE_AGE` seconds (default 12 hours). Users are matched to Django accounts by email address.

## The Django admin

**It is off unless you ask for it.** It has its own username/password login with no single sign-on, second factor or idle sign-out, and a session created there works for the whole app, so it would be a way around the app's own sign-in (or around Authentik). Users are managed in Settings → Users instead. It is on in development (`DEBUG=True` without OIDC); anywhere else set `ENABLE_ADMIN=True` to turn it on. With OIDC configured, the app's own password sign-in is always off. For one-off administration use the command line, for example `docker compose exec -u app backend python manage.py shell`.

---
[← Back to the README](../README.md)
