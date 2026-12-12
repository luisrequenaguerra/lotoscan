"""Publish only certified new draws; caller serializes manifest writers."""
import json,tempfile,os
from pathlib import Path
from certificar_extraordinario_lnac import certify
from actualizar_resultados_130 import BASE,write_json
from transporte_lnac_compartido import fetch

def publish(state,history,request):
    registry=json.loads((state/'calendario.json').read_text())
    published=[]
    candidates=[]
    for ident,row in registry.get('draws',{}).items():
        if row.get('kind')!='extraordinario' or row.get('status')=='publicado' or row.get('diagnostic',{}).get('status')!='validacion_motor_correcta':continue
        if row.get('model')==114:
            from descubrir_calendario_lnac import is_nino114
            if not is_nino114(row):continue
        source=state/ident/'consolidado.json'
        if not source.exists():continue
        manifest=json.loads((history/'manifest.json').read_text())
        if any(x['date']==row['date'] for x in manifest['draws']):continue
        raw=request('fecha2?game_id=LNAC&fecha_sorteo='+row['date'].replace('-',''))
        if raw:
            pdf=None
            if row.get('model')==114:
                from contrastar_lista_nino import official_url
                from contrastar_extraordinario_lnac import contrast
                try:
                    d=json.loads(source.read_text())
                    contrast(d,json.loads(raw))
                    url=official_url(d)
                except (ValueError,TypeError,KeyError,AttributeError) as exc:
                    print('Publicación bloqueada',ident,str(exc),flush=True)
                    continue
                pdf=request(url)
                if not pdf:continue
            candidates.append((ident,row,source,raw,pdf))
    # Finish all HTTP reservations before modifying the tracked archive.
    for ident,row,source,raw,pdf in candidates:
        try:
            with tempfile.TemporaryDirectory() as tmp:
                dest=Path(tmp)/'certified'
                entry=certify(row,source,json.loads(raw),history,dest,pdf)
                name=Path(entry['file']).name
                target=history/name
                if target.exists():raise ValueError('Archivo existente')
                write_json(target,json.loads((dest/name).read_text()))
                write_json(history/'manifest.json',json.loads((dest/'manifest.json').read_text()))
                published.append(entry)
        except (ValueError,KeyError,TypeError) as exc:
            print('Publicación bloqueada',ident,str(exc),flush=True)
    return published

def main():
    import argparse,time
    p=argparse.ArgumentParser()
    p.add_argument('--state',required=True)
    p.add_argument('--history',required=True)
    a=p.parse_args()
    def request(endpoint):
        raw,net=fetch(endpoint if endpoint.startswith('https://') else BASE+endpoint,retries=0)
        print(endpoint,net,flush=True)
        time.sleep(8)
        return raw
    print(publish(Path(a.state),Path(a.history),request))
if __name__=='__main__':main()
