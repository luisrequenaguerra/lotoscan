import subprocess
import unittest
from persistencia_git_v2 import push_confirmed,remote_git,transient
from unittest.mock import patch
PARENT="a"*40
LOCAL="b"*40
OTHER="c"*40
def local(root,*args):
    return LOCAL if args[0]=="rev-parse" else LOCAL+" "+PARENT

class GitRetry(unittest.TestCase):
    def simulate(self,behaviors):
        calls=[];delays=[];remaining=iter(behaviors)
        def run(root,*args):
            calls.append(args[0]);v=next(remaining)
            if isinstance(v,Exception):raise v
            return v+" refs/heads/main" if args[0]=="ls-remote" else v
        return calls,delays,lambda:push_confirmed(".",run=run,sleep=delays.append,local_git=local)
    def timeout(self):return subprocess.TimeoutExpired("git",30)
    def test_timeout_retry_same_commit(self):
        calls,delays,go=self.simulate([PARENT,self.timeout(),PARENT,""])
        go();self.assertEqual(calls,["ls-remote","push","ls-remote","push"]);self.assertEqual(delays,[2])
    def test_lost_response_no_second_push(self):
        calls,_,go=self.simulate([PARENT,self.timeout(),LOCAL]);go();self.assertEqual(calls.count("push"),1)
    def test_divergence_no_retry(self):
        calls,_,go=self.simulate([PARENT,self.timeout(),OTHER])
        with self.assertRaisesRegex(RuntimeError,"remote main moved"):go()
        self.assertEqual(calls.count("push"),1)
    def test_initial_read_failure_no_unsafe_push(self):
        calls,_,go=self.simulate([self.timeout(),PARENT,""]);go()
        self.assertEqual(calls,["ls-remote","ls-remote","push"])
    def test_three_failed_pushes_preserve_hold(self):
        calls,delays,go=self.simulate([PARENT,self.timeout(),PARENT,self.timeout(),PARENT,self.timeout(),PARENT])
        with self.assertRaisesRegex(RuntimeError,"unconfirmed"):go()
        self.assertEqual(calls.count("push"),3);self.assertEqual(delays,[2,4])
    def test_third_push_accepted_after_lost_response(self):
        calls,_,go=self.simulate([PARENT,self.timeout(),PARENT,self.timeout(),PARENT,self.timeout(),LOCAL])
        go();self.assertEqual(calls.count("push"),3)
    def test_nontransient_no_retry(self):
        exc=subprocess.CalledProcessError(128,"git",stderr="Authentication failed")
        calls,_,go=self.simulate([PARENT,exc])
        with self.assertRaises(subprocess.CalledProcessError):go()
        self.assertEqual(calls.count("push"),1)
    def test_timeout_30_seconds(self):
        with patch("persistencia_git_v2.subprocess.check_output",return_value="ok") as run:
            self.assertEqual(remote_git(".","push","origin","HEAD:main"),"ok")
            self.assertEqual(run.call_args.kwargs["timeout"],30)

if __name__=="__main__":unittest.main(verbosity=2)
