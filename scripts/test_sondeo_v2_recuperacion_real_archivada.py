"""Replay the official archived draws of Nov 29 without inventing prizes or IDs."""
import datetime as dt
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from coordinador_sondeo_v2 import run
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from transaccion_sondeo_v2 import git
from actualizar_resultados_130 import write_json
from transporte_sondeo_v2 import Response
from planificador_sondeo_v2 import TZ
from pendientes_sondeo_v2 import decode
ROOT=Path(__file__).resolve().parents[1]
DAY="2026-11-29"

class ArchivedRecovery(unittest.TestCase):
    def test_recover_official_archived_bonoloto(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"));p.start();self.addCleanup(p.stop)
        original=read(ROOT/INTERFACE)
        game="BONO"
        ident=original["games"][game][DAY]["draw"]["id_sorteo"]
        item=read(ROOT/HISTORY/game/ident/"actual.json")
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)/"baseline";dest=Path(tmp)/"recovered"
            subprocess.run(["git","clone","--quiet","--no-local",str(ROOT),str(work)],check=True)
            git(work,"remote","remove","origin")
            git(work,"config","user.name","Offline test")
            git(work,"config","user.email","offline@invalid.example")
            shutil.rmtree(work/HISTORY/game/ident)
            baseline=read(work/INTERFACE)
            del baseline["games"][game][DAY]
            write_json(work/INTERFACE,baseline)
            git(work,"add","--",str(HISTORY),str(INTERFACE))
            git(work,"-c","core.hooksPath=/dev/null","commit","-m","Offline reconstruction of missing draw")
            now=dt.datetime(2026,11,29,20,7,tzinfo=TZ)
            clock=[now.timestamp()]
            def sleep(n):clock[0]+=n
            report=run(work,now,[Response(200,json.dumps([item]).encode())],lambda:clock[0],sleep,
                       budget=1,destination=dest,http_snapshot={"last":0,"until":0})
            self.assertEqual(report["targets"],[(game,DAY)])
            self.assertEqual(report["state"],"transaction_prepared")
            self.assertEqual(read(dest/INTERFACE),original)
            self.assertEqual(read(dest/HISTORY/game/ident/"actual.json"),item)
            self.assertEqual(report["transaction"]["count"],69)
            self.assertEqual(report["real_http"],0)
            self.assertFalse(report["published"])
            self.assertEqual(decode(report["pending"])[(game,DAY)]["status"],"publication_pending")
            self.assertEqual(git(dest,"remote"),"")
if __name__=="__main__":unittest.main()
