-- `pnpm dev:data statements` (DEV-68): the statements on this database that took the most time in all.
SELECT
  round(s.total_exec_time::numeric, 1) AS total_ms,
  s.calls,
  round(s.mean_exec_time::numeric, 2) AS mean_ms,
  s.rows,
  r.rolname AS login,
  s.queryid,
  left(regexp_replace(s.query, '\s+', ' ', 'g'), 160) AS statement
FROM statements.pg_stat_statements AS s
  JOIN pg_roles AS r ON r.oid = s.userid
WHERE s.dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
ORDER BY s.total_exec_time DESC
LIMIT 20
