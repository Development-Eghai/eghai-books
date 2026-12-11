#!/bin/sh
# Runs once, on first initialisation of the database volume. Creates the two application roles:
#   eghai_migrator  owns the schema; used ONLY by `alembic upgrade head`
#   eghai_app       runtime connection; NOSUPERUSER NOBYPASSRLS so Row-Level Security always applies
# Never run the API as a superuser or as the table owner - it would silently disable tenant isolation.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE eghai_migrator LOGIN PASSWORD '${EGHAI_MIGRATOR_PASSWORD}' NOSUPERUSER NOCREATEROLE;
CREATE ROLE eghai_app LOGIN PASSWORD '${EGHAI_APP_PASSWORD}' NOSUPERUSER NOCREATEROLE NOBYPASSRLS;
ALTER DATABASE "${POSTGRES_DB}" OWNER TO eghai_migrator;
SQL
