import sqlite3
from pathlib import Path
c=sqlite3.connect(':memory:')
c.execute('PRAGMA foreign_keys=ON')
c.executescript(Path(__file__).with_name('storage.sql').read_text())
c.execute("insert into installations values ('a','hash','web','cipher',1000)")
c.execute("insert into installations values ('b','hash','ios','cipher',1000)")
c.execute("insert into pending_tickets values ('a','t',1,'cipher',900)")
c.execute("insert into pending_tickets values ('b','t',1,'cipher',900)")
c.execute("insert into draw_routes values ('BONO:date:2026-12-12','a','t',1)")
c.execute("insert into draw_routes values ('BONO:date:2026-12-12','b','t',1)")
q="insert into notices(installation_id,ticket_id,revision,ready_at,expires_at) values (?,?,?,100,2000)"
c.execute(q,('a','t',1)); assert c.execute('select count(*) from notices').fetchone()[0]==1
assert c.execute("select count(*) from pending_tickets where installation_id='a'").fetchone()[0]==0
assert c.execute("select count(*) from draw_routes where installation_id='a'").fetchone()[0]==0
assert c.execute("select count(*) from pending_tickets where installation_id='b'").fetchone()[0]==1
c.execute(q,('a','t',1)); assert c.execute('select count(*) from notices').fetchone()[0]==1
try: c.execute("insert into pending_tickets values ('a','t',1,'cipher',900)")
except sqlite3.IntegrityError: pass
else: raise AssertionError('replay accepted')
c.execute(q,('b','t',2)); assert c.execute('select count(*) from notices').fetchone()[0]==1
c.execute("delete from installations where id='a'"); assert c.execute('select count(*) from notices').fetchone()[0]==0
c.execute("delete from installations where id='b'"); assert c.execute('select count(*) from pending_tickets').fetchone()[0]==0
assert c.execute('select count(*) from draw_routes').fetchone()[0]==0
print('10 storage assertions passed')
