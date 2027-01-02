#!/bin/bash
# usage: bash supabase/tests/lancer-conventions-2a.sh [migration] — banc Postgres jetable (base vt_conv), finit par TOUT_OK
cd /root/projets/VERTICY/code/verticy-repo
MC=${1:-supabase/migrations/conventions-2a-base.sql}
su postgres -c "psql -q -c 'DROP DATABASE IF EXISTS vt_conv' -c 'CREATE DATABASE vt_conv'" >/dev/null 2>&1
cp "$MC" /tmp/mc.sql; cp supabase/migrations/compta-verticy-a-donnees.sql /tmp/ma.sql; cp supabase/tests/conventions-2a-base.test.sql /tmp/tc.sql; chmod 644 /tmp/mc.sql /tmp/ma.sql /tmp/tc.sql
su postgres -c "psql -v ON_ERROR_STOP=1 -v migration_a=/tmp/ma.sql -v migration_c=/tmp/mc.sql -d vt_conv -f /tmp/tc.sql" 2>&1 | grep -E "ok|ECHEC|ERROR|TOUT_OK|error" 
echo "exit=${PIPESTATUS[0]}"
su postgres -c "psql -q -c 'DROP DATABASE IF EXISTS vt_conv'" >/dev/null 2>&1
