# Custom domains and SSL

## Adding a domain

Open the app, choose Domains and add your domain. For a subdomain such as www, create a CNAME record pointing to your app's acme-cloud address. For a root domain, create an A record with the IP address shown on the Domains page.

## SSL certificates

Acme Cloud issues and renews free TLS certificates automatically once DNS points to the app. A new certificate is usually ready within 10 minutes of DNS updating. Business plans can also upload their own certificates.

## Domain not working

DNS changes can take up to 48 hours to spread, but most finish within an hour. If the Domains page shows Pending for longer than that, check that there is no old AAAA record for the same name, because a stale AAAA record blocks certificate issuance.
