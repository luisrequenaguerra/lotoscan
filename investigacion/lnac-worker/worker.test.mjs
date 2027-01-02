import { test } from "node:test";
import assert from "node:assert/strict";
import { modeAt, gate, summarize } from "./worker.mjs";
const DRAW="1333909001", DATE="2027-01-06";
const ms=Date.parse, start=ms("2027-01-06T10:50:00Z");
test("live window, preflight and delayed cron boundaries",()=>{
  assert.equal(modeAt(start,start),"live");
  assert.equal(modeAt(start-120000,start-120000),null);
  const end=ms("2027-01-06T13:00:00Z");
  assert.equal(modeAt(end,end),null);
  assert.equal(modeAt(end-120000,end),null);
  const other=ms("2028-01-06T10:50:00Z");
  assert.equal(modeAt(other,other),null);
  const pre=ms("2027-01-03T10:00:00Z");
  assert.equal(modeAt(pre,pre+60000),"preflight");
  assert.equal(modeAt(start,start+11*60000),null);
});
const config={permitirServicioJSONresultadosLNACTramoI:true};
const state={estadoCelebracionLNAC:true,sorteoEnCelebracionLNAC:{drawId:DRAW,drawIdNinyo:DRAW}};
test("gate requires exact identity and explicit flags",()=>{
  assert.equal(gate(config,state).open,true);
  assert.equal(gate(config,{...state,sorteoEnCelebracionLNAC:{drawId:"other",drawIdNinyo:DRAW}}).open,false);
  assert.equal(gate(config,{...state,estadoCelebracionLNAC:false}).open,false);
  assert.equal(gate({},state).open,false);
  assert.throws(()=>gate([],state));
});
const fixture={drawIdSorteo:DRAW,fechaSorteo:DATE,compruebe:[{decimo:"0042",prizeType:"synthetic",prize:100}],listadoPremiosAsociados:{},importePorDefecto:20};
test("synthetic structural tests never establish a final result",()=>{
  assert.equal(summarize(fixture).categories.synthetic,1);
  assert.equal(summarize({...fixture,compruebe:[]}).validation,"structure-only");
  assert.throws(()=>summarize({...fixture,fechaSorteo:"2026-12-22"}));
  assert.throws(()=>summarize({...fixture,drawIdSorteo:"other"}));
  assert.throws(()=>summarize({...fixture,compruebe:[{...fixture.compruebe[0],prize:-1}]}));
});
