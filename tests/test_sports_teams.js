'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {createPrizeEngine}=require('../integration/prize-engine.js');
const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json')).games;
const calendar=JSON.parse(fs.readFileSync('datos/lotoscan/calendario_variable.json'));
const engine=createPrizeEngine({games});
for(const [game,code,jornada,count] of [['quiniela','LAQU',30,15],['quinigol','QGOL',32,6]]){
 const row=engine.nextSportsJornada(game,calendar,'2026-12-16');
 assert.equal(row.jornada,String(jornada));
 assert.equal(engine.nextSportsJornada(game,calendar,'2026-12-17').jornada,String(jornada));
 assert.equal(engine.nextSportsJornada(game,calendar,'2026-12-18').jornada,String(jornada+1));
 const selected=calendar.jornadas.find(r=>r.game_id===code&&r.jornada===jornada);
 const actual=engine.sportsMatchTeams(game,calendar,row.season,row.jornada,row.date);
 assert.equal(actual.length,count);
 assert.deepEqual(actual,selected.equipos.map(m=>[m.local,m.visitante]));
 assert.equal(engine.sportsMatchTeams(game,calendar,'2025-2026',row.jornada,row.date).length,0);
 const old=engine.sportsJornadas(game,calendar).find(r=>r.status==='published'&&r.date==='2026-12-13');
 assert.deepEqual(engine.sportsMatchTeams(game,calendar,old.season,old.jornada,old.date),games[code][old.date].result.matches.map(m=>[m.local,m.visitante]));
 const bad=structuredClone(calendar);bad.jornadas.find(r=>r.game_id===code&&r.jornada===jornada).equipos.pop();
 assert.deepEqual(engine.sportsMatchTeams(game,bad,row.season,row.jornada,row.date),[]);
 assert.equal(engine.nextSportsJornada(game,calendar,'2030-01-01'),null);
 console.log('OK '+game+' default, ordered teams, historical and incomplete fallback');
}
const html=fs.readFileSync('index.html','utf8');
for(const [p,name] of [['q','quiniela'],['g','quinigol']]){
 const section=html.slice(html.indexOf('id="'+name+'Editor"'),html.indexOf('</section>',html.indexOf('id="'+name+'Editor"')));
 assert.ok(section.indexOf('id="'+p+'DateTrigger"')<section.indexOf('id="'+p+'Matches"'));
}
