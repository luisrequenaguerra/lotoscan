import datetime as dt
import unittest
from test_calendario_variable import allrows
from planificador_variable_simulado import slots,proposal,record,compare,TZ

def clock(day,hour,minute=0):
    return dt.datetime(2026,12,day,hour,minute,tzinfo=TZ)

class Tests(unittest.TestCase):
    def setUp(self):
        self.rows=allrows()
        self.quin=self.rows[0]
        self.key=('LAQU','2026-12-02')
        self.attempts={}
        self.completed=set()
    def test_exact_slots(self):
        self.assertEqual(slots(self.quin),[clock(3,23,30),clock(4,0),clock(4,0,30),clock(4,1),clock(4,2),clock(4,8),clock(4,14),clock(4,20)])
    def test_horse_slots(self):
        self.assertEqual(slots(self.rows[2]),[clock(6,20),clock(6,20,30),clock(6,21),clock(6,21,30),clock(6,22,30),clock(7,8),clock(7,14),clock(7,20)])
    def test_before_due(self):
        self.assertEqual(proposal([self.quin],clock(3,23,29),set(),{}),[])
    def test_first_due(self):
        self.assertEqual(proposal([self.quin],clock(3,23,30),set(),{}),[(self.key,clock(3,23,30))])
    def test_late_run_coalesces(self):
        self.assertEqual(proposal([self.quin],clock(4,1,20),set(),{}),[(self.key,clock(4,1))])
    def test_partial_retry(self):
        record(self.key,clock(3,23,30),'partial',self.attempts,self.completed)
        self.assertEqual(proposal([self.quin],clock(3,23,59),self.completed,self.attempts),[])
        self.assertEqual(proposal([self.quin],clock(4,0),self.completed,self.attempts),[(self.key,clock(4,0))])
    def test_complete_stops(self):
        record(self.key,clock(4,0),'published_complete',self.attempts,self.completed)
        self.assertEqual(proposal([self.quin],clock(6,20),self.completed,self.attempts),[])
    def test_all_block_codes(self):
        for code in (403,406,429):
            until=record(self.key,clock(3,23,30),code,{},set())
            self.assertEqual(until,clock(4,0,30))
            self.assertEqual(proposal(self.rows,clock(4,0),set(),{},until),[])
    def test_retry_after(self):
        until=record(self.key,clock(3,23,30),429,self.attempts,self.completed,retry_after_seconds=7200)
        self.assertEqual(until,clock(4,1,30))
        self.assertEqual(proposal([self.quin],clock(4,1,29),set(),self.attempts,until),[])
        self.assertEqual(proposal([self.quin],clock(4,1,30),set(),self.attempts,until),[(self.key,clock(4,1))])
    def test_blocked_before_request(self):
        record(self.key,clock(4,0),'blocked_before_request',self.attempts,self.completed)
        self.assertEqual(self.attempts,{})
    def test_late_attempt_spacing(self):
        self.attempts[self.key]=clock(3,23,55)
        self.assertEqual(proposal([self.quin],clock(4,0),set(),self.attempts),[])
        self.assertEqual(proposal([self.quin],clock(4,0,25),set(),self.attempts),[(self.key,clock(4,0))])
    def test_recovery_long(self):
        self.attempts[self.key]=clock(4,20)
        self.assertEqual(proposal([self.quin],clock(5,19,59),set(),self.attempts),[])
        self.assertEqual(proposal([self.quin],clock(5,20),set(),self.attempts),[(self.key,clock(5,20))])
    def test_unconfirmed(self):
        from calendario_deportivo import candidate
        row=candidate({'game_id':'LAQU','jornada':27,'inicio':'2026-12-05','fin':'2026-12-06'})
        self.assertEqual(proposal([row],clock(7,20),set(),{}),[])
    def test_protect_pending_and_fixed(self):
        fixed=('BONO','2026-12-03');pending=('LAQU','2026-11-29');extra=('LOTU','2026-12-03')
        base=[fixed,pending,extra]
        r=compare(base,[(self.key,clock(3,23,30))],[pending])
        self.assertEqual(set(r['simulado']),{fixed,pending,self.key})
        self.assertEqual(set(r['produccion']),set(base))
        self.assertEqual(r['omitiria'],[extra])
    def test_network_error_not_complete(self):
        record(self.key,clock(3,23,30),'error_red',self.attempts,self.completed)
        self.assertFalse(self.completed)
        self.assertTrue(proposal([self.quin],clock(4,0),self.completed,self.attempts))
if __name__=='__main__':unittest.main()
