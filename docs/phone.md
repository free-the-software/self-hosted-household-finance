# On your phone

There's no app store app: the app itself is made for phones. On a phone it shows a bottom tab bar (Dashboard, Transactions, Budget, Accounts, More), a transaction list grouped by day, and a **+** button for adding a transaction.

To put it on your home screen like an app, open its address on the phone and:

* **iPhone or iPad (Safari):** Share → **Add to Home Screen**.
* **Android (Chrome):** menu → **Install app**.

It then opens full screen with its own icon, and updates whenever you update the server. Nothing is stored on the phone: it reads everything live from your server, so it needs a connection.

| Your setup | On the phone |
|---|---|
| Behind a reverse proxy with **HTTPS** (Traefik, or any other) | Installs fully on iPhone and Android. With single sign-on, the Authentik sign-in opens inside the app and returns to it; the first time, sign in once, as an installed app keeps its own sign-in, separate from the browser's. |
| **Plain HTTP** on your home network (`http://<server>:8080`) | Works in the phone's browser; on iPhone, Add to Home Screen works too. Android only installs from HTTPS, so there it's a shortcut that opens in Chrome. Passwords and data cross your Wi-Fi unencrypted, so use this only on a network you trust. |

**Away from home,** the phone has to reach your server: be on your home network, or connect to it through your own VPN. Don't open the app to the internet. If your server's name only resolves on your home network (local DNS), point the phone's DNS at your home DNS server while on the VPN.

---
[← Back to the README](../README.md)
