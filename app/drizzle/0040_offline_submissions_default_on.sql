-- Hosts take submissions while offline unless they turn it off
-- (2026-12-16 detailed check: submit picker listed other hosts
-- but none were selectable). Existing hosts: on.
UPDATE artists SET accept_offline_submissions = 1 WHERE is_host = 1;
