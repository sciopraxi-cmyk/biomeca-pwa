#!/bin/bash
# Banc SQL du cabinet de groupe : base Postgres JETABLE (socket /tmp/pgj, port 5499). usage: lancer_cabinet.sh [migration.sql]
D=/root/projets/VERTICY/code/verticy-repo/supabase
M=${1:-$D/migrations/cabinet-base.sql}
DB=cab$$
export PGHOST=/tmp/pgj PGPORT=5499 PGUSER=postgres
psql -q -c "CREATE DATABASE $DB" postgres >/dev/null
psql -q -o /dev/null -v ON_ERROR_STOP=1 -d $DB -f $D/tests/prelude-cabinet.sql 2>&1 | grep -v NOTICE
for i in 1 2; do psql -q -o /dev/null -v ON_ERROR_STOP=1 -d $DB -f "$M" 2>&1 | grep -v NOTICE; done  # 2 passages = idempotence
psql -q -v ON_ERROR_STOP=1 -d $DB -f $D/tests/cabinet-base.test.sql > /tmp/cab_sortie.txt 2>&1
grep -v "WARNING:  ok" /tmp/cab_sortie.txt | grep -v '^$' | tail -${LIGNES:-15}
echo "contrôles ok : $(grep -c 'WARNING:  ok' /tmp/cab_sortie.txt)"
psql -q -c "DROP DATABASE $DB" postgres
