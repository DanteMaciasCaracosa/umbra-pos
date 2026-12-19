"""Verify ticket participant JSONB round-trip in isolated PostgreSQL temp tables.

Run with --verify. Fixtures live only in temporary tables inside one transaction;
ROLLBACK ensures no POS or customer records are changed.
"""
from __future__ import annotations

import argparse
import json
import shlex
import sys
from pathlib import Path

import paramiko

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from deploy_full_release import HOST, PASSWORD, USER, sudo


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="run the temporary PostgreSQL JSONB fixture")
    args = parser.parse_args()
    if not args.verify:
        raise SystemExit("Use --verify; the fixture uses temporary tables and rolls back.")

    ticket = {"id": "fixture-ticket", "items": [{"serviceId": "corte", "quantity": 1}],
              "participatingBarbers": ["Sebastián", "David"], "tip": 0}
    state = {"2026-10-21": {"tickets": [ticket], "barberSelectionDefault": ["Sebastián", "David"]}}
    ticket_json = json.dumps(ticket, ensure_ascii=False)
    state_json = json.dumps(state, ensure_ascii=False)
    sql = f"""BEGIN;
CREATE TEMP TABLE ticket_participant_fixture (ticket_data JSONB) ON COMMIT DROP;
CREATE TEMP TABLE pos_state_fixture (data JSONB) ON COMMIT DROP;
INSERT INTO ticket_participant_fixture VALUES ({shlex.quote(ticket_json)}::jsonb);
INSERT INTO pos_state_fixture VALUES ({shlex.quote(state_json)}::jsonb);
SELECT json_build_object(
  'ticket_column_type',(SELECT data_type FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pos_visits' AND column_name='ticket_data'),
  'state_column_type',(SELECT data_type FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pos_state' AND column_name='data'),
  'stored_participants',(SELECT ticket_data->'participatingBarbers' FROM ticket_participant_fixture),
  'stored_day_default',(SELECT data->'2026-10-21'->'barberSelectionDefault' FROM pos_state_fixture)
);
ROLLBACK;"""
    command = (
        "docker exec stack-postgres-1 psql -X -v ON_ERROR_STOP=1 -U postgres "
        "-d pos_umbra -tA -c " + shlex.quote(sql)
    )

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, username=USER, password=PASSWORD, timeout=30)
    try:
        output = sudo(client, command, timeout=120)
    finally:
        client.close()

    result = next((json.loads(line) for line in output.splitlines() if line.strip().startswith("{")), None)
    assert result == {
        "ticket_column_type": "jsonb",
        "state_column_type": "jsonb",
        "stored_participants": ["Sebastián", "David"],
        "stored_day_default": ["Sebastián", "David"],
    }, result
    print("PASS PostgreSQL JSONB round-trip for ticket participants and day defaults.")
    print("PASS fixture used temporary tables and ROLLBACK; no POS or customer rows changed.")


if __name__ == "__main__":
    main()
