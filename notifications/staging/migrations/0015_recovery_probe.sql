-- One-row, non-personal receipt of a real internal scheduler invocation.
CREATE TABLE publication_recovery_probe (
 id INTEGER PRIMARY KEY CHECK(id=1),
 slot INTEGER NOT NULL CHECK(slot>0 AND slot%600000=0),
 observed_at INTEGER NOT NULL CHECK(observed_at>=slot-60000 AND observed_at<=slot+300000),
 checkpoint TEXT NOT NULL CHECK(length(checkpoint)=40)
);
