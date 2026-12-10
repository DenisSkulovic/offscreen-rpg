#!/usr/bin/env python3
"""USG-D01 E2 bounded dispatch and incident discriminator. No repo edits, provider calls or ports.
Requires a locally available postgres:18.7-trixie image (or explicit --image).
Synthetic SQL, not the Usage package, migration or qualification suite.
"""
import argparse
import hashlib
import json
import pathlib
import secrets
import subprocess
import time
import uuid

BASE = 'ad02550afa9a2fcd84951dc2710149f2350f2154'
SCHEMA = r'''
-- Synthetic discriminator, not product schema. All mutation functions require the finance lock.
CREATE TABLE lane(id int PRIMARY KEY, slots int NOT NULL CHECK(slots>0), unknown_limit int NOT NULL CHECK(unknown_limit>0), stopped bool NOT NULL DEFAULT false);
INSERT INTO lane VALUES(1,3,2,false),(2,3,2,false);
CREATE TABLE op(id int PRIMARY KEY, acct int NOT NULL, lane_id int NOT NULL REFERENCES lane, cap numeric NOT NULL CHECK(cap>0), open bool NOT NULL DEFAULT true);
CREATE TABLE attempt(id int PRIMARY KEY, op_id int NOT NULL REFERENCES op, lane_id int NOT NULL REFERENCES lane, state text NOT NULL CHECK(state IN ('reserved','committed','unknown','settled','released')), bound numeric NOT NULL CHECK(bound>0), actual numeric CHECK(actual>=0), effect text, isolated bool NOT NULL DEFAULT false, acknowledged bool NOT NULL DEFAULT false, cleared bool NOT NULL DEFAULT false);
CREATE UNIQUE INDEX one_possible_send_per_op ON attempt(op_id) WHERE state IN ('committed','unknown');
CREATE UNIQUE INDEX unique_effect ON attempt(lane_id,effect) WHERE effect IS NOT NULL;
CREATE INDEX possible_by_lane ON attempt(lane_id) WHERE state IN ('committed','unknown');
CREATE TABLE systemic(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,lane_id int NOT NULL REFERENCES lane, reason text NOT NULL, acknowledged bool NOT NULL DEFAULT false);
CREATE VIEW op_totals AS SELECT o.id,o.acct,o.lane_id,o.open,coalesce(sum(a.actual) FILTER(WHERE a.state='settled'),0) AS debit,
 coalesce(sum(a.bound) FILTER(WHERE a.state IN ('reserved','committed','unknown')),0)+CASE WHEN o.open THEN greatest(0,o.cap-coalesce(sum(a.actual) FILTER(WHERE a.state='settled'),0)-coalesce(sum(a.bound) FILTER(WHERE a.state IN ('reserved','committed','unknown')),0)) ELSE 0 END AS held
 FROM op o LEFT JOIN attempt a ON a.op_id=o.id GROUP BY o.id;
CREATE FUNCTION stop_lane(l int,reason text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO systemic(lane_id,reason) VALUES(l,reason); UPDATE lane SET stopped=true WHERE id=l; END $$;
CREATE FUNCTION open_op(i int,account int,l int) RETURNS bool LANGUAGE plpgsql AS $$ BEGIN
 IF (SELECT stopped FROM lane WHERE id=l) IS DISTINCT FROM false THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM attempt a JOIN op o ON o.id=a.op_id WHERE o.acct=account AND a.isolated AND NOT a.cleared) THEN RETURN false; END IF;
 IF (SELECT coalesce(sum(debit+held),0) FROM op_totals)+10>1000 THEN RETURN false; END IF;
 INSERT INTO op VALUES(i,account,l,10,true) ON CONFLICT DO NOTHING; RETURN FOUND; END $$;
CREATE FUNCTION reserve(i int,a_id int) RETURNS bool LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM op WHERE id=i AND open) OR EXISTS(SELECT 1 FROM attempt WHERE op_id=i AND (state IN ('reserved','committed','unknown') OR isolated AND NOT cleared)) THEN RETURN false; END IF;
 IF (SELECT coalesce(sum(actual),0) FROM attempt WHERE op_id=i AND state='settled')+10>(SELECT cap FROM op WHERE id=i) THEN RETURN false; END IF;
 INSERT INTO attempt(id,op_id,lane_id,state,bound) SELECT a_id,i,lane_id,'reserved',10 FROM op WHERE id=i ON CONFLICT DO NOTHING; RETURN FOUND; END $$;
CREATE FUNCTION authorize(a_id int) RETURNS bool LANGUAGE plpgsql AS $$
DECLARE a attempt%ROWTYPE; l lane%ROWTYPE; v_account int;
BEGIN
 SELECT * INTO a FROM attempt WHERE id=a_id; IF NOT FOUND OR a.state<>'reserved' THEN RETURN false; END IF;
 SELECT * INTO STRICT l FROM lane WHERE id=a.lane_id;
 SELECT o.acct INTO v_account FROM op o WHERE o.id=a.op_id AND o.open; IF NOT FOUND THEN RETURN false; END IF;
 IF l.stopped OR EXISTS(SELECT 1 FROM attempt b JOIN op o ON o.id=b.op_id WHERE o.acct=v_account AND b.isolated AND NOT b.cleared) THEN RETURN false; END IF;
 IF (SELECT count(*) FROM attempt WHERE lane_id=l.id AND state IN ('committed','unknown'))>=l.slots THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM attempt WHERE op_id=a.op_id AND state IN ('committed','unknown')) THEN RETURN false; END IF;
 UPDATE attempt SET state='committed' WHERE id=a_id AND state='reserved'; RETURN FOUND;
END $$;
CREATE FUNCTION early_id(a_id int,e text) RETURNS bool LANGUAGE plpgsql AS $$
DECLARE a attempt%ROWTYPE;
BEGIN
 SELECT * INTO STRICT a FROM attempt WHERE id=a_id;
 IF a.state NOT IN ('committed','unknown') THEN RETURN false; END IF;
 IF (a.effect IS NOT NULL AND a.effect<>e) OR EXISTS(SELECT 1 FROM attempt WHERE lane_id=a.lane_id AND effect=e AND id<>a_id) THEN PERFORM stop_lane(a.lane_id,'effect_conflict'); RETURN false; END IF;
 UPDATE attempt SET effect=e WHERE id=a_id; RETURN true;
END $$;
CREATE FUNCTION mark_unknown(a_id int) RETURNS bool LANGUAGE plpgsql AS $$
DECLARE l int;
BEGIN
 UPDATE attempt SET state='unknown',isolated=true WHERE id=a_id AND state='committed' RETURNING lane_id INTO l; IF NOT FOUND THEN RETURN false; END IF;
 IF (SELECT count(*) FROM attempt WHERE lane_id=l AND state='unknown') >= (SELECT unknown_limit FROM lane WHERE id=l) THEN PERFORM stop_lane(l,'unknown_threshold'); END IF;
 RETURN true;
END $$;
CREATE FUNCTION settle(a_id int,e text,amount numeric) RETURNS bool LANGUAGE plpgsql AS $$
DECLARE a attempt%ROWTYPE;
BEGIN
 SELECT * INTO STRICT a FROM attempt WHERE id=a_id;
 IF a.state NOT IN ('committed','unknown') THEN RETURN false; END IF;
 IF amount IS NULL OR amount<0 THEN RAISE EXCEPTION 'invalid amount'; END IF;
 IF NOT early_id(a_id,e) THEN RETURN false; END IF;
 UPDATE attempt SET state='settled',actual=amount WHERE id=a_id;
 IF amount>a.bound THEN PERFORM stop_lane(a.lane_id,'overrun'); END IF;
 RETURN true;
END $$;
CREATE FUNCTION close_op(i int) RETURNS bool LANGUAGE plpgsql AS $$ BEGIN
 UPDATE op SET open=false WHERE id=i AND open; IF NOT FOUND THEN RETURN false; END IF;
 UPDATE attempt SET state='released' WHERE op_id=i AND state='reserved'; RETURN true;
END $$;
CREATE FUNCTION acknowledge_local(a_id int) RETURNS bool LANGUAGE plpgsql AS $$ BEGIN
 UPDATE attempt SET acknowledged=true WHERE id=a_id AND isolated AND state='settled' AND NOT acknowledged; RETURN FOUND; END $$;
CREATE FUNCTION clear_local(a_id int) RETURNS bool LANGUAGE plpgsql AS $$ BEGIN
 UPDATE attempt SET cleared=true WHERE id=a_id AND isolated AND state='settled' AND acknowledged AND NOT cleared; RETURN FOUND; END $$;
CREATE FUNCTION resume_lane(l int) RETURNS bool LANGUAGE plpgsql AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM attempt WHERE lane_id=l AND state IN ('committed','unknown')) OR EXISTS(SELECT 1 FROM systemic WHERE lane_id=l AND NOT acknowledged) OR (SELECT coalesce(sum(debit+held),0) FROM op_totals)>1000 THEN RETURN false; END IF;
 UPDATE lane SET stopped=false WHERE id=l AND stopped; RETURN FOUND;
END $$;
'''


