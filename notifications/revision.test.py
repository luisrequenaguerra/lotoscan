import sqlite3
from pathlib import Path
root=Path(__file__).parent
c=sqlite3.connect(':memory:')
c.execute('PRAGMA foreign_keys=ON')
for name in ('storage.sql','revision.sql'):
    c.executescript((root/name).read_text())
for i in ('a','b'):
    c.execute('INSERT INTO installations VALUES (?, ?, ?, ?, ?)',(i,'hash','web','cipher',1000))
c.commit()
checks=0
def check(ok):
    global checks
    assert ok
    checks+=1
def reject(sql,args=()):
    try:
        c.execute(sql,args)
    except sqlite3.IntegrityError:
        check(True)
    else:
        raise AssertionError('unexpectedly accepted')
def register(i,r):
    with c:
        c.execute("INSERT INTO ticket_heads VALUES (?, 't', ?, 'pending') ON CONFLICT(installation_id,ticket_id) DO UPDATE SET revision=excluded.revision,state=excluded.state",(i,r))
        c.execute("INSERT INTO pending_tickets VALUES (?, 't', ?, 'cipher', 900)",(i,r))
        c.execute("INSERT INTO draw_routes VALUES ('draw', ?, 't', ?)",(i,r))
def state(i):
    return c.execute("SELECT revision,state FROM ticket_heads WHERE installation_id=?",(i,)).fetchone()
def settle(i,r):
    c.execute("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?, 't', ?, 100, 800)",(i,r))
reject("INSERT INTO pending_tickets VALUES ('a','t',1,'cipher',900)")
register('a',1);register('b',1)
check(state('a')==(1,'pending'))
settle('a',1)
check(state('a')==(1,'closed'))
check(state('b')==(1,'pending'))
check(c.execute("SELECT count(*) FROM draw_routes WHERE installation_id='a'").fetchone()[0]==0)
c.execute("DELETE FROM notices WHERE installation_id='a'")
reject("INSERT INTO pending_tickets VALUES ('a','t',1,'cipher',900)")
reject("UPDATE ticket_heads SET state='pending' WHERE installation_id='a'")
register('a',2);settle('a',2);register('a',3)
check(c.execute("SELECT status FROM notices WHERE installation_id='a' AND revision=2").fetchone()==('cancelled',))
check(state('a')==(3,'pending'))
settle('a',2)
check(c.execute("SELECT count(*) FROM notices WHERE installation_id='a'").fetchone()[0]==1)
reject("UPDATE pending_tickets SET receipt_cipher='changed' WHERE installation_id='a'")
c.execute("UPDATE ticket_heads SET revision=4,state='deleted' WHERE installation_id='a'")
check(state('a')==(4,'deleted'))
check(c.execute("SELECT count(*) FROM pending_tickets WHERE installation_id='a'").fetchone()[0]==0)
reject("UPDATE ticket_heads SET revision=3,state='pending' WHERE installation_id='a'")
reject("INSERT INTO pending_tickets VALUES ('a','t',4,'cipher',900)")
c.execute("DELETE FROM pending_tickets WHERE installation_id='b'")
check(state('b')==(1,'closed'))
reject("INSERT INTO pending_tickets VALUES ('b','t',1,'cipher',900)")
c.execute("DELETE FROM installations")
for table in ('ticket_heads','pending_tickets','draw_routes','notices'):
    check(c.execute('SELECT count(*) FROM '+table).fetchone()[0]==0)
print(f'{checks} revision assertions passed')
