-- Separate one-shot latency pilot guard. Never deploy to production.
CREATE TABLE fast_pilot_guard(
 id INTEGER PRIMARY KEY CHECK(id=1),
 state TEXT NOT NULL CHECK(state IN ('empty','building','enrolled','armed','running','done','failed')),
 nonce TEXT,
 published_ms INTEGER,
 accepted_ms INTEGER,
 completed_ms INTEGER,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 1),
 injected INTEGER NOT NULL DEFAULT 0 CHECK(injected BETWEEN 0 AND 1),
 simulated INTEGER NOT NULL DEFAULT 0 CHECK(simulated BETWEEN 0 AND 3)
);
INSERT INTO fast_pilot_guard(id,state) VALUES(1,'empty');