def run(cmd, *, data=None, timeout=120, check=True):
    p = subprocess.run(cmd, input=data, text=True, capture_output=True, timeout=timeout)
    if check and p.returncode:
        raise RuntimeError(f'{cmd[:4]} exit={p.returncode}: {p.stderr[-3000:]}')
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--image', default='postgres:18.7-trixie')
    ap.add_argument('--out', type=pathlib.Path, default=pathlib.Path.cwd())
    args = ap.parse_args()
    suffix = uuid.uuid4().hex[:12]
    name = 'usg-e2-spec-' + suffix
    # Resolve exact local image without pulling any artifact. No published ports/network.
    image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', args.image]).stdout.strip()
    if not image.startswith('sha256:'):
        raise RuntimeError('Expected a local immutable Docker image ID')
    receipt = {'baseline': BASE, 'image': image, 'scope_fixture': 'two independent synthetic lanes',
               'scope': 'synthetic dispatch and incident database discriminator; not provider, full financial policy, permit or Usage qualification', 'results': [],
               'specimen_sha256': hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()}
    cid = None
    args.out.mkdir(parents=True, exist_ok=True)
    out = args.out / ('usg-e2-dispatch-receipt-' + suffix + '.json')

    def inside(*cmd, data=None, timeout=120, check=True):
        if cid is None:
            raise RuntimeError('No owned container')
        return run(['docker', 'exec', '-i', cid, *cmd], data=data, timeout=timeout, check=check)

    def sql(query, *extra):
        return inside('psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', *extra, data=query).stdout.strip()

    def bench(label, script, clients, *, duration=None, transactions=None):
        inside('sh', '-c', 'cat > /tmp/usg-e2.pgbench', data=script)
        opts = ['-T', str(duration)] if duration else ['-t', str(transactions)]
        p = inside('pgbench', '-n', '-M', 'prepared', '-U', 'postgres', '-d', 'postgres',
                   '-f', '/tmp/usg-e2.pgbench', '-c', str(clients), '-j', str(min(4, clients)),
                   '--max-tries=1', '-r', *opts, timeout=duration + 60 if duration else 60, check=False)
        item = {'case': label, 'clients': clients, 'returncode': p.returncode, 'stdout': p.stdout, 'stderr': p.stderr}
        receipt['results'].append(item)
        print(label, clients, 'exit', p.returncode, flush=True)
        print(p.stdout, p.stderr, flush=True)
        return p

    try:
        cid = run(['docker','run','--pull=never','--detach','--rm','--name',name,
                   '--label','offscreen.specimen=usg-e2-'+suffix,'--network','none','--cpus','2',
                   '--memory','768m','--pids-limit','128','--shm-size','128m',
                   '-e','POSTGRES_PASSWORD='+secrets.token_urlsafe(24),image], timeout=30).stdout.strip()
        if len(cid) != 64:
            raise RuntimeError('Unexpected container ID')
        for _ in range(60):
            if inside('pg_isready','-U','postgres',timeout=5,check=False).returncode == 0:
                # Official image initializes via a temporary socket-only server; wait for TCP readiness too.
                if inside('pg_isready','-h','127.0.0.1','-U','postgres',timeout=5,check=False).returncode == 0:
                    break
            time.sleep(1)
        else:
            raise RuntimeError('PostgreSQL readiness timeout')
        receipt['version'] = sql('SELECT version();')
        sql(SCHEMA)
        prefix = "BEGIN; SELECT pg_advisory_xact_lock(714092631); "
        def check(label, expr, expected):
            value = sql(prefix + "SELECT " + expr + "; COMMIT;").splitlines()[-1]
            receipt['checks'][label] = value
            if value != expected:
                raise RuntimeError(f'{label}: {value!r} != {expected!r}')
            print(label, value, flush=True)
        receipt['checks'] = {}
        for i in range(1, 17):
            check('open_'+str(i),f'open_op({i},{i},1)','t')
            check('reserve_'+str(i),f'reserve({i},{i})','t')
        p=bench('bounded_authorize_race',prefix+'SELECT authorize(1+:client_id); COMMIT;\n',16,transactions=1)
        if p.returncode: raise RuntimeError('race execution failed')
        check('exact_three_slots',"count(*) FROM attempt WHERE state='committed' AND lane_id=1",'3')
        ids=[int(x) for x in sql("SELECT id FROM attempt WHERE state='committed' ORDER BY id;").splitlines()]
        a,b,c=ids
        d=next(i for i in range(1,17) if i not in ids)
        e=next(i for i in range(1,17) if i not in ids and i!=d)
        check('duplicate_authorize',f'authorize({a})','f')
        check('early_id',f"early_id({a},'effect-a')",'t')
        check('early_id_not_incident',f'isolated::text FROM attempt WHERE id={a}','false')
        # Pre-existing independent task of the same payer on an unstopped, empty lane.
        check('same_payer_preopen',f'open_op(104,{a},2)','t')
        check('same_payer_prereserve','reserve(104,104)','t')
        check('mark_unknown',f'mark_unknown({a})','t')
        check('close_unknown',f'close_op({a})','t')
        check('retained_exposure',f'held FROM op_totals WHERE id={a}','10')
        check('unknown_retains_slot',f'authorize({d})','f')
        check('same_payer_blocked',f'open_op(101,{a},2)','f')
        check('same_payer_target_lane_free',"count(*) FROM attempt WHERE lane_id=2 AND state IN ('committed','unknown')",'0')
        check('same_payer_target_lane_not_stopped','stopped::text FROM lane WHERE id=2','false')
        check('same_payer_reserved_dispatch_refused','authorize(104)','f')
        check('same_payer_attempt_still_reserved','state FROM attempt WHERE id=104','reserved')
        check('local_ack_before_final_refused',f'acknowledge_local({a})','f')
        check('clear_before_final_refused',f'clear_local({a})','f')
        check('settle_other',f"settle({b},'effect-b',4)",'t')
        check('independent_other_admitted',f'authorize({d})','t')
        check('second_unknown',f'mark_unknown({c})','t')
        check('threshold_sticky_stop','stopped::text FROM lane WHERE id=1','true')
        # Remove one unknown before testing refusal: two possible sends, one unknown,
        # three slots, and only the threshold incident (no effect conflict or overrun yet).
        check('settle_second_unknown',f"settle({c},'effect-c',3)",'t')
        check('threshold_spare_slot',"count(*) FROM attempt WHERE lane_id=1 AND state IN ('committed','unknown')",'2')
        check('threshold_below_unknown_limit',"count(*) FROM attempt WHERE lane_id=1 AND state='unknown'",'1')
        check('threshold_only_systemic_incident',"count(*) FROM systemic WHERE lane_id=1 AND reason='unknown_threshold'",'1')
        check('threshold_total_systemic_incidents','count(*) FROM systemic WHERE lane_id=1','1')
        check('threshold_stop_persists','stopped::text FROM lane WHERE id=1','true')
        check('systemic_stop_refuses',f'authorize({e})','f')
        check('systemic_refusal_leaves_reserved',f'state FROM attempt WHERE id={e}','reserved')
        check('lane_resume_with_unknown_refused','resume_lane(1)','f')
        check('other_lane_open','open_op(102,102,2)','t')
        check('other_lane_reserve','reserve(102,102)','t')
        check('other_lane_authorize','authorize(102)','t')
        check('other_lane_same_effect_namespace_distinct',"early_id(102,'effect-a')",'t')
        check('cross_attempt_effect_conflict',f"early_id({d},'effect-a')",'f')
        check('late_overrun',f"settle({a},'effect-a',17)",'t')
        check('closed_late_amount',f"debit||':'||held FROM op_totals WHERE id={a}",'17:0')
        check('duplicate_settlement',f"settle({a},'effect-a',17)",'f')
        check('local_ack_after_final',f'acknowledge_local({a})','t')
        check('ack_not_clear',f'open_op(103,{a},2)','f')
        check('explicit_local_clear',f'clear_local({a})','t')
        check('cleared_payer_other_lane',f'open_op(103,{a},2)','t')
        check('same_payer_reserved_dispatch_after_clear','authorize(104)','t')
        check('settle_remaining_active',f"settle({d},'effect-d',2)",'t')
        check('lane_resume_without_ack_refused','resume_lane(1)','f')
        # Fixture stands in for protected exact administrator acknowledgement, not ACL proof.
        sql(prefix+"UPDATE systemic SET acknowledged=true WHERE lane_id=1; COMMIT;")
        check('resume_after_reconciliation','resume_lane(1)','t')
        check('admission_after_resume',f'authorize({e})','t')
        check('systemic_incident_count','count(*) FROM systemic WHERE lane_id=1','3')
        check('effect_custody_preserved',f"effect FROM attempt WHERE id={a}",'effect-a')
        # Deliberately roll back authorization and verify no committed slot appears.
        f=next(i for i in range(1,17) if i not in ids and i not in (d,e))
        rolled_back = sql(prefix+f'SELECT authorize({f}); ROLLBACK;').splitlines()[-1]
        receipt['checks']['rollback_authorize_executed'] = rolled_back
        if rolled_back != 't':
            raise RuntimeError('rollback probe did not authorize before rollback')
        check('rolled_back_authorize',f'state FROM attempt WHERE id={f}','reserved')
        receipt['completed']=True
    except BaseException as e:
        receipt['completed'] = False
        receipt['error'] = repr(e)
        raise
    finally:
        if cid is not None and len(cid) == 64:
            cleaned = run(['docker','rm','-f','-v',cid],timeout=30,check=False)
            receipt['cleanup'] = {'returncode':cleaned.returncode,'stderr':cleaned.stderr}
        out.write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
        print('Receipt:',out,flush=True)

if __name__ == '__main__':
    main()
