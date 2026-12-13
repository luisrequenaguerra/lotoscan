#!/usr/bin/env python3
"""Refresh the read-only V2 snapshot from committed main after shared work.
Never export local uncommitted diagnostics, even if a provider request failed.
Use only Git transport; the actual publisher is taken from the same commit
as the data. The existing publisher still checks both remote refs.
"""
import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from publicar_plan_lnac_sombra import git, fetch_ref, remote_head, MAIN

def publish_checkout(checkout):
    env=dict(os.environ,PYTHONDONTWRITEBYTECODE='1',
             GIT_AUTHOR_NAME='github-actions[bot]',GIT_COMMITTER_NAME='github-actions[bot]',
             GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com',
             GIT_COMMITTER_EMAIL='41898282+github-actions[bot]@users.noreply.github.com')
    subprocess.run([sys.executable,'-B',str(checkout/'scripts/publicar_plan_v2_sombra.py')],cwd=checkout,env=env,check=True)

def refresh(repo):
    repo=Path(repo).resolve()
    # Normal successful runs already have a clean, current checkout.
    # Avoid a redundant worktree and fetch on this common path.
    head=git(repo,'rev-parse','HEAD').decode().strip()
    if not git(repo,'status','--porcelain') and remote_head(repo,MAIN)==head:
        publish_checkout(repo)
        return
    source=fetch_ref(repo,MAIN)
    with tempfile.TemporaryDirectory(prefix='v2-committed-') as tmp:
        checkout=Path(tmp)/'snapshot'
        git(repo,'worktree','add','--quiet','--detach',str(checkout),source)
        try:
            if git(checkout,'rev-parse','HEAD').decode().strip()!=source or git(checkout,'status','--porcelain'):
                raise RuntimeError('invalid committed checkout')
            publish_checkout(checkout)
        finally:
            git(repo,'worktree','remove','--force',str(checkout))

if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('--repo',type=Path,default=Path('.'))
    refresh(a.parse_args().repo)
