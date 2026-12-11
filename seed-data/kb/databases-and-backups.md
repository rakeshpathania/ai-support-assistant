# Databases and backups

## Managed Postgres

Every plan includes managed PostgreSQL 16. Connection details are shown on the database page. Connections must use TLS. The connection limit is 20 on Starter, 100 on Pro and 500 on Business.

## Backups

Pro plans take a daily backup that is kept for 14 days. Business plans add continuous backups with point-in-time recovery to any second in the last 30 days. Starter plans have no automatic backups, so use pg_dump to keep your own copies.

## Restoring a backup

Open the database, choose Backups, pick a backup and choose Restore to new database. A restore always creates a new database, so your current data is not overwritten. Large databases can take up to an hour to restore.

## Storage limits

When a database reaches 90 percent of its storage, the account owner gets an email. At 100 percent the database becomes read-only until you free space or upgrade.
